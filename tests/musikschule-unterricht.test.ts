// Musikschule: Tests für Tarife, Verträge, Wochenplan, Ferien und Ausfälle. Alle Daten sind erfunden.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PersonClassificationType } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/db";
import { createPerson } from "@/lib/inventory-service";
import { createLocation, createSubject } from "@/musikschule/stammdaten-service";
import { addDays, buildSchedule, countHeldLessons, earliestEndDate, mondayOf, parseEuroToCents, weekdayOf, type ScheduleContract } from "@/musikschule/unterricht";
import { addSlot, createContract, createHoliday, createTariff, endContract, loadSchedule, moveLesson, moveSlot, recordException, removeException, updateContract } from "@/musikschule/unterricht-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });

// Eigene Test-Musikschule, damit die Zählungen der Band-Office-Demodaten unberührt bleiben.
const TEST_PROGRAMM = "ms-test-unterricht";
beforeAll(async () => { await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} }); });

const ACTOR = "test-director";
// Ein fester Montag weit in der Zukunft, damit sich Tests nicht mit Demo-Daten überschneiden.
const MONTAG = "2031-03-03";

async function testSchueler(vorname: string) {
  return createPerson(db, { programId: TEST_PROGRAMM, firstName: vorname, lastName: "Unterrichtstest", classifications: [PersonClassificationType.STUDENT], student: { grade: 4 } }, ACTOR);
}

let tarifZaehler = 0;
async function testTarif(priceCents = 8500) {
  tarifZaehler += 1;
  return createTariff(db, TEST_PROGRAMM, { name: `Testtarif ${tarifZaehler} ${Date.now()}`, kind: "SINGLE", durationMinutes: 45, billingMode: "MONTHLY", priceCents, taxRule: "EXEMPT_4_21" }, ACTOR);
}

describe("Musikschule: Kalender-Hilfen", () => {
  it("rechnet mit Kalendertagen über Monats- und Zeitumstellungsgrenzen", () => {
    expect(weekdayOf("2031-03-03")).toBe(1);
    expect(weekdayOf("2031-03-09")).toBe(7);
    expect(mondayOf("2031-03-09")).toBe("2031-03-03");
    expect(addDays("2031-03-29", 2)).toBe("2031-03-31");
    expect(addDays("2031-10-25", 2)).toBe("2031-10-27");
    expect(earliestEndDate("2031-03-10", 6)).toBe("2031-04-30");
  });

  it("liest Euro-Beträge in Cent", () => {
    expect(parseEuroToCents("85")).toBe(8500);
    expect(parseEuroToCents("85,50 €")).toBe(8550);
    expect(parseEuroToCents("1.085,5")).toBe(108550);
    expect(parseEuroToCents("")).toBeNull();
    expect(() => parseEuroToCents("85,555")).toThrow();
  });

  it("baut einen Wochenplan mit Ferien, Ausfall und Verlegung", () => {
    const vertrag: ScheduleContract = {
      id: "v1", studentName: "Ella Beispiel", studentPersonId: "p1", subjectName: "Klavier", locationName: null, status: "ACTIVE",
      startDate: "2031-03-01", endDate: null,
      slots: [{ id: "s1", weekday: 2, startTime: "15:00", durationMinutes: 45, locationName: "Hausbesuch", validFrom: "2031-03-01", validUntil: null }],
      exceptions: [
        { date: "2031-03-11", kind: "CANCELLED_STUDENT", makeUpRequired: false, newDate: null, newStartTime: null, note: "krank" },
        { date: "2031-03-18", kind: "MOVED", makeUpRequired: false, newDate: "2031-03-20", newStartTime: "16:30", note: null },
      ],
    };
    const plan = buildSchedule("2031-03-01", "2031-03-31", [vertrag], [{ name: "Osterferien", startDate: "2031-03-24", endDate: "2031-03-28" }]);
    expect(plan.map((stunde) => `${stunde.date} ${stunde.startTime} ${stunde.status}`)).toEqual([
      "2031-03-04 15:00 PLANNED",
      "2031-03-11 15:00 CANCELLED_STUDENT",
      "2031-03-18 15:00 MOVED_AWAY",
      "2031-03-20 16:30 MOVED_HERE",
      "2031-03-25 15:00 HOLIDAY",
    ]);
    expect(plan[3].endTime).toBe("17:15");
    expect(countHeldLessons(plan).get("v1")).toBe(2);
  });
});

describe("Musikschule: Unterricht in der Datenbank", () => {
  it("prüft Tarife", async () => {
    await expect(createTariff(db, TEST_PROGRAMM, { name: "Ohne Preis", kind: "SINGLE", durationMinutes: 45, billingMode: "MONTHLY", priceCents: null, taxRule: "EXEMPT_4_21" }, ACTOR)).rejects.toThrow(/Preis/);
    await expect(createTariff(db, TEST_PROGRAMM, { name: "Falsche Art", kind: "QUARTET", durationMinutes: 45, billingMode: "MONTHLY", priceCents: 100, taxRule: "EXEMPT_4_21" }, ACTOR)).rejects.toThrow(/Unterrichtsart/);
    const fach = await createSubject(db, TEST_PROGRAMM, `Cajón ${Date.now()}`, ACTOR);
    const tarif = await createTariff(db, TEST_PROGRAMM, { name: "Cajón 30", subjectId: fach.id, kind: "SINGLE", durationMinutes: 30, billingMode: "PER_LESSON", priceCents: 2500, taxRule: "EXEMPT_4_21" }, ACTOR);
    expect(tarif.subjectId).toBe(fach.id);
    expect(await db.auditLog.count({ where: { entityType: "MsTariff", entityId: tarif.id } })).toBe(1);
  });

  it("legt einen Vertrag mit festem Termin an und zeigt ihn im Wochenplan", async () => {
    const schueler = await testSchueler("Lina");
    const tarif = await testTarif();
    const ort = await createLocation(db, TEST_PROGRAMM, { name: "Hausbesuch Testweg", kind: "HOME_VISIT", distanceKm: 4.2 }, ACTOR);
    const vertrag = await createContract(db, TEST_PROGRAMM, { studentPersonId: schueler.id, tariffId: tarif.id, locationId: ort.id, startDate: MONTAG }, { weekday: 1, startTime: "08:00" }, ACTOR);
    const woche = await loadSchedule(db, TEST_PROGRAMM, MONTAG, addDays(MONTAG, 6));
    const stunde = woche.find((eintrag) => eintrag.contractId === vertrag.id);
    expect(stunde).toMatchObject({ date: MONTAG, startTime: "08:00", endTime: "08:45", locationName: "Hausbesuch Testweg", status: "PLANNED" });
  });

  it("verhindert Überschneidungen und ersetzt Termine ab einem Stichtag", async () => {
    const [a, b] = await Promise.all([testSchueler("Paul"), testSchueler("Romy")]);
    const tarif = await testTarif();
    const vertragA = await createContract(db, TEST_PROGRAMM, { studentPersonId: a.id, tariffId: tarif.id, startDate: MONTAG }, { weekday: 6, startTime: "09:00" }, ACTOR);
    await expect(createContract(db, TEST_PROGRAMM, { studentPersonId: b.id, tariffId: tarif.id, startDate: MONTAG }, { weekday: 6, startTime: "09:30" }, ACTOR)).rejects.toThrow(/Überschneidung mit Paul/);
    expect(await db.msContract.count({ where: { studentPersonId: b.id } })).toBe(0);

    await addSlot(db, vertragA.id, { weekday: 6, startTime: "10:00", durationMinutes: 45, validFrom: addDays(MONTAG, 14) }, true, ACTOR);
    const plan = await loadSchedule(db, TEST_PROGRAMM, MONTAG, addDays(MONTAG, 27));
    const zeiten = plan.filter((stunde) => stunde.contractId === vertragA.id).map((stunde) => `${stunde.date} ${stunde.startTime}`);
    expect(zeiten).toEqual(["2031-03-08 09:00", "2031-03-15 09:00", "2031-03-22 10:00", "2031-03-29 10:00"]);
  });

  it("berücksichtigt Ferien, Ausfälle und das Vertragsende", async () => {
    const schueler = await testSchueler("Theo");
    const tarif = await testTarif();
    const vertrag = await createContract(db, TEST_PROGRAMM, { studentPersonId: schueler.id, tariffId: tarif.id, startDate: MONTAG }, { weekday: 7, startTime: "11:00" }, ACTOR);
    const sonntag = addDays(MONTAG, 6);
    await createHoliday(db, TEST_PROGRAMM, { name: "Testferien", kind: "SCHOOL_HOLIDAY", startDate: addDays(sonntag, 7), endDate: addDays(sonntag, 7) }, ACTOR);
    await recordException(db, { contractId: vertrag.id, date: sonntag, kind: "CANCELLED_TEACHER", makeUpRequired: true, note: "Fortbildung" }, ACTOR);
    await expect(recordException(db, { contractId: vertrag.id, date: sonntag, kind: "MOVED" }, ACTOR)).rejects.toThrow(/neuen Tag/);
    await endContract(db, vertrag.id, addDays(sonntag, 14), ACTOR);

    const status = async () => (await loadSchedule(db, TEST_PROGRAMM, MONTAG, addDays(MONTAG, 34))).filter((stunde) => stunde.contractId === vertrag.id).map((stunde) => stunde.status);
    expect(await status()).toEqual(["CANCELLED_TEACHER", "HOLIDAY", "PLANNED"]);
    await removeException(db, vertrag.id, sonntag, ACTOR);
    expect(await status()).toEqual(["PLANNED", "HOLIDAY", "PLANNED"]);
    await expect(updateContract(db, vertrag.id, { tariffId: tarif.id, noticeWeeks: 6, priceCentsOverride: null, status: "ACTIVE" }, ACTOR)).rejects.toThrow(/Beendete/);
  });

  it("legt Verträge nur für Schüler an und schützt Personen mit Vertrag vor dem Löschen", async () => {
    const elternteil = await createPerson(db, { programId: TEST_PROGRAMM, firstName: "Erika", lastName: "Unterrichtstest", classifications: [PersonClassificationType.GUARDIAN] }, ACTOR);
    const tarif = await testTarif();
    await expect(createContract(db, TEST_PROGRAMM, { studentPersonId: elternteil.id, tariffId: tarif.id, startDate: MONTAG }, null, ACTOR)).rejects.toThrow(/nur für Schüler/);
    const schueler = await testSchueler("Ole");
    await createContract(db, TEST_PROGRAMM, { studentPersonId: schueler.id, tariffId: tarif.id, startDate: MONTAG }, null, ACTOR);
    await expect(db.person.delete({ where: { id: schueler.id } })).rejects.toThrow();
  });
});

describe("Musikschule: Wochenkalender bearbeiten", () => {
  it("verschiebt eine einzelne Stunde und nimmt die Verlegung beim Zurückschieben wieder zurück", async () => {
    const schueler = await testSchueler("Wanda");
    const vertrag = await createContract(db, TEST_PROGRAMM, { studentPersonId: schueler.id, tariffId: (await testTarif()).id, startDate: MONTAG }, { weekday: 3, startTime: "07:00" }, ACTOR);
    const mittwoch = addDays(MONTAG, 9);
    let woche = (await loadSchedule(db, TEST_PROGRAMM, addDays(MONTAG, 7), addDays(MONTAG, 13))).filter((stunde) => stunde.contractId === vertrag.id);
    const stunde = woche[0];
    expect(stunde).toMatchObject({ date: mittwoch, startTime: "07:00", status: "PLANNED" });
    await moveLesson(db, { contractId: vertrag.id, slotId: stunde.slotId, originalDate: mittwoch, newDate: addDays(mittwoch, 1), newStartTime: "07:30" }, ACTOR);
    woche = (await loadSchedule(db, TEST_PROGRAMM, addDays(MONTAG, 7), addDays(MONTAG, 13))).filter((eintrag) => eintrag.contractId === vertrag.id);
    expect(woche.map((eintrag) => `${eintrag.date} ${eintrag.startTime} ${eintrag.status}`)).toEqual([`${mittwoch} 07:00 MOVED_AWAY`, `${addDays(mittwoch, 1)} 07:30 MOVED_HERE`]);
    await moveLesson(db, { contractId: vertrag.id, slotId: stunde.slotId, originalDate: mittwoch, newDate: mittwoch, newStartTime: "07:00" }, ACTOR);
    woche = (await loadSchedule(db, TEST_PROGRAMM, addDays(MONTAG, 7), addDays(MONTAG, 13))).filter((eintrag) => eintrag.contractId === vertrag.id);
    expect(woche.map((eintrag) => eintrag.status)).toEqual(["PLANNED"]);

    // Ab dieser Woche dauerhaft donnerstags 07:15: frühere Wochen bleiben am Mittwoch.
    await moveSlot(db, { slotId: stunde.slotId, fromDate: mittwoch, newDate: addDays(mittwoch, 1), newStartTime: "07:15" }, ACTOR);
    const plan = (await loadSchedule(db, TEST_PROGRAMM, MONTAG, addDays(MONTAG, 20))).filter((eintrag) => eintrag.contractId === vertrag.id);
    expect(plan.map((eintrag) => `${eintrag.date} ${eintrag.startTime}`)).toEqual([`${addDays(MONTAG, 2)} 07:00`, `${addDays(mittwoch, 1)} 07:15`, `${addDays(mittwoch, 8)} 07:15`]);
  });
});

describe("Musikschule: Ferien Thüringen", () => {
  it("berechnet Ostern und die Feiertage", async () => {
    const { ostersonntag, feiertageThueringen, vorgabenThueringen } = await import("@/musikschule/ferien-thueringen");
    expect(ostersonntag(2027)).toBe("2027-03-28");
    expect(ostersonntag(2028)).toBe("2028-04-16");
    const tage = Object.fromEntries(feiertageThueringen(2027).map((tag) => [tag.name, tag.startDate]));
    expect(tage).toMatchObject({ Karfreitag: "2027-03-26", Ostermontag: "2027-03-29", "Christi Himmelfahrt": "2027-05-06", Pfingstmontag: "2027-05-17", Weltkindertag: "2027-09-20", Reformationstag: "2027-10-31" });
    expect(vorgabenThueringen(2027).filter((eintrag) => eintrag.kind === "SCHOOL_HOLIDAY").map((eintrag) => eintrag.name)).toEqual(["Winterferien", "Osterferien", "Ferientag (Brückentag)", "Sommerferien", "Herbstferien", "Weihnachtsferien"]);
  });

  it("übernimmt Vorgaben nur einmal", async () => {
    const { importHolidaysThueringen } = await import("@/musikschule/unterricht-service");
    const erste = await importHolidaysThueringen(db, TEST_PROGRAMM, 2028, ACTOR);
    expect(erste).toBe(15); // 4 Schulferien-Zeiträume, 11 Feiertage
    expect(await importHolidaysThueringen(db, TEST_PROGRAMM, 2028, ACTOR)).toBe(0);
  });
});
