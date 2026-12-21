// Musikschule Phase 5: Tests für Ausgaben, Fahrtenbuch, EÜR und WISO-Export. Alle Daten sind erfunden.
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PersonClassificationType } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/db";
import { createPerson } from "@/lib/inventory-service";
import { addLine, createManualDraft, issueInvoice, recordPayment, saveInvoiceSettings } from "@/musikschule/abrechnung-service";
import { createBillingParty, createLocation } from "@/musikschule/stammdaten-service";
import { centsToCsv, csvRow, splitByTaxRule, tripCostCents } from "@/musikschule/steuer";
import { addSuggestedTrips, buildTaxExport, deleteExpense, saveExpense, saveTrip, suggestTrips, yearReport } from "@/musikschule/steuer-service";
import { createContract, createTariff } from "@/musikschule/unterricht-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const TEST_PROGRAMM = "ms-test-steuer";
const ACTOR = "test-director";
const JAHR = 2033;
// Kleinstes gültiges PNG (1 × 1 Pixel), als Beispielbeleg.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

beforeAll(async () => {
  await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} });
  await saveInvoiceSettings(db, TEST_PROGRAMM, { issuerName: "Mobile Musikschule Test", street: "Teststraße 1", postalCode: "99084", city: "Erfurt", taxNumber: "151/000/00000", paymentTermDays: 14, directDebitLeadDays: 5, sepaFormat: "pain.008.001.08", reminderFeeCents: 0 }, ACTOR);
});

describe("Musikschule: Steuer-Hilfsfunktionen", () => {
  it("rechnet Kilometer, teilt Zahlungen auf und schreibt CSV", () => {
    expect(tripCostCents(15)).toBe(450);
    expect(tripCostCents(12.5)).toBe(375);
    const split = splitByTaxRule(10000, [{ totalCents: 9000, taxRule: "EXEMPT_4_21" }, { totalCents: 1000, taxRule: "SMALL_BUSINESS_19" }]);
    expect(split.get("EXEMPT_4_21")).toBe(9000);
    expect(split.get("SMALL_BUSINESS_19")).toBe(1000);
    const odd = splitByTaxRule(1001, [{ totalCents: 500, taxRule: "EXEMPT_4_21" }, { totalCents: 500, taxRule: "SMALL_BUSINESS_19" }]);
    expect((odd.get("EXEMPT_4_21") ?? 0) + (odd.get("SMALL_BUSINESS_19") ?? 0)).toBe(1001);
    expect(csvRow(["a;b", 'Zitat "x"', null, 3])).toBe('"a;b";"Zitat ""x""";;3');
    expect(centsToCsv(123456)).toBe("1234,56");
  });
});

describe("Musikschule: Ausgaben, Fahrten und EÜR", () => {
  it("erfasst Ausgaben mit Beleg und prüft die Eingaben", async () => {
    await expect(saveExpense(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-02-01T12:00:00`), amountCents: 0, category: "NOTEN_LITERATUR", description: "x" }, null, ACTOR)).rejects.toThrow(/Betrag/);
    await expect(saveExpense(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-02-01T12:00:00`), amountCents: 100, category: "GIBTS_NICHT", description: "x" }, null, ACTOR)).rejects.toThrow(/Kategorie/);
    await expect(saveExpense(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-02-01T12:00:00`), amountCents: 100, category: "BUERO", description: "x" }, { fileName: "a.exe", mimeType: "application/x-msdownload", data: Buffer.from("MZ") }, ACTOR)).rejects.toThrow(/Foto/);
    const noten = await saveExpense(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-02-01T12:00:00`), amountCents: 2490, category: "NOTEN_LITERATUR", description: "Klavierschule Band 2", vendor: "Musikhaus Beispiel" }, { fileName: "kassenbon.png", mimeType: "image/png", data: PNG }, ACTOR);
    expect(noten.receipt?.fileName).toBe("kassenbon.png");
    await saveExpense(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-03-15T12:00:00`), amountCents: 129900, category: "INSTRUMENT_AFA", description: "Digitalpiano" }, null, ACTOR);
    const weg = await saveExpense(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-03-16T12:00:00`), amountCents: 500, category: "BUERO", description: "Fehlbuchung" }, null, ACTOR);
    await deleteExpense(db, TEST_PROGRAMM, weg.id, ACTOR);
    expect(await db.auditLog.count({ where: { entityType: "MsReceipt", entityId: noten.id } })).toBe(1);
  });

  it("schlägt Fahrten aus dem Stundenplan vor und übernimmt sie nur einmal", async () => {
    const ort = await createLocation(db, TEST_PROGRAMM, { name: "Familie Fahrtest", kind: "HOME_VISIT", city: "Erfurt", distanceKm: 7.5 }, ACTOR);
    const schueler = await createPerson(db, { programId: TEST_PROGRAMM, firstName: "Kai", lastName: "Fahrtest", classifications: [PersonClassificationType.STUDENT], student: { grade: 3 } }, ACTOR);
    const tarif = await createTariff(db, TEST_PROGRAMM, { name: "Tarif Steuer", kind: "SINGLE", durationMinutes: 45, billingMode: "MONTHLY", priceCents: 9000, taxRule: "EXEMPT_4_21" }, ACTOR);
    await createContract(db, TEST_PROGRAMM, { studentPersonId: schueler.id, tariffId: tarif.id, locationId: ort.id, startDate: `${JAHR}-01-01` }, { weekday: 1, startTime: "15:00", locationId: ort.id }, ACTOR);

    const vorschlaege = await suggestTrips(db, TEST_PROGRAMM, `${JAHR}-03-07`, `${JAHR}-03-20`);
    expect(vorschlaege).toHaveLength(2);
    expect(vorschlaege[0]).toMatchObject({ date: `${JAHR}-03-07`, distanceKm: 15, purpose: "Unterricht: Kai Fahrtest" });
    expect(await addSuggestedTrips(db, TEST_PROGRAMM, `${JAHR}-03-07`, `${JAHR}-03-20`, ACTOR)).toBe(2);
    expect(await addSuggestedTrips(db, TEST_PROGRAMM, `${JAHR}-03-07`, `${JAHR}-03-20`, ACTOR)).toBe(0);

    await expect(saveTrip(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-04-02T12:00:00`), purpose: "Fortbildung", route: "Wohnung – Weimar – Wohnung", distanceKm: 0 }, ACTOR)).rejects.toThrow(/Kilometer/);
    await saveTrip(db, TEST_PROGRAMM, { date: new Date(`${JAHR}-04-02T12:00:00`), purpose: "Fortbildung", route: "Wohnung – Weimar – Wohnung", distanceKm: 46.2 }, ACTOR);
  });

  it("erstellt die EÜR nach Zahlungseingang und den Export für WISO", async () => {
    const empfaenger = await createBillingParty(db, TEST_PROGRAMM, { name: "Familie Steuertest", street: "Beispielweg 3", postalCode: "99084", city: "Erfurt" }, ACTOR);
    const entwurf = await createManualDraft(db, TEST_PROGRAMM, empfaenger.id, `${JAHR}-12-01`, `${JAHR}-12-31`, ACTOR);
    await addLine(db, entwurf.id, { description: "Klavierunterricht Dezember", quantity: 1, unit: "Monat", unitPriceCents: 9000, taxRule: "EXEMPT_4_21" }, ACTOR);
    await addLine(db, entwurf.id, { description: "Notenheft", quantity: 1, unit: "Stk.", unitPriceCents: 1000, taxRule: "SMALL_BUSINESS_19" }, ACTOR);
    const rechnung = await issueInvoice(db, entwurf.id, `${JAHR}-12-01`, ACTOR);
    await recordPayment(db, rechnung.id, { date: `${JAHR}-12-20`, amountCents: 6000, method: "TRANSFER" }, ACTOR);
    // Zahlung im Folgejahr zählt erst dort (Zuflussprinzip).
    await recordPayment(db, rechnung.id, { date: `${JAHR + 1}-01-05`, amountCents: 4000, method: "TRANSFER" }, ACTOR);

    const bericht = await yearReport(db, TEST_PROGRAMM, JAHR);
    expect(bericht.incomeCents).toBe(6000);
    expect(bericht.incomeByRule.get("EXEMPT_4_21")).toBe(5400);
    expect(bericht.smallBusinessTurnoverCents).toBe(600);
    expect(bericht.deductibleExpenseCents).toBe(2490);
    expect(bericht.depreciableCents).toBe(129900);
    expect(bericht.tripKm).toBe(76.2);
    expect(bericht.tripCents).toBe(450 + 450 + 1386);
    expect(bericht.resultCents).toBe(6000 - 2490 - 2286);
    expect(bericht.missingReceipts).toBe(1);
    expect((await yearReport(db, TEST_PROGRAMM, JAHR + 1)).incomeCents).toBe(4000);

    const zip = await JSZip.loadAsync(await buildTaxExport(db, TEST_PROGRAMM, JAHR));
    const namen = Object.keys(zip.files);
    expect(namen).toEqual(expect.arrayContaining([`einnahmen-${JAHR}.csv`, `ausgaben-${JAHR}.csv`, `fahrtenbuch-${JAHR}.csv`, `euer-uebersicht-${JAHR}.csv`, "LIESMICH.txt"]));
    expect(namen.filter((name) => name.startsWith("belege/") && !name.endsWith("/"))).toHaveLength(1);
    const ausgaben = await zip.file(`ausgaben-${JAHR}.csv`)!.async("string");
    expect(ausgaben.charCodeAt(0)).toBe(0xfeff);
    expect(ausgaben).toContain("Klavierschule Band 2");
    expect(ausgaben).toContain("24,90");
    expect(ausgaben).toContain("fehlt");
    const uebersicht = await zip.file(`euer-uebersicht-${JAHR}.csv`)!.async("string");
    expect(uebersicht).toContain("Betriebseinnahmen gesamt (Kleinunternehmer, ohne Umsatzsteuer);60,00");
    expect(uebersicht).toContain("12,24");
  });
});
