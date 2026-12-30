// Musikschule: Import des StarMoney-Adressbuchs im Originalaufbau (44 Spalten, Windows-1252, Konto und Mandat in getrennten Zeilen).
// Die Beispieldatei enthält nur erfundene Namen, Anschriften und Test-IBANs.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { decodeCsv, detectColumns, isStarMoneyAddressBook, mergeImportRows, parseCsv, readImportRows } from "@/musikschule/abrechnung";
import { importBillingParties } from "@/musikschule/abrechnung-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const PROGRAMM = "ms-test-starmoney-adressbuch";

beforeAll(async () => {
  await db.program.upsert({ where: { id: PROGRAMM }, create: { id: PROGRAMM, name: "Test-Musikschule StarMoney" }, update: {} });
});

const table = parseCsv(decodeCsv(new Uint8Array(readFileSync("tests/fixtures/starmoney-adressbuch-beispiel.csv"))));

describe("Musikschule: StarMoney-Adressbuch", () => {
  it("erkennt die Spalten richtig", () => {
    expect(table[0]).toHaveLength(44);
    expect(isStarMoneyAddressBook(table[0])).toBe(true);
    const mapping = detectColumns(table[0]);
    const name = (field: keyof typeof mapping) => table[0][mapping[field]!];
    expect([name("name"), name("iban"), name("mandateReference"), name("mandateSignedAt"), name("mandateValid"), name("street")]).toEqual(["Empfänger", "SEPA-Konto-IBAN", "Mandat-Referenz", "Mandat-Ausstellungsdatum", "Mandat-Gültig", "Strasse"]);
  });

  it("führt Konto- und Mandatszeilen zusammen und rät bei Unklarem nicht", () => {
    const rows = mergeImportRows(readImportRows(table, detectColumns(table[0])));
    const byName = new Map(rows.map((row) => [row.name, row]));
    expect(byName.get("Anna Beispiel")).toMatchObject({ lines: [2, 3], iban: "DE41370400440000000001", mandateReference: "MS-001", mandateSignedAt: "2025-09-01", street: "Waldweg 1", problems: [] });
    expect(byName.get("Jörg und Änne Übung")).toMatchObject({ lines: [6, 7], mandateReference: "MS-003", problems: [] });
    expect(byName.get("Familie Probe")?.problems).toEqual([]);
    expect(byName.get("Lea Doppel")?.problems[0]).toMatch(/2 IBANs/);
    expect(byName.get("Kontoonly")).toMatchObject({ iban: "DE13370400440000000020", mandateReference: null, problems: [] });
    expect(byName.get("Max Alt")).toMatchObject({ mandateReference: null, notes: [expect.stringMatching(/nicht gültig/)] });
    expect(rows.find((row) => !row.name)?.problems).toEqual(["Name fehlt"]);
    expect(rows).toHaveLength(8);
  });

  it("legt jeden Zahler einmal an, mit Lastschrift wo Konto und Mandat zusammenpassen", async () => {
    const rows = mergeImportRows(readImportRows(table, detectColumns(table[0])));
    expect(await importBillingParties(db, PROGRAMM, rows, "test-director")).toEqual({ created: 6, skippedExisting: 0, skippedInvalid: 2 });
    const anna = await db.msBillingParty.findFirstOrThrow({ where: { programId: PROGRAMM, name: "Anna Beispiel" } });
    expect(anna).toMatchObject({ directDebit: true, mandateReference: "MS-001", iban: "DE41370400440000000001", postalCode: "99084" });
    expect((await db.msBillingParty.findFirstOrThrow({ where: { programId: PROGRAMM, name: "Max Alt" } })).directDebit).toBe(false);
    // Ein zweiter Import legt nichts doppelt an.
    expect(await importBillingParties(db, PROGRAMM, rows, "test-director")).toEqual({ created: 0, skippedExisting: 6, skippedInvalid: 2 });
  });
});
