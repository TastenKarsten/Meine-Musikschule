// Musikschule: Tests für die Verbindung zur Kalender-App des Macs. Alle Daten sind erfunden; das
// Hilfsprogramm wird nachgebildet, echte Kalender werden nie gelesen.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { eventDays } from "@/musikschule/kalender";
import { macCalendarEvents, type MacBridge, type MacEvent } from "@/musikschule/kalender-mac";
import { createCalendarEvent, deleteCalendarEvent, deleteCalendarSource, loadCalendarEvents, saveCalendarSource, updateCalendarEvent, writableCalendars } from "@/musikschule/kalender-service";

const db = createPrismaClient(process.env.DATABASE_URL);
const PROGRAMM = "ms-test-kalender-mac";
const ACTOR = "test-director";
beforeAll(async () => { await db.program.upsert({ where: { id: PROGRAMM }, create: { id: PROGRAMM, name: "Test-Musikschule" }, update: {} }); });
afterAll(async () => { await db.$disconnect(); });

const SERIE = { id: "serie-1", uid: "serie-1", title: "Klavier Lina", allDay: false, calendar: "Musikschule", recurring: true, editable: true, modified: "2033-01-01T00:00:00.000Z" };
const TERMINE: MacEvent[] = [
  { ...SERIE, start: "2033-01-04T14:00:00.000Z", end: "2033-01-04T14:45:00.000Z", occurrence: "2033-01-04T14:00:00.000Z", location: "Erfurt-Nord" },
  { ...SERIE, start: "2033-01-11T14:00:00.000Z", end: "2033-01-11T14:45:00.000Z", occurrence: "2033-01-11T14:00:00.000Z" },
  // Ganztägig: EventKit liefert Mitternacht Ortszeit; maßgeblich sind die Kalendertage.
  { id: "ferien-1", uid: "ferien-1", title: "Fortbildung", start: "2033-01-09T23:00:00.000Z", end: "2033-01-11T22:59:59.000Z", allDay: true, startDay: "2033-01-10", endDay: "2033-01-11", calendar: "Ferien/Feiertage", recurring: false, editable: false },
];

function fakeMac(answer?: { ok: false; error: string }) {
  const calls: Array<Record<string, unknown>> = [];
  const mac: MacBridge = async (request) => {
    calls.push(request);
    return answer ?? { ok: true, events: request.action === "events" ? TERMINE : undefined };
  };
  return { mac, calls };
}

describe("Musikschule: Kalender-App des Macs", () => {
  const jetzt = new Date("2033-01-05T10:00:00Z");
  const von = new Date("2033-01-02T23:00:00Z");
  const bis = new Date("2033-01-16T23:00:00Z");
  const zeit = { date: "2033-01-12", startTime: "16:00", endTime: "16:45", allDay: false, title: "Klavier Lina", location: "Erfurt-Nord" };

  it("bringt Termine in die Form des Wochenplans", () => {
    const termine = macCalendarEvents(TERMINE, von, bis, "Mac-Kalender", "quelle");
    expect(termine.map((termin) => termin.title)).toEqual(["Klavier Lina", "Fortbildung", "Klavier Lina"]);
    expect(eventDays(termine[1])).toEqual(["2033-01-10", "2033-01-11"]);
    expect(termine[1]).toMatchObject({ sourceId: null, href: null });
    expect(termine[0]).toMatchObject({ sourceId: "quelle", href: "serie-1", occurrence: "2033-01-04T14:00:00.000Z" });
  });

  it("verbindet ohne Zugangsdaten, liest nur die genannten Kalender und nutzt den Zwischenspeicher", async () => {
    await expect(saveCalendarSource(db, PROGRAMM, { kind: "MAC", name: "", calendarNames: " " }, ACTOR)).rejects.toThrow(/Namen/);
    const quelle = await saveCalendarSource(db, PROGRAMM, { kind: "MAC", name: "", calendarNames: "Musikschule, Ferien/Feiertage", username: "x@example.com", secret: "geheim" }, ACTOR);
    expect(quelle).toMatchObject({ name: "Mac-Kalender", username: null, secret: null });
    expect((await writableCalendars(db, PROGRAMM)).map((eintrag) => eintrag.calendar)).toEqual(["Musikschule", "Ferien/Feiertage"]);
    const { mac, calls } = fakeMac();
    const erst = await loadCalendarEvents(db, PROGRAMM, von, bis, { mac, now: jetzt, force: true });
    expect(erst.problems).toEqual([]);
    expect(erst.events).toHaveLength(3);
    expect(calls[0]).toMatchObject({ action: "events", calendars: ["Musikschule", "Ferien/Feiertage"], ask: true });
    await loadCalendarEvents(db, PROGRAMM, von, bis, { mac, now: new Date(jetzt.getTime() + 30_000) });
    expect(calls).toHaveLength(1);
    // Beim normalen Anzeigen darf kein Fenster aufgehen.
    await loadCalendarEvents(db, PROGRAMM, von, bis, { mac, now: new Date(jetzt.getTime() + 120_000) });
    expect(calls[1].ask).toBe(false);
    const gesperrt = await loadCalendarEvents(db, PROGRAMM, von, bis, { mac: fakeMac({ ok: false, error: "Kein Zugriff" }).mac, now: new Date(jetzt.getTime() + 300_000) });
    expect(gesperrt.problems[0].message).toBe("Kein Zugriff");
    expect(gesperrt.events).toHaveLength(3);
    // Woche außerhalb des Zwischenspeichers: nur ansehen.
    await loadCalendarEvents(db, PROGRAMM, von, bis, { mac, now: jetzt, force: true });
    const fern = await loadCalendarEvents(db, PROGRAMM, von, new Date("2034-01-01T00:00:00Z"), { mac, now: jetzt });
    expect(fern.events.every((termin) => termin.href === null)).toBe(true);
    await deleteCalendarSource(db, PROGRAMM, quelle.id, ACTOR);
  });

  it("legt an, ändert und löscht nur bekannte Termine", async () => {
    const quelle = await saveCalendarSource(db, PROGRAMM, { kind: "MAC", name: "Mac", calendarNames: "Musikschule, Ferien/Feiertage" }, ACTOR);
    const { mac, calls } = fakeMac();
    const laden = () => loadCalendarEvents(db, PROGRAMM, von, bis, { mac, now: jetzt });
    await laden();

    await createCalendarEvent(db, PROGRAMM, { sourceId: quelle.id, calendar: "musikschule", ...zeit }, ACTOR, { mac });
    expect(calls.at(-1)).toMatchObject({ action: "create", calendar: "Musikschule", newStart: "2033-01-12T15:00:00.000Z", newEnd: "2033-01-12T15:45:00.000Z" });
    await expect(createCalendarEvent(db, PROGRAMM, { sourceId: quelle.id, calendar: "Privat", ...zeit }, ACTOR, { mac })).rejects.toThrow(/Privat/);
    // Sommerzeit: 16:00 Berlin = 14:00 UTC
    await createCalendarEvent(db, PROGRAMM, { sourceId: quelle.id, calendar: "Musikschule", ...zeit, date: "2033-07-04" }, ACTOR, { mac });
    expect(calls.at(-1)).toMatchObject({ newStart: "2033-07-04T14:00:00.000Z" });
    await laden();

    const vorkommen = { sourceId: quelle.id, href: "serie-1", occurrence: "2033-01-11T14:00:00.000Z" };
    await updateCalendarEvent(db, PROGRAMM, { ...vorkommen, scope: "single", ...zeit }, ACTOR, { mac });
    expect(calls.at(-1)).toMatchObject({ action: "update", id: "serie-1", start: "2033-01-11T14:00:00.000Z", modified: SERIE.modified, scope: "single", calendars: ["Musikschule", "Ferien/Feiertage"] });
    await expect(updateCalendarEvent(db, PROGRAMM, { ...vorkommen, scope: "series", ...zeit }, ACTOR, { mac })).rejects.toThrow(/Wochentag/);
    await updateCalendarEvent(db, PROGRAMM, { ...vorkommen, scope: "series", ...zeit, date: "2033-01-11" }, ACTOR, { mac });
    expect(calls.at(-1)).toMatchObject({ scope: "series", startTime: "16:00", endTime: "16:45" });
    await expect(updateCalendarEvent(db, PROGRAMM, { ...vorkommen, scope: "single", ...zeit, endTime: "15:00" }, ACTOR, { mac })).rejects.toThrow(/Ende/);

    const vorher = calls.length;
    await expect(deleteCalendarEvent(db, PROGRAMM, { sourceId: quelle.id, href: "fremd", occurrence: null, scope: "single" }, ACTOR, { mac })).rejects.toThrow(/nicht gefunden/);
    await expect(deleteCalendarEvent(db, PROGRAMM, { sourceId: quelle.id, href: "ferien-1", occurrence: null, scope: "single" }, ACTOR, { mac })).rejects.toThrow(/nicht gefunden/);
    expect(calls.length).toBe(vorher);
    await deleteCalendarEvent(db, PROGRAMM, { ...vorkommen, scope: "single" }, ACTOR, { mac });
    expect(calls.at(-1)).toMatchObject({ action: "delete", scope: "single" });

    // Schlägt eine Änderung fehl, wird beim nächsten Anzeigen neu geladen.
    await laden();
    await expect(deleteCalendarEvent(db, PROGRAMM, { ...vorkommen, scope: "single" }, ACTOR, { mac: fakeMac({ ok: false, error: "inzwischen geändert" }).mac })).rejects.toThrow(/inzwischen/);
    expect((await db.msCalendarSource.findUniqueOrThrow({ where: { id: quelle.id } })).fetchedAt).toBeNull();
    await deleteCalendarSource(db, PROGRAMM, quelle.id, ACTOR);
  });
});
