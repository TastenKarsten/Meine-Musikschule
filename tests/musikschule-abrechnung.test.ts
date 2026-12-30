// Musikschule: Tests für Rechnungen, Lastschrift und Adressbuch-Import. Alle Daten sind erfunden.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PersonClassificationType } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/db";
import { createPerson } from "@/lib/inventory-service";
import { buildDirectDebitXml, decodeCsv, detectColumns, isValidCreditorId, parseCsv, parseGermanDate, readImportRows, sepaText } from "@/musikschule/abrechnung";
import { addLine, cancelInvoice, createDirectDebitBatch, createReminder, deleteDraft, directDebitCandidates, importBillingParties, issueInvoice, openAmount, recordPayment, runBilling, saveInvoiceSettings, updateLine, verifyInvoice } from "@/musikschule/abrechnung-service";
import { assignBillingParty, createBillingParty } from "@/musikschule/stammdaten-service";
import { createContract, createTariff, recordException } from "@/musikschule/unterricht-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });

// Eigene Test-Musikschule, damit die Zählungen der Band-Office-Demodaten unberührt bleiben.
const TEST_PROGRAMM = "ms-test-abrechnung";
const ACTOR = "test-director";
// Offizielle Beispieldaten der Deutschen Bundesbank, keine echten Konten.
const BEISPIEL_IBAN = "DE02120300000000202051";
const BEISPIEL_GLAEUBIGER_ID = "DE98ZZZ09999999999";

beforeAll(async () => {
  await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} });
  await saveInvoiceSettings(db, TEST_PROGRAMM, {
    issuerName: "Mobile Musikschule Test", street: "Teststraße 1", postalCode: "99084", city: "Erfurt", taxNumber: "151/000/00000",
    iban: "DE89 3704 0044 0532 0130 00", creditorId: BEISPIEL_GLAEUBIGER_ID, paymentTermDays: 14, directDebitLeadDays: 5, sepaFormat: "pain.008.001.08", reminderFeeCents: 300,
  }, ACTOR);
});

async function schuelerMitVertrag(vorname: string, tarif: { billingMode: string; priceCents: number }, weekday: number, startTime: string, lastschrift = false) {
  const schueler = await createPerson(db, { programId: TEST_PROGRAMM, firstName: vorname, lastName: "Abrechnungstest", classifications: [PersonClassificationType.STUDENT], student: { grade: 5 } }, ACTOR);
  const empfaenger = await createBillingParty(db, TEST_PROGRAMM, lastschrift
    ? { name: `Familie ${vorname}`, street: "Beispielweg 2", postalCode: "99084", city: "Erfurt", directDebit: true, iban: BEISPIEL_IBAN, mandateReference: `MS-${vorname}`, mandateSignedAt: new Date("2026-11-01T12:00:00Z") }
    : { name: `Familie ${vorname}`, street: "Beispielweg 2", postalCode: "99084", city: "Erfurt" }, ACTOR);
  await assignBillingParty(db, schueler.id, empfaenger.id, ACTOR);
  const t = await createTariff(db, TEST_PROGRAMM, { name: `Tarif ${vorname}`, kind: "SINGLE", durationMinutes: 45, billingMode: tarif.billingMode, priceCents: tarif.priceCents, taxRule: "EXEMPT_4_21" }, ACTOR);
  const vertrag = await createContract(db, TEST_PROGRAMM, { studentPersonId: schueler.id, tariffId: t.id, startDate: "2032-01-01" }, { weekday, startTime }, ACTOR);
  return { schueler, empfaenger, vertrag };
}

describe("Musikschule: Abrechnung – Hilfen", () => {
  it("prüft Gläubiger-IDs und bereinigt SEPA-Texte", () => {
    expect(isValidCreditorId(BEISPIEL_GLAEUBIGER_ID)).toBe(true);
    expect(isValidCreditorId("DE99ZZZ09999999999")).toBe(false);
    expect(sepaText("Müller & Söhne <Klavier> €", 70)).toBe("Müller & Söhne Klavier");
  });

  it("baut eine SEPA-Datei in beiden Formaten", () => {
    const base = { messageId: "MS-TEST-1", createdAt: new Date("2032-01-02T10:00:00Z"), collectionDate: "2032-01-10", creditor: { name: "Mobile Musikschule", iban: "DE89370400440532013000", creditorId: BEISPIEL_GLAEUBIGER_ID }, transactions: [{ endToEndId: "2032-0001", amountCents: 8500, mandateId: "MS-1", mandateDate: "2031-12-01", debtorName: "Familie Muster", debtorIban: BEISPIEL_IBAN, remittance: "Rechnung 2032-0001" }] };
    const v08 = buildDirectDebitXml({ ...base, format: "pain.008.001.08" });
    expect(v08).toContain('xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08"');
    expect(v08).toContain("<CtrlSum>85.00</CtrlSum>");
    expect(v08).toContain("<SeqTp>RCUR</SeqTp>");
    expect(v08).toContain("<ReqdColltnDt>2032-01-10</ReqdColltnDt>");
    const v02 = buildDirectDebitXml({ ...base, format: "pain.008.001.02", creditor: { ...base.creditor, bic: "COBADEFFXXX" } });
    expect(v02).toContain("<BIC>COBADEFFXXX</BIC>");
  });

  it("liest ein Adressbuch im StarMoney-Stil (Windows-1252, Semikolon)", () => {
    const csv = "Name;Straße;PLZ;Ort;IBAN;Mandatsreferenz;Mandatsdatum\r\n\"Familie Müller\";Beispielweg 3;99084;Erfurt;DE02 1203 0000 0000 2020 51;MS-7;01.09.2026\r\nOhne Konto;;99084 Erfurt;;;;\r\nKaputt;;;;DE00 1234;;31.02.2026\r\n";
    const bytes = Uint8Array.from([...csv].map((char) => char === "ü" ? 0xfc : char === "ß" ? 0xdf : char.charCodeAt(0)));
    const rows = parseCsv(decodeCsv(bytes));
    const mapping = detectColumns(rows[0]);
    expect(mapping).toMatchObject({ name: 0, street: 1, postalCode: 2, city: 3, iban: 4, mandateReference: 5, mandateSignedAt: 6 });
    const parsed = readImportRows(rows, mapping);
    expect(parsed[0]).toMatchObject({ name: "Familie Müller", iban: BEISPIEL_IBAN, mandateSignedAt: "2026-09-01", problems: [] });
    expect(parsed[1]).toMatchObject({ postalCode: "99084", city: "Erfurt", problems: [] });
    expect(parsed[2].problems).toEqual(["IBAN ungültig", "Mandatsdatum unlesbar"]);
    expect(parseGermanDate("1.2.27")).toBe("2027-02-01");
    expect(parseGermanDate("2. März 2027")).toBe("2027-03-02");
    expect(parseGermanDate("2. Mai 2027")).toBe("2027-05-02");
    expect(parseGermanDate("2027/3/2")).toBe("2027-03-02");
    expect(parseGermanDate("31. Februar 2027")).toBeNull();
    expect(parseCsv("sep=,\nName,IBAN\nA,B\n")).toEqual([["Name", "IBAN"], ["A", "B"]]);
    expect(parseCsv(decodeCsv(Uint8Array.from([0x4e, 0x61, 0x6d, 0x65, 0x0d, 0x4d, 0x9f, 0x6c, 0x6c, 0x65, 0x72, 0x0d])))).toEqual([["Name"], ["Müller"]]);
  });
});

describe("Musikschule: Abrechnung – Rechnungen", () => {
  it("erstellt Entwürfe aus Verträgen, nur einmal je Monat", async () => {
    const monatlich = await schuelerMitVertrag("Anna", { billingMode: "MONTHLY", priceCents: 8500 }, 1, "14:00");
    const proStunde = await schuelerMitVertrag("Ben", { billingMode: "PER_LESSON", priceCents: 2800 }, 2, "14:00");
    await recordException(db, { contractId: proStunde.vertrag.id, date: "2032-01-13", kind: "CANCELLED_STUDENT" }, ACTOR);

    const lauf = await runBilling(db, TEST_PROGRAMM, "2032-01", ACTOR);
    expect(lauf.created).toBeGreaterThanOrEqual(2);
    const anna = await db.msInvoice.findFirstOrThrow({ where: { billingPartyId: monatlich.empfaenger.id }, include: { lines: true } });
    expect(anna).toMatchObject({ status: "DRAFT", number: null, totalCents: 8500 });
    const ben = await db.msInvoice.findFirstOrThrow({ where: { billingPartyId: proStunde.empfaenger.id }, include: { lines: true } });
    // Dienstage im Januar 2032: 6., 13., 20., 27. – der 13. ist abgesagt.
    expect(ben.lines[0]).toMatchObject({ quantity: 3, unit: "Std.", totalCents: 8400 });
    expect(ben.lines[0].description).toContain("06.01., 20.01., 27.01.");

    const nochmal = await runBilling(db, TEST_PROGRAMM, "2032-01", ACTOR);
    expect(nochmal.created).toBe(0);
    expect(nochmal.alreadyBilled).toBeGreaterThanOrEqual(2);
  });

  it("schreibt fest, vergibt fortlaufende Nummern und sperrt Änderungen", async () => {
    const { empfaenger } = await schuelerMitVertrag("Carla", { billingMode: "MONTHLY", priceCents: 9000 }, 3, "14:00");
    await runBilling(db, TEST_PROGRAMM, "2032-02", ACTOR);
    const entwurf = await db.msInvoice.findFirstOrThrow({ where: { billingPartyId: empfaenger.id, serviceFrom: { gte: new Date("2032-02-01T00:00:00Z") } }, include: { lines: true } });
    await addLine(db, entwurf.id, { description: "Notenheft", quantity: 1, unit: "Stk.", unitPriceCents: 1250, taxRule: "SMALL_BUSINESS_19" }, ACTOR);
    await updateLine(db, entwurf.lines[0].id, { description: entwurf.lines[0].description, quantity: 1, unit: "Monat", unitPriceCents: 8000, taxRule: "EXEMPT_4_21" }, ACTOR);

    const erste = await issueInvoice(db, entwurf.id, "2032-02-01", ACTOR);
    expect(erste.number).toMatch(/^2032-\d{4}$/);
    expect(erste.totalCents).toBe(9250);
    expect(erste.dueDate?.toISOString().slice(0, 10)).toBe("2032-02-15");
    await expect(addLine(db, erste.id, { description: "Nachtrag", quantity: 1, unit: "Stk.", unitPriceCents: 100, taxRule: "EXEMPT_4_21" }, ACTOR)).rejects.toThrow(/nicht mehr geändert/);
    await expect(deleteDraft(db, erste.id, ACTOR)).rejects.toThrow(/nicht mehr geändert/);

    const gespeichert = await db.msInvoice.findUniqueOrThrow({ where: { id: erste.id }, include: { lines: true } });
    expect(verifyInvoice(gespeichert, gespeichert.lines)).toBe(true);
    await db.msInvoiceLine.update({ where: { id: gespeichert.lines[0].id }, data: { unitPriceCents: 1 } });
    const manipuliert = await db.msInvoice.findUniqueOrThrow({ where: { id: erste.id }, include: { lines: true } });
    expect(verifyInvoice(manipuliert, manipuliert.lines)).toBe(false);
    await db.msInvoiceLine.update({ where: { id: gespeichert.lines[0].id }, data: { unitPriceCents: gespeichert.lines[0].unitPriceCents } });

    const storno = await cancelInvoice(db, erste.id, "2032-02-03", "Falscher Preis", ACTOR);
    const nummer = (value: string | null) => Number(value?.split("-")[1]);
    expect(nummer(storno.number)).toBe(nummer(erste.number) + 1);
    expect(storno.totalCents).toBe(-9250);
    expect((await db.msInvoice.findUniqueOrThrow({ where: { id: erste.id } })).status).toBe("CANCELLED");
    // Nach dem Storno kann derselbe Monat neu abgerechnet werden.
    expect((await runBilling(db, TEST_PROGRAMM, "2032-02", ACTOR)).created).toBeGreaterThanOrEqual(1);
  });

  it("verbucht Zahlungen und erzeugt Mahnstufen mit Gebühr", async () => {
    const { empfaenger } = await schuelerMitVertrag("Dora", { billingMode: "MONTHLY", priceCents: 8000 }, 4, "14:00");
    await runBilling(db, TEST_PROGRAMM, "2032-03", ACTOR);
    const entwurf = await db.msInvoice.findFirstOrThrow({ where: { billingPartyId: empfaenger.id } });
    const rechnung = await issueInvoice(db, entwurf.id, "2032-03-01", ACTOR);
    await expect(createReminder(db, rechnung.id, "2032-03-10", ACTOR)).rejects.toThrow(/noch nicht fällig/);
    await createReminder(db, rechnung.id, "2032-03-20", ACTOR);
    await createReminder(db, rechnung.id, "2032-04-05", ACTOR);
    await recordPayment(db, rechnung.id, { date: "2032-04-06", amountCents: 5000, method: "TRANSFER" }, ACTOR);
    const stand = await db.msInvoice.findUniqueOrThrow({ where: { id: rechnung.id }, include: { payments: true, reminders: true } });
    expect(stand.reminders.map((reminder) => reminder.feeCents)).toEqual([0, 300]);
    expect(openAmount(stand)).toBe(8000 + 300 - 5000);
  });

  it("erstellt eine Sammellastschrift für StarMoney", async () => {
    const { empfaenger } = await schuelerMitVertrag("Emil", { billingMode: "MONTHLY", priceCents: 8500 }, 5, "14:00", true);
    await runBilling(db, TEST_PROGRAMM, "2032-04", ACTOR);
    const entwurf = await db.msInvoice.findFirstOrThrow({ where: { billingPartyId: empfaenger.id } });
    expect(entwurf.paymentMethod).toBe("DIRECT_DEBIT");
    const rechnung = await issueInvoice(db, entwurf.id, "2032-04-01", ACTOR);
    expect(rechnung.mandateReference).toBe("MS-Emil");
    const kandidaten = await directDebitCandidates(db, TEST_PROGRAMM);
    expect(kandidaten.map((invoice) => invoice.id)).toContain(rechnung.id);
    const datei = await createDirectDebitBatch(db, TEST_PROGRAMM, [rechnung.id], "2032-04-10", ACTOR);
    expect(datei.xml).toContain(`<EndToEndId>${rechnung.number}</EndToEndId>`);
    expect(datei.xml).toContain("<MndtId>MS-Emil</MndtId>");
    expect(datei.totalCents).toBe(8500);
    const danach = await db.msInvoice.findUniqueOrThrow({ where: { id: rechnung.id }, include: { payments: true } });
    expect(openAmount(danach)).toBe(0);
    await expect(createDirectDebitBatch(db, TEST_PROGRAMM, [rechnung.id], "2032-04-10", ACTOR)).rejects.toThrow(/nicht eingezogen/);
  });

  it("übernimmt Rechnungsempfänger aus dem Adressbuch ohne Doppelte", async () => {
    const rows = readImportRows(parseCsv("Name;IBAN;Mandatsreferenz;Mandatsdatum\nImport Familie Eins;DE89 3704 0044 0532 0130 00;MS-I1;15.08.2026\nImport Familie Zwei;;;\nKaputt;DE00;;\n"), { name: 0, iban: 1, mandateReference: 2, mandateSignedAt: 3 });
    const erste = await importBillingParties(db, TEST_PROGRAMM, rows, ACTOR);
    expect(erste).toEqual({ created: 2, skippedExisting: 0, skippedInvalid: 1 });
    const eins = await db.msBillingParty.findFirstOrThrow({ where: { programId: TEST_PROGRAMM, name: "Import Familie Eins" } });
    expect(eins).toMatchObject({ directDebit: true, mandateReference: "MS-I1" });
    expect((await importBillingParties(db, TEST_PROGRAMM, rows, ACTOR)).skippedExisting).toBe(2);
  });
});
