"use server";
// Musikschule Phase 3: Server-Aktionen für Tarife, Verträge, feste Termine, Ferien und Ausfälle.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, checked, optional, run, safeReturn, text } from "@/musikschule/form-helpers";
import { parseEuroToCents, weekdayOf } from "@/musikschule/unterricht";
import { addSlot, createContract, createHoliday, createTariff, deleteHoliday, importHolidaysThueringen, endContract, endSlot, moveLesson, moveSlot, recordException, removeException, updateContract, updateTariff, type TariffInput } from "@/musikschule/unterricht-service";

function int(formData: FormData, key: string, fallback?: number) {
  const value = text(formData, key);
  if (!value && fallback !== undefined) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number)) throw new Error("Bitte eine ganze Zahl angeben.");
  return number;
}

function tariffInput(formData: FormData): TariffInput {
  return {
    name: text(formData, "name"),
    subjectId: optional(formData, "subjectId"),
    kind: text(formData, "kind"),
    durationMinutes: int(formData, "durationMinutes", 45),
    billingMode: text(formData, "billingMode"),
    priceCents: parseEuroToCents(text(formData, "price")),
    taxRule: text(formData, "taxRule"),
    notes: optional(formData, "notes"),
    active: formData.has("activePresent") ? checked(formData, "active") : true,
  };
}

// ---------------------------------------------------------------- Tarife

export async function createTariffAction(formData: FormData) {
  await run("/unterricht?bereich=tarife", "Tarif angelegt.", async () => {
    const username = await actor("MANAGE_FINANCIALS");
    const program = await getProgram(getDb());
    return createTariff(getDb(), program.id, tariffInput(formData), username);
  });
}

export async function updateTariffAction(formData: FormData) {
  const id = text(formData, "id");
  await run("/unterricht?bereich=tarife", "Tarif gespeichert.", async () => updateTariff(getDb(), id, tariffInput(formData), await actor("MANAGE_FINANCIALS")));
}

// ---------------------------------------------------------------- Verträge

export async function createContractAction(formData: FormData) {
  const returnTo = safeReturn(formData, "/unterricht?bereich=vertraege");
  await run(returnTo, "Unterrichtsvertrag angelegt.", async () => {
    const username = await actor("MANAGE_PEOPLE");
    const program = await getProgram(getDb());
    const weekday = text(formData, "weekday");
    const startTime = text(formData, "startTime");
    const slot = weekday && startTime ? { weekday: Number(weekday), startTime, durationMinutes: text(formData, "durationMinutes") ? int(formData, "durationMinutes") : null, locationId: optional(formData, "locationId") } : null;
    return createContract(getDb(), program.id, {
      studentPersonId: text(formData, "studentPersonId"),
      tariffId: text(formData, "tariffId"),
      subjectId: optional(formData, "subjectId"),
      locationId: optional(formData, "locationId"),
      startDate: text(formData, "startDate"),
      noticeWeeks: int(formData, "noticeWeeks", 6),
      priceCentsOverride: parseEuroToCents(text(formData, "priceOverride")),
      notes: optional(formData, "notes"),
    }, slot, username);
  });
}

export async function updateContractAction(formData: FormData) {
  const id = text(formData, "id");
  await run(`/unterricht?bereich=vertraege&vertrag=${id}`, "Vertrag gespeichert.", async () => updateContract(getDb(), id, {
    tariffId: text(formData, "tariffId"),
    subjectId: optional(formData, "subjectId"),
    locationId: optional(formData, "locationId"),
    noticeWeeks: int(formData, "noticeWeeks", 6),
    priceCentsOverride: parseEuroToCents(text(formData, "priceOverride")),
    status: text(formData, "status"),
    notes: optional(formData, "notes"),
  }, await actor("MANAGE_PEOPLE")));
}

export async function endContractAction(formData: FormData) {
  const id = text(formData, "id");
  await run(`/unterricht?bereich=vertraege&vertrag=${id}`, "Vertrag beendet.", async () => endContract(getDb(), id, text(formData, "endDate"), await actor("MANAGE_PEOPLE")));
}

export async function addSlotAction(formData: FormData) {
  const contractId = text(formData, "contractId");
  await run(`/unterricht?bereich=vertraege&vertrag=${contractId}`, "Fester Termin gespeichert.", async () => addSlot(getDb(), contractId, {
    weekday: int(formData, "weekday"),
    startTime: text(formData, "startTime"),
    durationMinutes: int(formData, "durationMinutes", 45),
    locationId: optional(formData, "locationId"),
    validFrom: optional(formData, "validFrom"),
  }, checked(formData, "replaceExisting"), await actor("MANAGE_PEOPLE")));
}

export async function endSlotAction(formData: FormData) {
  const contractId = text(formData, "contractId");
  await run(`/unterricht?bereich=vertraege&vertrag=${contractId}`, "Fester Termin beendet.", async () => endSlot(getDb(), text(formData, "slotId"), text(formData, "lastDate"), await actor("MANAGE_PEOPLE")));
}

// ---------------------------------------------------------------- Ferien

export async function createHolidayAction(formData: FormData) {
  await run("/unterricht?bereich=ferien", "Zeitraum eingetragen.", async () => {
    const username = await actor("MANAGE_SETTINGS");
    const program = await getProgram(getDb());
    return createHoliday(getDb(), program.id, { name: text(formData, "name"), kind: text(formData, "kind"), startDate: text(formData, "startDate"), endDate: optional(formData, "endDate") }, username);
  });
}

export async function deleteHolidayAction(formData: FormData) {
  await run("/unterricht?bereich=ferien", "Zeitraum entfernt.", async () => deleteHoliday(getDb(), text(formData, "id"), await actor("MANAGE_SETTINGS")));
}

export async function importHolidaysThueringenAction(formData: FormData) {
  await run("/unterricht?bereich=ferien", "Ferien und Feiertage für Thüringen übernommen.", async () => {
    const username = await actor("MANAGE_SETTINGS");
    const program = await getProgram(getDb());
    return importHolidaysThueringen(getDb(), program.id, int(formData, "year"), username);
  });
}

// ---------------------------------------------------------------- Ausfälle

export async function recordExceptionAction(formData: FormData) {
  const returnTo = safeReturn(formData, "/unterricht");
  await run(returnTo, "Änderung am Termin gespeichert.", async () => recordException(getDb(), {
    contractId: text(formData, "contractId"),
    date: text(formData, "date"),
    kind: text(formData, "kind"),
    makeUpRequired: checked(formData, "makeUpRequired"),
    newDate: optional(formData, "newDate"),
    newStartTime: optional(formData, "newStartTime"),
    note: optional(formData, "note"),
  }, await actor("MANAGE_PEOPLE")));
}

export async function removeExceptionAction(formData: FormData) {
  const returnTo = safeReturn(formData, "/unterricht");
  await run(returnTo, "Termin findet wieder regulär statt.", async () => removeException(getDb(), text(formData, "contractId"), text(formData, "date"), await actor("MANAGE_PEOPLE")));
}

// ---------------------------------------------------------------- Wochenkalender

/** Stunde im Wochenkalender verschieben: nur diesen Termin oder ab dann jede Woche. */
export async function moveLessonAction(formData: FormData) {
  const returnTo = safeReturn(formData, "/unterricht");
  const series = text(formData, "scope") === "series";
  await run(returnTo, series ? "Fester Termin ab dieser Woche verschoben." : "Stunde verschoben.", async () => {
    const username = await actor("MANAGE_PEOPLE");
    const input = { contractId: text(formData, "contractId"), slotId: text(formData, "slotId"), originalDate: text(formData, "originalDate"), newDate: text(formData, "newDate"), newStartTime: text(formData, "newStartTime") };
    if (series) return moveSlot(getDb(), { slotId: input.slotId, fromDate: input.originalDate, newDate: input.newDate, newStartTime: input.newStartTime }, username);
    return moveLesson(getDb(), input, username);
  });
}

/** Neuer fester Wochentermin für einen bestehenden Vertrag, ab dem angeklickten Tag. */
export async function addSlotOnDayAction(formData: FormData) {
  const returnTo = safeReturn(formData, "/unterricht");
  const date = text(formData, "date");
  await run(returnTo, "Unterricht eingetragen, ab jetzt jede Woche.", async () => addSlot(getDb(), text(formData, "contractId"), {
    weekday: weekdayOf(date),
    startTime: text(formData, "startTime"),
    durationMinutes: int(formData, "durationMinutes", 45),
    validFrom: date,
  }, false, await actor("MANAGE_PEOPLE")));
}
