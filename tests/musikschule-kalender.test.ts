// Musikschule: Tests für eingebundene Kalender (iCloud/CalDAV und iCal-Link). Alle Daten sind erfunden,
// der Kalenderdienst wird nachgebildet; es gibt keine Verbindung ins Internet.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { berlinTime, buildEventIcs, editEventIcs, eventDays, parseIcsEvents, parseMultistatus, removeOccurrenceIcs } from "@/musikschule/kalender";
import { createCalendarEvent, deleteCalendarEvent, deleteCalendarSource, fetchCalDav, loadCalendarEvents, saveCalendarSource, updateCalendarEvent, writableCalendars } from "@/musikschule/kalender-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const TEST_PROGRAMM = "ms-test-kalender";
const ACTOR = "test-director";
beforeAll(async () => { await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} }); });

const BERLIN = `BEGIN:VTIMEZONE
TZID:Europe/Berlin
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19810329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
TZNAME:MESZ
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19961027T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
TZNAME:MEZ
END:STANDARD
END:VTIMEZONE`;

// Wöchentlich dienstags 15:00–15:45, eine Stunde verlegt, eine gestrichen; dazu ein ganztägiger Termin.
const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//DE
${BERLIN}
BEGIN:VEVENT
UID:klavier-1
DTSTART;TZID=Europe/Berlin:20330104T150000
DTEND;TZID=Europe/Berlin:20330104T154500
RRULE:FREQ=WEEKLY;COUNT=10
EXDATE;TZID=Europe/Berlin:20330118T150000
SUMMARY:Klavier Lina
LOCATION:Erfurt-Nord
END:VEVENT
BEGIN:VEVENT
UID:klavier-1
RECURRENCE-ID;TZID=Europe/Berlin:20330111T150000
DTSTART;TZID=Europe/Berlin:20330112T170000
DTEND;TZID=Europe/Berlin:20330112T174500
SUMMARY:Klavier Lina (verlegt)
END:VEVENT
BEGIN:VEVENT
UID:frei-1
DTSTART;VALUE=DATE:20330110
DTEND;VALUE=DATE:20330112
SUMMARY:Fortbildung
END:VEVENT
END:VCALENDAR`;

describe("Musikschule: Kalender lesen", () => {
  it("versteht Wiederholungen, Ausnahmen, gestrichene Termine und ganztägige Termine", () => {
    const events = parseIcsEvents([ICS], new Date("2033-01-03T00:00:00Z"), new Date("2033-01-24T00:00:00Z"), "iCloud");
    const lina = events.filter((event) => event.uid === "klavier-1");
    expect(lina.map((event) => `${event.start.toISOString()} ${event.title}`)).toEqual([
      "2033-01-04T14:00:00.000Z Klavier Lina",
      "2033-01-12T16:00:00.000Z Klavier Lina (verlegt)",
    ]);
    expect(berlinTime(lina[0].start)).toBe("15:00");
    expect(lina[0].location).toBe("Erfurt-Nord");
    const frei = events.find((event) => event.uid === "frei-1")!;
    expect(frei.allDay).toBe(true);
    expect(eventDays(frei)).toEqual(["2033-01-10", "2033-01-11"]);
    expect(eventDays(lina[0])).toEqual(["2033-01-04"]);
    // Sommerzeit: 15:00 Berlin = 13:00 UTC
    const sommer = parseIcsEvents([ICS.replace(/2033010/g, "2033070").replace("COUNT=10", "COUNT=1")], new Date("2033-07-01T00:00:00Z"), new Date("2033-07-10T00:00:00Z"), "x");
    expect(sommer.find((event) => event.uid === "klavier-1")?.start.toISOString()).toBe("2033-07-04T13:00:00.000Z");
    expect(parseIcsEvents(["kein Kalender"], new Date(0), new Date(), "x")).toEqual([]);
    // Ohne VTIMEZONE bzw. ohne Zeitzone: als Berliner Ortszeit lesen, unabhängig von der Server-Zeitzone.
    const ohneZone = parseIcsEvents(["BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:z\nDTSTART;TZID=Europe/Berlin:20331221T180000\nDTEND;TZID=Europe/Berlin:20331221T190000\nSUMMARY:Elternabend\nEND:VEVENT\nBEGIN:VEVENT\nUID:f\nDTSTART:20330704T150000\nDTEND:20330704T160000\nSUMMARY:Schwebend\nEND:VEVENT\nEND:VCALENDAR"], new Date("2033-01-01T00:00:00Z"), new Date("2034-01-01T00:00:00Z"), "x");
    expect(ohneZone.map((event) => event.start.toISOString())).toEqual(["2033-07-04T13:00:00.000Z", "2033-12-21T17:00:00.000Z"]);
  });

  it("liest WebDAV-Antworten mit beliebigen Präfixen", () => {
    const entries = parseMultistatus(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/123/calendars/abc/</d:href><d:propstat><d:prop><d:displayname>Musik &amp; Schule</d:displayname><d:resourcetype><d:collection/><cal:calendar xmlns:cal="urn:ietf:params:xml:ns:caldav"/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>`);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ href: "/123/calendars/abc/", displayName: "Musik & Schule", isCalendar: true });
  });
});

/** Nachgebildeter iCloud-Kalenderdienst mit Weiterleitung auf einen Partition-Server. */
function fakeICloud(options: { password?: string } = {}) {
  const calls: Array<{ method: string; url: string; auth: string | null }> = [];
  const MS = "https://p01-caldav.icloud.com/1234/calendars/ms/";
  const files = new Map<string, { text: string; etag: string }>([[`${MS}klavier-1.ics`, { text: ICS, etag: '"v1"' }]]);
  let version = 1;
  const xml = (body: string) => new Response(`<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${body}</multistatus>`, { status: 207 });
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ method: init?.method ?? "GET", url, auth: headers.get("authorization") });
    const expected = `Basic ${Buffer.from(`lehrkraft@example.com:${options.password ?? "abcd-efgh-ijkl-mnop"}`).toString("base64")}`;
    if (headers.get("authorization") !== expected) return new Response("", { status: 401 });
    if (url === "https://caldav.icloud.com/") return xml(`<response><href>/</href><propstat><prop><current-user-principal><href>/1234/principal/</href></current-user-principal></prop></propstat></response>`);
    if (url === "https://caldav.icloud.com/1234/principal/") return new Response("", { status: 301, headers: { location: "https://p01-caldav.icloud.com/1234/principal/" } });
    if (url === "https://p01-caldav.icloud.com/1234/principal/") return xml(`<response><href>/1234/principal/</href><propstat><prop><C:calendar-home-set><href>https://p01-caldav.icloud.com/1234/calendars/</href></C:calendar-home-set></prop></propstat></response>`);
    if (url === "https://p01-caldav.icloud.com/1234/calendars/") return xml(
      `<response><href>/1234/calendars/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>` +
      `<response><href>/1234/calendars/home/</href><propstat><prop><displayname>Privat</displayname><resourcetype><collection/><C:calendar/></resourcetype></prop></propstat></response>` +
      `<response><href>/1234/calendars/ms/</href><propstat><prop><displayname>Musikschule</displayname><resourcetype><collection/><C:calendar/></resourcetype></prop></propstat></response>`);
    if (url === MS && init?.method === "REPORT") {
      expect(String(init.body)).toContain("time-range");
      return xml([...files].map(([href, file]) => `<response><href>${new URL(href).pathname}</href><propstat><prop><getetag>${file.etag}</getetag><C:calendar-data><![CDATA[${file.text}]]></C:calendar-data></prop></propstat></response>`).join(""));
    }
    if (url.startsWith(MS) && url.endsWith(".ics")) {
      const file = files.get(url);
      const method = init?.method ?? "GET";
      if (method === "GET") return file ? new Response(file.text, { status: 200, headers: { etag: file.etag } }) : new Response("", { status: 404 });
      if (headers.get("if-none-match") === "*" && file) return new Response("", { status: 412 });
      if (headers.get("if-match") && headers.get("if-match") !== file?.etag) return new Response("", { status: 412 });
      if (method === "DELETE") { files.delete(url); return new Response(null, { status: 204 }); }
      if (method === "PUT") {
        expect(headers.get("content-type")).toContain("text/calendar");
        files.set(url, { text: String(init?.body), etag: `"v${++version}"` });
        return new Response(null, { status: file ? 204 : 201 });
      }
    }
    if (url.includes("/calendars/home/")) throw new Error("Privater Kalender darf nicht gelesen werden");
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls, files, MS };
}

describe("Musikschule: iCloud-Kalender", () => {
  it("findet den Kalender per Name, folgt Weiterleitungen und liest nur diesen Kalender", async () => {
    const cloud = fakeICloud();
    const texts = await fetchCalDav(cloud.fetchImpl, { serverUrl: "https://caldav.icloud.com/", username: "lehrkraft@example.com", secret: "abcd-efgh-ijkl-mnop", calendarNames: "musikschule" }, new Date("2033-01-01T00:00:00Z"), new Date("2033-02-01T00:00:00Z"));
    expect(texts).toHaveLength(1);
    expect(cloud.calls.every((call) => call.url.startsWith("https://"))).toBe(true);
    await expect(fetchCalDav(cloud.fetchImpl, { serverUrl: "https://caldav.icloud.com/", username: "lehrkraft@example.com", secret: "abcd-efgh-ijkl-mnop", calendarNames: "Ferien" }, new Date(), new Date())).rejects.toThrow(/„Ferien“ nicht gefunden. Vorhanden: Privat, Musikschule/);
    await expect(fetchCalDav(fakeICloud({ password: "anders" }).fetchImpl, { serverUrl: "https://caldav.icloud.com/", username: "lehrkraft@example.com", secret: "abcd-efgh-ijkl-mnop", calendarNames: "Musikschule" }, new Date(), new Date())).rejects.toThrow(/app-spezifisches Passwort/);
  });

  it("speichert Zugangsdaten, nutzt den Zwischenspeicher und zeigt bei Ausfall die letzten Termine", async () => {
    await expect(saveCalendarSource(db, TEST_PROGRAMM, { kind: "ICLOUD", name: "iCloud", username: "keine-mail", secret: "x", calendarNames: "Musikschule" }, ACTOR)).rejects.toThrow(/Apple-ID/);
    await expect(saveCalendarSource(db, TEST_PROGRAMM, { kind: "ICS", name: "Link", icsUrl: "http://unsicher.example.com/a.ics" }, ACTOR)).rejects.toThrow(/https/);
    const quelle = await saveCalendarSource(db, TEST_PROGRAMM, { kind: "ICLOUD", name: "iCloud", username: "lehrkraft@example.com", secret: "abcd efgh ijkl mnop", calendarNames: "Musikschule" }, ACTOR);
    expect(quelle.secret).toBe("abcdefghijklmnop");
    // Passwort beim Bearbeiten leer lassen: bleibt erhalten.
    const bearbeitet = await saveCalendarSource(db, TEST_PROGRAMM, { kind: "ICLOUD", name: "iCloud", username: "lehrkraft@example.com", secret: "", calendarNames: "Musikschule" }, ACTOR, quelle.id);
    expect(bearbeitet.secret).toBe("abcdefghijklmnop");
    await db.msCalendarSource.update({ where: { id: quelle.id }, data: { secret: "abcd-efgh-ijkl-mnop" } });

    const jetzt = new Date("2033-01-05T10:00:00Z");
    const woche = [new Date("2033-01-02T23:00:00Z"), new Date("2033-01-16T00:00:00Z")] as const;
    const cloud = fakeICloud();
    const erst = await loadCalendarEvents(db, TEST_PROGRAMM, woche[0], woche[1], { fetchImpl: cloud.fetchImpl, now: jetzt });
    expect(erst.problems).toEqual([]);
    expect(erst.events.map((event) => event.title)).toEqual(["Klavier Lina", "Fortbildung", "Klavier Lina (verlegt)"]);
    const anzahl = cloud.calls.length;
    await loadCalendarEvents(db, TEST_PROGRAMM, woche[0], woche[1], { fetchImpl: cloud.fetchImpl, now: new Date(jetzt.getTime() + 60_000) });
    expect(cloud.calls.length).toBe(anzahl);

    const offline = (async () => { throw new Error("offline"); }) as typeof fetch;
    const spaeter = await loadCalendarEvents(db, TEST_PROGRAMM, woche[0], woche[1], { fetchImpl: offline, now: new Date(jetzt.getTime() + 3_600_000) });
    expect(spaeter.problems[0].message).toMatch(/nicht erreichbar/);
    expect(spaeter.events).toHaveLength(3);

    await deleteCalendarSource(db, TEST_PROGRAMM, quelle.id, ACTOR);
    expect(await db.msCalendarSource.count({ where: { programId: TEST_PROGRAMM } })).toBe(0);
  });
});

describe("Musikschule: Kalendertermine schreiben", () => {
  const woche = { date: "2033-01-11", startTime: "16:00", endTime: "16:45", allDay: false, title: "Klavier Lina", location: "Erfurt-Nord" };

  it("ändert ein einzelnes Vorkommen, die Serie und streicht ein Vorkommen", () => {
    const vorkommen = "2033-01-25T14:00:00.000Z"; // Dienstag 15:00 Berlin
    const einzeln = editEventIcs(ICS, { ...woche, date: "2033-01-26", startTime: "18:00", endTime: "18:45" }, { occurrence: vorkommen, scope: "single" }, new Date("2033-01-01T00:00:00Z"));
    let termine = parseIcsEvents([einzeln], new Date("2033-01-24T00:00:00Z"), new Date("2033-01-31T00:00:00Z"), "x");
    expect(termine.map((termin) => `${termin.start.toISOString()} ${termin.occurrence}`)).toEqual([`2033-01-26T17:00:00.000Z ${vorkommen}`]);
    // Dasselbe Vorkommen noch einmal ändern: keine zweite Ausnahme.
    const nochmal = editEventIcs(einzeln, { ...woche, date: "2033-01-27", startTime: "09:00", endTime: "09:45" }, { occurrence: vorkommen, scope: "single" });
    expect(nochmal.match(/RECURRENCE-ID/g)).toHaveLength(2);
    // Bestehende Ausnahme (verlegt am 12.01.) bleibt erhalten; die Serie bekommt 16:00 als neue Uhrzeit.
    const serie = editEventIcs(ICS, { ...woche, date: "2033-01-04", startTime: "16:00", endTime: "16:30", title: "Klavier Lina neu" }, { occurrence: "2033-01-04T14:00:00.000Z", scope: "series" });
    termine = parseIcsEvents([serie], new Date("2033-01-03T00:00:00Z"), new Date("2033-01-17T00:00:00Z"), "x").filter((termin) => termin.uid === "klavier-1");
    expect(termine.map((termin) => `${berlinTime(termin.start)}–${berlinTime(termin.end)} ${termin.title}`)).toEqual(["16:00–16:30 Klavier Lina neu", "17:00–17:45 Klavier Lina (verlegt)"]);
    // Der gestrichene 18.01. bleibt gestrichen.
    expect(parseIcsEvents([serie], new Date("2033-01-17T00:00:00Z"), new Date("2033-01-24T00:00:00Z"), "x")).toEqual([]);
    // Sommerzeit: weiterhin 16:00 Ortszeit.
    const sommer = parseIcsEvents([serie.replace("COUNT=10", "COUNT=30")], new Date("2033-07-01T00:00:00Z"), new Date("2033-07-08T00:00:00Z"), "x");
    expect(sommer.map((termin) => berlinTime(termin.start))).toEqual(["16:00"]);
    expect(() => editEventIcs(ICS, { ...woche, date: "2033-01-05" }, { occurrence: "2033-01-04T14:00:00.000Z", scope: "series" })).toThrow(/Wochentag/);
    const ohne = removeOccurrenceIcs(einzeln, vorkommen)!;
    expect(parseIcsEvents([ohne], new Date("2033-01-24T00:00:00Z"), new Date("2033-01-31T00:00:00Z"), "x")).toEqual([]);
    expect(removeOccurrenceIcs(ICS.replace("RRULE:FREQ=WEEKLY;COUNT=10\n", ""), null)).toBeNull();
  });

  it("baut neue Termine mit Berliner Zeitzone und prüft Eingaben", () => {
    const text = buildEventIcs("neu-1", { ...woche, date: "2033-07-04", location: null });
    expect(text).toContain("DTSTART;TZID=Europe/Berlin:20330704T160000");
    expect(text).toContain("BEGIN:VTIMEZONE");
    expect(parseIcsEvents([text], new Date("2033-07-01T00:00:00Z"), new Date("2033-07-08T00:00:00Z"), "x")[0].start.toISOString()).toBe("2033-07-04T14:00:00.000Z");
    const ganz = buildEventIcs("neu-2", { ...woche, allDay: true, endDate: "2033-01-12" });
    expect(ganz).toContain("DTEND;VALUE=DATE:20330113");
    expect(() => buildEventIcs("x", { ...woche, title: " " })).toThrow(/Titel/);
    expect(() => buildEventIcs("x", { ...woche, endTime: "15:00" })).toThrow(/Ende/);
  });

  it("legt in iCloud an, ändert und löscht, nur mit bekannten Adressen", async () => {
    const quelle = await saveCalendarSource(db, TEST_PROGRAMM, { kind: "ICLOUD", name: "iCloud", username: "lehrkraft@example.com", secret: "abcd-efgh-ijkl-mnop", calendarNames: "Musikschule" }, ACTOR);
    expect(await writableCalendars(db, TEST_PROGRAMM)).toEqual([{ sourceId: quelle.id, source: "iCloud", calendar: "Musikschule" }]);
    const cloud = fakeICloud();
    const jetzt = new Date("2033-01-05T10:00:00Z");
    const von = new Date("2033-01-02T23:00:00Z");
    const bis = new Date("2033-01-16T00:00:00Z");
    const laden = async (minuten: number) => (await loadCalendarEvents(db, TEST_PROGRAMM, von, bis, { fetchImpl: cloud.fetchImpl, now: new Date(jetzt.getTime() + minuten * 60_000) })).events;

    const erst = await laden(0);
    const lina = erst.find((termin) => termin.title === "Klavier Lina")!;
    expect(lina).toMatchObject({ sourceId: quelle.id, href: `${cloud.MS}klavier-1.ics`, recurring: true, occurrence: "2033-01-04T14:00:00.000Z" });

    await updateCalendarEvent(db, TEST_PROGRAMM, { sourceId: quelle.id, href: lina.href!, occurrence: lina.occurrence, scope: "single", ...woche, date: "2033-01-06", startTime: "10:00", endTime: "10:45" }, ACTOR, { fetchImpl: cloud.fetchImpl });
    expect(cloud.files.get(lina.href!)!.etag).toBe('"v2"');
    let termine = await laden(1); // Zwischenspeicher wurde verworfen
    expect(termine.filter((termin) => termin.uid === "klavier-1").map((termin) => termin.start.toISOString())).toEqual(["2033-01-06T09:00:00.000Z", "2033-01-12T16:00:00.000Z"]);

    await createCalendarEvent(db, TEST_PROGRAMM, { sourceId: quelle.id, calendar: "musikschule", ...woche, title: "Vorspiel", date: "2033-01-14", location: null }, ACTOR, { fetchImpl: cloud.fetchImpl });
    termine = await laden(2);
    const vorspiel = termine.find((termin) => termin.title === "Vorspiel")!;
    expect(berlinTime(vorspiel.start)).toBe("16:00");

    // Veralteter Stand: iCloud lehnt ab (ETag passt nicht mehr).
    cloud.files.set(vorspiel.href!, { ...cloud.files.get(vorspiel.href!)!, etag: '"anders"' });
    const stale = cloud.fetchImpl;
    const veraltet = (async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "PUT") return new Response("", { status: 412 });
      return stale(input, init);
    }) as typeof fetch;
    await expect(updateCalendarEvent(db, TEST_PROGRAMM, { sourceId: quelle.id, href: vorspiel.href!, occurrence: null, scope: "single", ...woche }, ACTOR, { fetchImpl: veraltet })).rejects.toThrow(/inzwischen/);

    await deleteCalendarEvent(db, TEST_PROGRAMM, { sourceId: quelle.id, href: vorspiel.href!, occurrence: null, scope: "single" }, ACTOR, { fetchImpl: cloud.fetchImpl });
    expect(cloud.files.has(vorspiel.href!)).toBe(false);
    await deleteCalendarEvent(db, TEST_PROGRAMM, { sourceId: quelle.id, href: lina.href!, occurrence: "2033-01-04T14:00:00.000Z", scope: "single" }, ACTOR, { fetchImpl: cloud.fetchImpl });
    termine = await laden(3); // das gestrichene Vorkommen war auf den 06.01. verlegt
    expect(termine.filter((termin) => termin.uid === "klavier-1").map((termin) => termin.start.toISOString())).toEqual(["2033-01-12T16:00:00.000Z"]);

    // Fremde Adressen werden nie mit den Zugangsdaten aufgerufen.
    const vorher = cloud.calls.length;
    await expect(deleteCalendarEvent(db, TEST_PROGRAMM, { sourceId: quelle.id, href: "https://boese.example.com/x.ics", occurrence: null, scope: "series" }, ACTOR, { fetchImpl: cloud.fetchImpl })).rejects.toThrow(/nicht gefunden/);
    expect(cloud.calls.length).toBe(vorher);
    await deleteCalendarSource(db, TEST_PROGRAMM, quelle.id, ACTOR);
  });
});
