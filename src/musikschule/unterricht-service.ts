// Musikschule Phase 3: Tarife, Unterrichtsverträge, Stundenplan, Ferien und Ausfälle.
// Jede Änderung schreibt in derselben Transaktion einen Eintrag ins Änderungsprotokoll.
import { randomUUID } from "node:crypto";
import { vorgabenThueringen } from "@/musikschule/ferien-thueringen";
import type { createPrismaClient } from "@/lib/db";
import {
  BILLING_MODES, EXCEPTION_KINDS, addDays, HOLIDAY_KINDS, TARIFF_KINDS, TAX_RULES,
  buildSchedule, dateFromKey, dayKey, isDayKey, isKey, isTime, minutesOf, weekdayOf,
  type Lesson, type ScheduleContract, type ScheduleHoliday,
} from "@/musikschule/unterricht";

type DatabaseClient = ReturnType<typeof createPrismaClient>;
type Tx = Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0];

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function audit(tx: Tx, programId: string, actor: string, action: string, entityType: string, entityId: string, changeSummary: string, fields?: object) {
  await tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action, entityType, entityId, changeSummary, changeDiffJson: fields ? JSON.stringify({ fields: Object.keys(fields) }) : null } });
}

function checkDuration(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 10 || minutes > 240) throw new Error("Die Dauer muss zwischen 10 und 240 Minuten liegen.");
}

// ---------------------------------------------------------------- Tarife

export type TariffInput = {
  name: string;
  subjectId?: string | null;
  kind: string;
  durationMinutes: number;
  billingMode: string;
  priceCents: number | null;
  taxRule: string;
  notes?: string | null;
  active?: boolean;
};

async function tariffData(tx: Tx, programId: string, input: TariffInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Der Name des Tarifs fehlt.");
  if (!isKey(TARIFF_KINDS, input.kind)) throw new Error("Gültige Unterrichtsart wählen.");
  if (!isKey(BILLING_MODES, input.billingMode)) throw new Error("Gültige Abrechnungsart wählen.");
  if (!isKey(TAX_RULES, input.taxRule)) throw new Error("Gültige Steuerregel wählen.");
  checkDuration(input.durationMinutes);
  if (input.priceCents === null || !Number.isInteger(input.priceCents) || input.priceCents < 0 || input.priceCents > 1_000_000) throw new Error("Preis zwischen 0 und 10.000 € angeben.");
  const subjectId = clean(input.subjectId);
  if (subjectId) {
    const subject = await tx.msSubject.findUnique({ where: { id: subjectId } });
    if (!subject || subject.programId !== programId) throw new Error("Fach aus dieser Musikschule wählen.");
  }
  return { name, subjectId, kind: input.kind, durationMinutes: input.durationMinutes, billingMode: input.billingMode, priceCents: input.priceCents, taxRule: input.taxRule, notes: clean(input.notes), active: input.active ?? true };
}

export async function createTariff(db: DatabaseClient, programId: string, input: TariffInput, actor: string) {
  return db.$transaction(async (tx) => {
    const data = await tariffData(tx, programId, input);
    const tariff = await tx.msTariff.create({ data: { id: randomUUID(), programId, ...data } });
    await audit(tx, programId, actor, "CREATE", "MsTariff", tariff.id, "Tarif angelegt", data);
    return tariff;
  });
}

export async function updateTariff(db: DatabaseClient, id: string, input: TariffInput, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msTariff.findUniqueOrThrow({ where: { id } });
    const data = await tariffData(tx, existing.programId, input);
    const tariff = await tx.msTariff.update({ where: { id }, data });
    await audit(tx, existing.programId, actor, "UPDATE", "MsTariff", id, "Tarif aktualisiert", data);
    return tariff;
  });
}

// ---------------------------------------------------------------- Verträge

export type ContractInput = {
  studentPersonId: string;
  tariffId: string;
  subjectId?: string | null;
  locationId?: string | null;
  startDate: string;
  noticeWeeks?: number;
  priceCentsOverride?: number | null;
  notes?: string | null;
};

export type SlotInput = { weekday: number; startTime: string; durationMinutes?: number | null; locationId?: string | null; validFrom?: string | null };

async function checkRefs(tx: Tx, programId: string, refs: { tariffId?: string; subjectId?: string | null; locationId?: string | null }) {
  if (refs.tariffId) {
    const tariff = await tx.msTariff.findUnique({ where: { id: refs.tariffId } });
    if (!tariff || tariff.programId !== programId) throw new Error("Tarif aus dieser Musikschule wählen.");
  }
  if (refs.subjectId) {
    const subject = await tx.msSubject.findUnique({ where: { id: refs.subjectId } });
    if (!subject || subject.programId !== programId) throw new Error("Fach aus dieser Musikschule wählen.");
  }
  if (refs.locationId) {
    const location = await tx.msLocation.findUnique({ where: { id: refs.locationId } });
    if (!location || location.programId !== programId) throw new Error("Unterrichtsort aus dieser Musikschule wählen.");
  }
}

function checkContractNumbers(noticeWeeks: number, priceCentsOverride: number | null) {
  if (!Number.isInteger(noticeWeeks) || noticeWeeks < 0 || noticeWeeks > 52) throw new Error("Die Kündigungsfrist muss zwischen 0 und 52 Wochen liegen.");
  if (priceCentsOverride !== null && (!Number.isInteger(priceCentsOverride) || priceCentsOverride < 0 || priceCentsOverride > 1_000_000)) throw new Error("Abweichenden Preis zwischen 0 und 10.000 € angeben.");
}

/** Legt einen Unterrichtsvertrag an, optional gleich mit dem ersten festen Termin. */
export async function createContract(db: DatabaseClient, programId: string, input: ContractInput, slot: SlotInput | null, actor: string) {
  if (!isDayKey(input.startDate)) throw new Error("Gültigen Vertragsbeginn angeben.");
  const noticeWeeks = input.noticeWeeks ?? 6;
  const priceCentsOverride = input.priceCentsOverride ?? null;
  checkContractNumbers(noticeWeeks, priceCentsOverride);
  return db.$transaction(async (tx) => {
    const student = await tx.person.findUnique({ where: { id: input.studentPersonId }, include: { studentProfile: true } });
    if (!student || student.programId !== programId) throw new Error("Schüler aus dieser Musikschule wählen.");
    if (!student.studentProfile) throw new Error("Verträge können nur für Schüler angelegt werden.");
    const subjectId = clean(input.subjectId);
    const locationId = clean(input.locationId);
    await checkRefs(tx, programId, { tariffId: input.tariffId, subjectId, locationId });
    const tariff = await tx.msTariff.findUniqueOrThrow({ where: { id: input.tariffId } });
    if (!tariff.active) throw new Error("Dieser Tarif ist nicht mehr aktiv.");
    const data = { studentPersonId: student.id, tariffId: tariff.id, subjectId: subjectId ?? tariff.subjectId, locationId, startDate: dateFromKey(input.startDate), noticeWeeks, priceCentsOverride, notes: clean(input.notes) };
    const contract = await tx.msContract.create({ data: { id: randomUUID(), programId, ...data } });
    await audit(tx, programId, actor, "CREATE", "MsContract", contract.id, "Unterrichtsvertrag angelegt", data);
    if (slot) await addSlotInTx(tx, contract.id, { ...slot, durationMinutes: slot.durationMinutes ?? tariff.durationMinutes, validFrom: slot.validFrom ?? input.startDate }, false, actor);
    return contract;
  });
}

export type ContractUpdate = { tariffId: string; subjectId?: string | null; locationId?: string | null; noticeWeeks: number; priceCentsOverride: number | null; status: string; notes?: string | null };

export async function updateContract(db: DatabaseClient, id: string, input: ContractUpdate, actor: string) {
  checkContractNumbers(input.noticeWeeks, input.priceCentsOverride);
  if (input.status !== "ACTIVE" && input.status !== "PAUSED") throw new Error("Status „Aktiv“ oder „Pausiert“ wählen.");
  return db.$transaction(async (tx) => {
    const existing = await tx.msContract.findUniqueOrThrow({ where: { id } });
    if (existing.status === "ENDED") throw new Error("Beendete Verträge können nicht mehr geändert werden.");
    const subjectId = clean(input.subjectId);
    const locationId = clean(input.locationId);
    await checkRefs(tx, existing.programId, { tariffId: input.tariffId, subjectId, locationId });
    const data = { tariffId: input.tariffId, subjectId, locationId, noticeWeeks: input.noticeWeeks, priceCentsOverride: input.priceCentsOverride, status: input.status, notes: clean(input.notes) };
    const contract = await tx.msContract.update({ where: { id }, data });
    await audit(tx, existing.programId, actor, "UPDATE", "MsContract", id, "Unterrichtsvertrag aktualisiert", data);
    return contract;
  });
}

/** Beendet einen Vertrag zum angegebenen letzten Unterrichtstag. Feste Termine enden mit. */
export async function endContract(db: DatabaseClient, id: string, endDate: string, actor: string) {
  if (!isDayKey(endDate)) throw new Error("Gültiges Vertragsende angeben.");
  return db.$transaction(async (tx) => {
    const existing = await tx.msContract.findUniqueOrThrow({ where: { id } });
    if (endDate < dayKey(existing.startDate)) throw new Error("Das Vertragsende liegt vor dem Beginn.");
    const end = dateFromKey(endDate);
    const contract = await tx.msContract.update({ where: { id }, data: { endDate: end, status: "ENDED" } });
    await tx.msLessonSlot.updateMany({ where: { contractId: id, OR: [{ validUntil: null }, { validUntil: { gt: end } }] }, data: { validUntil: end } });
    await audit(tx, existing.programId, actor, "UPDATE", "MsContract", id, `Unterrichtsvertrag beendet zum ${endDate}`);
    return contract;
  });
}

// ---------------------------------------------------------------- Feste Termine

async function addSlotInTx(tx: Tx, contractId: string, input: SlotInput, replaceExisting: boolean, actor: string) {
  const contract = await tx.msContract.findUniqueOrThrow({ where: { id: contractId }, include: { student: true } });
  if (contract.status === "ENDED") throw new Error("Beendete Verträge bekommen keine neuen Termine.");
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7) throw new Error("Gültigen Wochentag wählen.");
  if (!isTime(input.startTime)) throw new Error("Uhrzeit im Format HH:MM angeben.");
  const durationMinutes = Number(input.durationMinutes);
  checkDuration(durationMinutes);
  const validFrom = input.validFrom && isDayKey(input.validFrom) ? input.validFrom : dayKey(new Date());
  const locationId = clean(input.locationId);
  await checkRefs(tx, contract.programId, { locationId });

  if (replaceExisting) {
    const dayBefore = dateFromKey(addDays(validFrom, -1));
    await tx.msLessonSlot.updateMany({ where: { contractId, OR: [{ validUntil: null }, { validUntil: { gte: dateFromKey(validFrom) } }] }, data: { validUntil: dayBefore } });
    await tx.msLessonSlot.deleteMany({ where: { contractId, validFrom: { gt: dayBefore }, validUntil: dayBefore } });
  }

  // Überschneidungen mit anderen festen Terminen am selben Wochentag verhindern.
  const start = minutesOf(input.startTime);
  const end = start + durationMinutes;
  const others = await tx.msLessonSlot.findMany({
    where: { weekday: input.weekday, contract: { programId: contract.programId, status: { not: "ENDED" } }, OR: [{ validUntil: null }, { validUntil: { gte: dateFromKey(validFrom) } }] },
    include: { contract: { include: { student: true } } },
  });
  const clash = others.find((other) => {
    const otherStart = minutesOf(other.startTime);
    return otherStart < end && start < otherStart + other.durationMinutes;
  });
  if (clash) throw new Error(`Überschneidung mit ${clash.contract.student.firstName} ${clash.contract.student.lastName} um ${clash.startTime} Uhr.`);

  const slot = await tx.msLessonSlot.create({ data: { id: randomUUID(), contractId, weekday: input.weekday, startTime: input.startTime, durationMinutes, locationId, validFrom: dateFromKey(validFrom) } });
  await audit(tx, contract.programId, actor, "CREATE", "MsLessonSlot", slot.id, replaceExisting ? "Fester Termin geändert" : "Fester Termin angelegt", { weekday: 1, startTime: 1, durationMinutes: 1 });
  return slot;
}

/** Fügt einen festen Wochentermin hinzu. Mit `replaceExisting` enden die bisherigen Termine am Vortag. */
export async function addSlot(db: DatabaseClient, contractId: string, input: SlotInput, replaceExisting: boolean, actor: string) {
  return db.$transaction((tx) => addSlotInTx(tx, contractId, input, replaceExisting, actor));
}

/** Beendet einen festen Termin. Ein Termin, der noch nicht begonnen hat, wird gelöscht. */
export async function endSlot(db: DatabaseClient, slotId: string, lastDate: string, actor: string) {
  if (!isDayKey(lastDate)) throw new Error("Gültiges Datum angeben.");
  return db.$transaction(async (tx) => {
    const slot = await tx.msLessonSlot.findUniqueOrThrow({ where: { id: slotId }, include: { contract: true } });
    if (lastDate < dayKey(slot.validFrom)) await tx.msLessonSlot.delete({ where: { id: slotId } });
    else await tx.msLessonSlot.update({ where: { id: slotId }, data: { validUntil: dateFromKey(lastDate) } });
    await audit(tx, slot.contract.programId, actor, "UPDATE", "MsLessonSlot", slotId, `Fester Termin endet am ${lastDate}`);
  });
}

/**
 * Verschiebt einen festen Wochentermin ab einer bestimmten Stunde dauerhaft auf einen anderen Tag bzw. eine andere Uhrzeit.
 * Der bisherige Termin endet am Vortag, Dauer und Ort bleiben gleich. Ausfälle und Verlegungen davor bleiben erhalten.
 */
export async function moveSlot(db: DatabaseClient, input: { slotId: string; fromDate: string; newDate: string; newStartTime: string }, actor: string) {
  if (!isDayKey(input.fromDate) || !isDayKey(input.newDate)) throw new Error("Gültiges Datum angeben.");
  if (!isTime(input.newStartTime)) throw new Error("Uhrzeit im Format HH:MM angeben.");
  return db.$transaction(async (tx) => {
    const slot = await tx.msLessonSlot.findUniqueOrThrow({ where: { id: input.slotId } });
    const validFrom = input.newDate < input.fromDate ? input.newDate : input.fromDate;
    const lastOld = addDays(validFrom, -1);
    if (lastOld < dayKey(slot.validFrom)) await tx.msLessonSlot.delete({ where: { id: slot.id } });
    else await tx.msLessonSlot.update({ where: { id: slot.id }, data: { validUntil: dateFromKey(lastOld) } });
    const created = await addSlotInTx(tx, slot.contractId, { weekday: weekdayOf(input.newDate), startTime: input.newStartTime, durationMinutes: slot.durationMinutes, locationId: slot.locationId, validFrom }, false, actor);
    if (slot.validUntil) await tx.msLessonSlot.update({ where: { id: created.id }, data: { validUntil: slot.validUntil } });
    return created;
  });
}

/** Verlegt eine einzelne Stunde. Zurück auf Tag und Uhrzeit des festen Termins hebt die Verlegung auf. */
export async function moveLesson(db: DatabaseClient, input: { contractId: string; slotId: string; originalDate: string; newDate: string; newStartTime: string }, actor: string) {
  const slot = await db.msLessonSlot.findUniqueOrThrow({ where: { id: input.slotId } });
  if (slot.contractId !== input.contractId) throw new Error("Termin gehört nicht zu diesem Vertrag.");
  if (input.newDate === input.originalDate && input.newStartTime === slot.startTime) return removeException(db, input.contractId, input.originalDate, actor);
  return recordException(db, { contractId: input.contractId, date: input.originalDate, kind: "MOVED", newDate: input.newDate, newStartTime: input.newStartTime }, actor);
}

// ---------------------------------------------------------------- Ferien

export async function createHoliday(db: DatabaseClient, programId: string, input: { name: string; kind: string; startDate: string; endDate?: string | null }, actor: string) {
  const name = input.name.trim();
  if (!name) throw new Error("Bezeichnung angeben, z. B. Sommerferien.");
  if (!isKey(HOLIDAY_KINDS, input.kind)) throw new Error("Gültige Art wählen.");
  const endDate = input.endDate || input.startDate;
  if (!isDayKey(input.startDate) || !isDayKey(endDate)) throw new Error("Gültige Daten angeben.");
  if (endDate < input.startDate) throw new Error("Das Ende liegt vor dem Beginn.");
  return db.$transaction(async (tx) => {
    const holiday = await tx.msHoliday.create({ data: { id: randomUUID(), programId, name, kind: input.kind, startDate: dateFromKey(input.startDate), endDate: dateFromKey(endDate) } });
    await audit(tx, programId, actor, "CREATE", "MsHoliday", holiday.id, `${HOLIDAY_KINDS[input.kind as keyof typeof HOLIDAY_KINDS]} eingetragen: ${name}`);
    return holiday;
  });
}

export async function deleteHoliday(db: DatabaseClient, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const holiday = await tx.msHoliday.delete({ where: { id } });
    await audit(tx, holiday.programId, actor, "DELETE", "MsHoliday", id, `Freier Zeitraum entfernt: ${holiday.name}`);
  });
}

/** Übernimmt Schulferien und Feiertage für Thüringen. Bereits vorhandene Einträge (gleicher Name und Beginn) bleiben unberührt. */
export async function importHolidaysThueringen(db: DatabaseClient, programId: string, year: number, actor: string) {
  const vorgaben = vorgabenThueringen(year);
  if (!vorgaben.length) throw new Error("Für dieses Jahr sind keine Daten hinterlegt.");
  return db.$transaction(async (tx) => {
    const vorhanden = await tx.msHoliday.findMany({ where: { programId } });
    const schluessel = new Set(vorhanden.map((holiday) => `${holiday.name}|${dayKey(holiday.startDate)}`));
    let neu = 0;
    for (const vorgabe of vorgaben) {
      if (schluessel.has(`${vorgabe.name}|${vorgabe.startDate}`)) continue;
      await tx.msHoliday.create({ data: { id: randomUUID(), programId, name: vorgabe.name, kind: vorgabe.kind, startDate: dateFromKey(vorgabe.startDate), endDate: dateFromKey(vorgabe.endDate) } });
      neu += 1;
    }
    if (neu) await audit(tx, programId, actor, "CREATE", "MsHoliday", `thueringen-${year}`, `Ferien und Feiertage Thüringen ${year} übernommen (${neu} Einträge)`);
    return neu;
  });
}

// ---------------------------------------------------------------- Ausfälle und Verlegungen

export type ExceptionInput = { contractId: string; date: string; kind: string; makeUpRequired?: boolean; newDate?: string | null; newStartTime?: string | null; note?: string | null };

export async function recordException(db: DatabaseClient, input: ExceptionInput, actor: string) {
  if (!isDayKey(input.date)) throw new Error("Gültiges Datum angeben.");
  if (!isKey(EXCEPTION_KINDS, input.kind)) throw new Error("Gültige Art wählen.");
  const newDate = clean(input.newDate);
  const newStartTime = clean(input.newStartTime);
  if (input.kind === "MOVED") {
    if (!newDate || !isDayKey(newDate)) throw new Error("Für eine Verlegung den neuen Tag angeben.");
    if (newStartTime && !isTime(newStartTime)) throw new Error("Neue Uhrzeit im Format HH:MM angeben.");
  }
  const data = {
    kind: input.kind,
    makeUpRequired: input.kind === "MOVED" ? false : Boolean(input.makeUpRequired),
    newDate: input.kind === "MOVED" ? newDate : null,
    newStartTime: input.kind === "MOVED" ? newStartTime : null,
    note: clean(input.note),
    createdBy: actor,
  };
  return db.$transaction(async (tx) => {
    const contract = await tx.msContract.findUniqueOrThrow({ where: { id: input.contractId } });
    const exception = await tx.msLessonException.upsert({
      where: { contractId_date: { contractId: contract.id, date: input.date } },
      create: { id: randomUUID(), contractId: contract.id, date: input.date, ...data },
      update: data,
    });
    await audit(tx, contract.programId, actor, "UPSERT", "MsLessonException", exception.id, `${EXCEPTION_KINDS[input.kind as keyof typeof EXCEPTION_KINDS]} am ${input.date}`);
    return exception;
  });
}

/** Nimmt einen Ausfall oder eine Verlegung zurück, die Stunde findet wieder regulär statt. */
export async function removeException(db: DatabaseClient, contractId: string, date: string, actor: string) {
  return db.$transaction(async (tx) => {
    const contract = await tx.msContract.findUniqueOrThrow({ where: { id: contractId } });
    const { count } = await tx.msLessonException.deleteMany({ where: { contractId, date } });
    if (count) await audit(tx, contract.programId, actor, "DELETE", "MsLessonException", `${contractId}:${date}`, `Ausfall am ${date} zurückgenommen`);
  });
}

// ---------------------------------------------------------------- Wochenplan aus der Datenbank

export async function loadSchedule(db: DatabaseClient, programId: string, from: string, to: string): Promise<Lesson[]> {
  const fromDate = dateFromKey(from);
  const toDate = dateFromKey(to);
  const [contracts, holidays] = await Promise.all([
    db.msContract.findMany({
      where: { programId, startDate: { lte: toDate }, OR: [{ endDate: null }, { endDate: { gte: dateFromKey(addDays(from, -60)) } }] },
      include: { student: true, subject: true, location: true, slots: { include: { location: true } }, exceptions: true },
    }),
    db.msHoliday.findMany({ where: { programId, startDate: { lte: toDate }, endDate: { gte: fromDate } } }),
  ]);
  const scheduleContracts: ScheduleContract[] = contracts.map((contract) => ({
    id: contract.id,
    studentName: `${contract.student.firstName} ${contract.student.lastName}`,
    studentPersonId: contract.studentPersonId,
    subjectName: contract.subject?.name ?? null,
    locationName: contract.location?.name ?? null,
    status: contract.status,
    startDate: dayKey(contract.startDate),
    endDate: contract.endDate ? dayKey(contract.endDate) : null,
    slots: contract.slots.map((slot) => ({ id: slot.id, weekday: slot.weekday, startTime: slot.startTime, durationMinutes: slot.durationMinutes, locationName: slot.location?.name ?? null, validFrom: dayKey(slot.validFrom), validUntil: slot.validUntil ? dayKey(slot.validUntil) : null })),
    exceptions: contract.exceptions.map((exception) => ({ date: exception.date, kind: exception.kind, makeUpRequired: exception.makeUpRequired, newDate: exception.newDate, newStartTime: exception.newStartTime, note: exception.note })),
  }));
  const scheduleHolidays: ScheduleHoliday[] = holidays.map((holiday) => ({ name: holiday.name, startDate: dayKey(holiday.startDate), endDate: dayKey(holiday.endDate) }));
  return buildSchedule(from, to, scheduleContracts, scheduleHolidays);
}
