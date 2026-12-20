// Musikschule: Tests für die Stammdaten. Alle Daten sind erfunden.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PersonClassificationType } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/db";
import { createPerson, deletePerson } from "@/lib/inventory-service";
import { assignBillingParty, createBillingParty, createBillingPartyFromPerson, createLocation, createSubject, savePersonDetails, setSubjectActive, updateBillingParty } from "@/musikschule/stammdaten-service";
import { isValidIban, maskIban } from "@/musikschule/validierung";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });

// Eigene Test-Musikschule, damit die Zählungen der Band-Office-Demodaten unberührt bleiben.
const TEST_PROGRAMM = "ms-test-stammdaten";
beforeAll(async () => { await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} }); });

// Offizielle Beispiel-IBAN aus der Dokumentation der Deutschen Bundesbank, keine echte Bankverbindung.
const BEISPIEL_IBAN = "DE02 1203 0000 0000 2020 51";

async function testSchueler(vorname: string) {
  return createPerson(db, { programId: TEST_PROGRAMM, firstName: vorname, lastName: "Testfall", classifications: [PersonClassificationType.STUDENT], student: { grade: 3 } }, "test-director");
}

describe("Musikschule: Prüfregeln", () => {
  it("erkennt gültige und ungültige IBANs", () => {
    expect(isValidIban(BEISPIEL_IBAN)).toBe(true);
    expect(isValidIban("DE02 1203 0000 0000 2020 52")).toBe(false);
    expect(isValidIban("DE12")).toBe(false);
    expect(maskIban(BEISPIEL_IBAN)).toBe("DE02 •••• •••• •••• ••20 51");
  });
});

describe("Musikschule: Stammdaten", () => {
  it("speichert Personendetails und merkt sich den Zeitpunkt der Einwilligung", async () => {
    const schueler = await testSchueler("Mira");
    const erste = await savePersonDetails(db, schueler.id, { birthDate: new Date("2015-04-01T12:00:00Z"), street: "Beispielweg 1", postalCode: "12345", city: "Musterstadt", privacyConsent: true }, "test-director");
    expect(erste.privacyConsentAt).toBeInstanceOf(Date);
    const zweite = await savePersonDetails(db, schueler.id, { birthDate: new Date("2015-04-01T12:00:00Z"), postalCode: "12345", privacyConsent: true, photoConsent: true }, "test-director");
    expect(zweite.privacyConsentAt?.getTime()).toBe(erste.privacyConsentAt?.getTime());
    expect(zweite.photoConsent).toBe(true);
    await expect(savePersonDetails(db, schueler.id, { postalCode: "1234" }, "test-director")).rejects.toThrow(/fünf Ziffern/);
    const protokoll = await db.auditLog.count({ where: { entityType: "MsPersonDetails", entityId: schueler.id } });
    expect(protokoll).toBe(2);
  });

  it("legt Rechnungsempfänger an, prüft Lastschriftangaben und protokolliert keine Bankdaten", async () => {
    await expect(createBillingParty(db, TEST_PROGRAMM, { name: "Familie Testfall", directDebit: true, iban: BEISPIEL_IBAN }, "test-director")).rejects.toThrow(/Mandatsreferenz/);
    await expect(createBillingParty(db, TEST_PROGRAMM, { name: "Familie Testfall", iban: "DE00 0000" }, "test-director")).rejects.toThrow(/IBAN ist ungültig/);
    const partei = await createBillingParty(db, TEST_PROGRAMM, { name: "Familie Testfall", postalCode: "12345", directDebit: true, iban: BEISPIEL_IBAN, mandateReference: "MS-0001", mandateSignedAt: new Date("2026-12-01T12:00:00Z") }, "test-director");
    expect(partei.iban).toBe("DE02120300000000202051");
    const eintrag = await db.auditLog.findFirstOrThrow({ where: { entityType: "MsBillingParty", entityId: partei.id } });
    expect(eintrag.changeDiffJson).not.toContain("DE02");
    const geaendert = await updateBillingParty(db, partei.id, { name: "Familie Testfall-Neu", isBusiness: false }, "test-director");
    expect(geaendert.directDebit).toBe(false);
    expect(geaendert.iban).toBeNull();
  });

  it("ordnet Schülern einen Rechnungsempfänger zu und schützt verwendete Empfänger", async () => {
    const schueler = await testSchueler("Jonas");
    const partei = await createBillingParty(db, TEST_PROGRAMM, { name: "Eltern Jonas" }, "test-director");
    await assignBillingParty(db, schueler.id, partei.id, "test-director");
    expect((await db.msStudentBilling.findUniqueOrThrow({ where: { studentPersonId: schueler.id } })).billingPartyId).toBe(partei.id);
    await expect(db.msBillingParty.delete({ where: { id: partei.id } })).rejects.toThrow();
    await assignBillingParty(db, schueler.id, null, "test-director");
    expect(await db.msStudentBilling.count({ where: { studentPersonId: schueler.id } })).toBe(0);
  });

  it("übernimmt Name und Anschrift einer Person als Rechnungsempfänger", async () => {
    const erwachsen = await testSchueler("Erika");
    await savePersonDetails(db, erwachsen.id, { isAdult: true, street: "Beispielweg 2", postalCode: "12345", city: "Musterstadt" }, "test-director");
    const partei = await createBillingPartyFromPerson(db, erwachsen.id, "test-director");
    expect(partei).toMatchObject({ name: "Erika Testfall", personId: erwachsen.id, street: "Beispielweg 2", city: "Musterstadt" });
  });

  it("löscht beim Entfernen einer unbenutzten Person auch ihre Musikschul-Angaben", async () => {
    const schueler = await testSchueler("Lena");
    await savePersonDetails(db, schueler.id, { city: "Musterstadt" }, "test-director");
    await deletePerson(db, schueler.id, "test-director");
    expect(await db.msPersonDetails.count({ where: { personId: schueler.id } })).toBe(0);
  });

  it("verwaltet Unterrichtsorte und Fächer", async () => {
    await expect(createLocation(db, TEST_PROGRAMM, { name: "Irgendwo", kind: "MOND" }, "test-director")).rejects.toThrow(/Art des Unterrichtsorts/);
    const ort = await createLocation(db, TEST_PROGRAMM, { name: "Hausbesuch Testfall", kind: "HOME_VISIT", postalCode: "12345", distanceKm: 7.26 }, "test-director");
    expect(ort.distanceKm).toBe(7.3);
    const fach = await createSubject(db, TEST_PROGRAMM, "Klavier", "test-director");
    await expect(createSubject(db, TEST_PROGRAMM, " Klavier ", "test-director")).rejects.toThrow(/gibt es schon/);
    expect((await setSubjectActive(db, fach.id, false, "test-director")).active).toBe(false);
  });
});
