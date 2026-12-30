// Musikschule: Tests für den Fahrten-Import aus CSV und die Fahrtenbuch-Datei. Alle Orte und Fahrten sind erfunden.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { detectTripColumns, parseKm, parseTripCsv } from "@/musikschule/fahrtenbuch-import";
import { importTrips, tripsByMonth, tripsCsv, yearReport } from "@/musikschule/steuer-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const PROGRAMM = "ms-test-fahrtenimport";
const ACTOR = "test-director";
const JAHR = 2036;

beforeAll(async () => {
  await db.program.upsert({ where: { id: PROGRAMM }, create: { id: PROGRAMM, name: "Test-Musikschule Fahrten" }, update: {} });
});

const enc = (text: string) => new TextEncoder().encode(text);

describe("Musikschule: Fahrten-Import lesen", () => {
  it("liest Zahlen und erkennt Spalten", () => {
    expect(parseKm("12,5")).toBe(12.5);
    expect(parseKm("1.234,5")).toBe(1234.5);
    expect(parseKm("12.5 km")).toBe(12.5);
    expect(parseKm("12.345")).toBe(12345);
    expect(parseKm("")).toBeNull();
    expect(detectTripColumns(["Datum", "Kilometerstand Beginn", "Kilometerstand Ende", "Von", "Nach", "Zweck", "Fahrtart"])).toEqual({ date: 0, kmStart: 1, kmEnd: 2, from: 3, to: 4, purpose: 5, kind: 6 });
  });

  it("übernimmt geschäftliche Fahrten und lässt Privatfahrten aus", () => {
    const csv = [
      "Datum;Kilometerstand Beginn;Kilometerstand Ende;Von;Nach;Zweck;Geschäftspartner;Fahrtart",
      `02.03.${JAHR} 14:10;10.000;10.018,4;Wohnung;Erfurt-Nord;Unterricht;Familie Beispiel;geschäftlich`,
      `03.03.${JAHR};10.018,4;10.040;Wohnung;Supermarkt;Einkauf;;privat`,
      `04.03.${JAHR};10.040;10.060;Wohnung;Büro;;;Wohnung - Arbeitsstätte`,
      `31.02.${JAHR};10.060;10.070;A;B;x;;geschäftlich`,
      `05.03.${JAHR};10.070;10.060;A;B;x;;geschäftlich`,
    ].join("\r\n");
    const result = parseTripCsv(enc(csv));
    expect(result.rows).toEqual([{ line: 2, date: `${JAHR}-03-02`, distanceKm: 18.4, purpose: "Unterricht, Familie Beispiel", route: "Wohnung – Erfurt-Nord", notes: null }]);
    expect(result.skipped.map((entry) => entry.reason)).toEqual(["Privatfahrt oder Arbeitsweg", "Privatfahrt oder Arbeitsweg", "Datum fehlt oder ist ungültig", "Kilometer fehlen oder sind unplausibel"]);
  });

  it("liest Komma-Dateien aus Excel und Windows-Kodierung", () => {
    const csv = `Date,Distance (km),Route,Purpose\n${JAHR}-04-01,"7,5",Wohnung – Weimar,Fortbildung\n`;
    expect(parseTripCsv(enc(csv)).rows[0]).toMatchObject({ date: `${JAHR}-04-01`, distanceKm: 7.5, route: "Wohnung – Weimar", purpose: "Fortbildung" });
    const latin1 = Uint8Array.from(Buffer.from(`Datum;km;Strecke;Zweck\n01.05.${JAHR};3;Wohnung - Gemüsegarten;Schülerbesuch\n`, "latin1"));
    expect(parseTripCsv(latin1).rows[0]).toMatchObject({ route: "Wohnung - Gemüsegarten", purpose: "Schülerbesuch" });
    expect(() => parseTripCsv(enc("Name;Ort\nA;B\n"))).toThrow(/Datum/);
    expect(() => parseTripCsv(enc("Datum;Ort\n01.01.2036;B\n"))).toThrow(/Kilometer/);
  });
});

describe("Musikschule: typische Exporte aus Excel und Numbers", () => {
  const macRoman = (text: string) => Uint8Array.from([...text].map((char) => ({ "ä": 0x8a, "ö": 0x9a, "ü": 0x9f, "ß": 0xa7 } as Record<string, number>)[char] ?? char.charCodeAt(0)));

  it("liest Excel für Mac (Mac Roman, nur CR als Zeilenende)", () => {
    expect(parseTripCsv(macRoman(`Datum;Strecke;Zweck;Kilometer\r02.03.${JAHR};Wohnung - Gotha;Schülerbesuch;18,4\r`)).rows[0]).toMatchObject({ purpose: "Schülerbesuch", distanceKm: 18.4 });
  });

  it("überspringt „sep=;“, Titel- und Leerzeilen über der Tabelle", () => {
    expect(parseTripCsv(enc(`sep=;\nDatum;Strecke;Zweck;km\n02.03.${JAHR};A - B;Unterricht;5\n`)).rows).toHaveLength(1);
    expect(parseTripCsv(enc(`Fahrtenbuch ${JAHR};;;\n;;;\nDatum;Strecke;Zweck;km\n02.03.${JAHR};A - B;Unterricht;5\n`)).rows).toHaveLength(1);
  });

  it("versteht ausgeschriebene Daten und weitere Kilometer-Spalten", () => {
    expect(parseTripCsv(enc(`Datum;Strecke;Zweck;Strecke in km\n2. März ${JAHR};A - B;Unterricht;5\n`)).rows[0]).toMatchObject({ date: `${JAHR}-03-02`, distanceKm: 5 });
    expect(parseTripCsv(enc(`Datum;Abfahrt;Ziel;Anlass;Gefahrene Strecke\n2. Mai ${JAHR} 14:10;A;B;Unterricht;5\n`)).rows[0]).toMatchObject({ date: `${JAHR}-05-02`, route: "A – B", purpose: "Unterricht" });
  });
});

describe("Musikschule: Fahrten übernehmen und für WISO ausgeben", () => {
  it("legt Fahrten nur einmal an und rechnet Monate und Datei", async () => {
    const rows = parseTripCsv(enc(`Datum;km;Strecke;Zweck\n02.03.${JAHR};18,4;Wohnung – Erfurt-Nord;Unterricht\n02.03.${JAHR};18,4;Wohnung – Erfurt-Nord;Unterricht\n10.04.${JAHR};10;Wohnung – Weimar;Fortbildung\n`)).rows;
    expect(await importTrips(db, PROGRAMM, rows, ACTOR)).toEqual({ added: 2, duplicates: 1 });
    expect(await importTrips(db, PROGRAMM, rows, ACTOR)).toEqual({ added: 0, duplicates: 3 });
    const report = await yearReport(db, PROGRAMM, JAHR);
    expect(report.tripKm).toBe(28.4);
    expect(report.trips.every((trip) => trip.source === "IMPORT")).toBe(true);
    const months = tripsByMonth(report.trips);
    expect(months[2]).toEqual({ month: 3, count: 1, km: 18.4, cents: 552 });
    expect(months[3]).toEqual({ month: 4, count: 1, km: 10, cents: 300 });
    const csv = tripsCsv(report.trips);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("02.03.2036;Unterricht;Wohnung – Erfurt-Nord;18,4;5,52;importiert;");
    expect(csv).toContain("Summe;;;28,4;8,52;;");
  });
});
