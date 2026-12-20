// Musikschule: Stammdaten (Personendetails, Rechnungsempfänger, Unterrichtsorte, Fächer).
// Jede Änderung prüft die Zugehörigkeit zur Musikschule und schreibt in derselben
// Transaktion einen Eintrag ins Änderungsprotokoll, wie im übrigen Band-Office-Code.
import { randomUUID } from "node:crypto";
import type { createPrismaClient } from "@/lib/db";
import { isLocationKind, isValidEmail, isValidGermanPostalCode, isValidIban, normalizeIban, type LocationKind } from "@/musikschule/validierung";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function fieldList(data: object) {
  return JSON.stringify({ fields: Object.keys(data) });
}

function checkAddress(postalCode: string | null, email: string | null) {
  if (postalCode && !isValidGermanPostalCode(postalCode)) throw new Error("Die Postleitzahl muss fünf Ziffern haben.");
  if (email && !isValidEmail(email)) throw new Error("Gültige E-Mail-Adresse eingeben.");
}

// ---------------------------------------------------------------- Personendetails

export type PersonDetailsInput = {
  salutation?: string | null;
  birthDate?: Date | null;
  isAdult?: boolean;
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  emergencyContact?: string | null;
  privacyConsent?: boolean;
  photoConsent?: boolean;
};

export async function savePersonDetails(db: DatabaseClient, personId: string, input: PersonDetailsInput, actor: string) {
  const postalCode = clean(input.postalCode);
  checkAddress(postalCode, null);
  if (input.birthDate && input.birthDate > new Date()) throw new Error("Das Geburtsdatum darf nicht in der Zukunft liegen.");
  return db.$transaction(async (tx) => {
    const person = await tx.person.findUniqueOrThrow({ where: { id: personId }, include: { msDetails: true } });
    const existingConsent = person.msDetails?.privacyConsentAt ?? null;
    const data = {
      salutation: clean(input.salutation),
      birthDate: input.birthDate ?? null,
      isAdult: Boolean(input.isAdult),
      street: clean(input.street),
      postalCode,
      city: clean(input.city),
      emergencyContact: clean(input.emergencyContact),
      privacyConsentAt: input.privacyConsent ? (existingConsent ?? new Date()) : null,
      photoConsent: Boolean(input.photoConsent),
    };
    const details = await tx.msPersonDetails.upsert({
      where: { personId },
      create: { personId, programId: person.programId, ...data },
      update: data,
    });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: person.programId, actor, action: "UPSERT", entityType: "MsPersonDetails", entityId: personId, changeSummary: "Personendetails gespeichert", changeDiffJson: fieldList(data) } });
    return details;
  });
}

// ---------------------------------------------------------------- Rechnungsempfänger

export type BillingPartyInput = {
  name: string;
  personId?: string | null;
  addressAddition?: string | null;
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  email?: string | null;
  phone?: string | null;
  isBusiness?: boolean;
  vatId?: string | null;
  leitwegId?: string | null;
  directDebit?: boolean;
  iban?: string | null;
  accountHolder?: string | null;
  mandateReference?: string | null;
  mandateSignedAt?: Date | null;
  notes?: string | null;
  active?: boolean;
};

function billingData(input: BillingPartyInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Der Name des Rechnungsempfängers fehlt.");
  const postalCode = clean(input.postalCode);
  const email = clean(input.email);
  checkAddress(postalCode, email);
  const iban = clean(input.iban) ? normalizeIban(input.iban!) : null;
  if (iban && !isValidIban(iban)) throw new Error("Die IBAN ist ungültig. Bitte prüfen.");
  const directDebit = Boolean(input.directDebit);
  const mandateReference = clean(input.mandateReference);
  if (directDebit && (!iban || !mandateReference || !input.mandateSignedAt)) {
    throw new Error("Für die Lastschrift sind IBAN, Mandatsreferenz und Datum des Mandats nötig.");
  }
  const isBusiness = Boolean(input.isBusiness);
  return {
    name,
    addressAddition: clean(input.addressAddition),
    street: clean(input.street),
    postalCode,
    city: clean(input.city),
    email,
    phone: clean(input.phone),
    isBusiness,
    vatId: isBusiness ? clean(input.vatId) : null,
    leitwegId: isBusiness ? clean(input.leitwegId) : null,
    directDebit,
    iban,
    accountHolder: clean(input.accountHolder),
    mandateReference,
    mandateSignedAt: input.mandateSignedAt ?? null,
    notes: clean(input.notes),
    active: input.active ?? true,
  };
}

/** Felder, deren Werte nicht ins Protokoll gehören (Bankdaten). */
const SENSITIVE = ["iban", "accountHolder", "mandateReference"];

export async function createBillingParty(db: DatabaseClient, programId: string, input: BillingPartyInput, actor: string) {
  const data = billingData(input);
  return db.$transaction(async (tx) => {
    if (input.personId) {
      const person = await tx.person.findUnique({ where: { id: input.personId } });
      if (!person || person.programId !== programId) throw new Error("Person aus dieser Musikschule wählen.");
    }
    const party = await tx.msBillingParty.create({ data: { id: randomUUID(), programId, personId: input.personId ?? null, ...data } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action: "CREATE", entityType: "MsBillingParty", entityId: party.id, changeSummary: "Rechnungsempfänger angelegt", changeDiffJson: JSON.stringify({ fields: Object.keys(data), redacted: SENSITIVE }) } });
    return party;
  });
}

export async function updateBillingParty(db: DatabaseClient, id: string, input: BillingPartyInput, actor: string) {
  const data = billingData(input);
  return db.$transaction(async (tx) => {
    const existing = await tx.msBillingParty.findUniqueOrThrow({ where: { id } });
    const party = await tx.msBillingParty.update({ where: { id }, data });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: existing.programId, actor, action: "UPDATE", entityType: "MsBillingParty", entityId: id, changeSummary: "Rechnungsempfänger aktualisiert", changeDiffJson: JSON.stringify({ fields: Object.keys(data), redacted: SENSITIVE }) } });
    return party;
  });
}

/** Legt fest, wer die Rechnungen eines Schülers bekommt. `billingPartyId = null` hebt die Zuordnung auf. */
export async function assignBillingParty(db: DatabaseClient, studentPersonId: string, billingPartyId: string | null, actor: string) {
  return db.$transaction(async (tx) => {
    const student = await tx.person.findUniqueOrThrow({ where: { id: studentPersonId }, include: { studentProfile: true } });
    if (!student.studentProfile) throw new Error("Rechnungsempfänger können nur Schülern zugeordnet werden.");
    if (billingPartyId === null) {
      await tx.msStudentBilling.deleteMany({ where: { studentPersonId } });
    } else {
      const party = await tx.msBillingParty.findUnique({ where: { id: billingPartyId } });
      if (!party || party.programId !== student.programId) throw new Error("Rechnungsempfänger aus dieser Musikschule wählen.");
      if (!party.active) throw new Error("Dieser Rechnungsempfänger ist nicht mehr aktiv.");
      await tx.msStudentBilling.upsert({ where: { studentPersonId }, create: { studentPersonId, billingPartyId }, update: { billingPartyId } });
    }
    await tx.auditLog.create({ data: { id: randomUUID(), programId: student.programId, actor, action: billingPartyId ? "LINK" : "UNLINK", entityType: "MsStudentBilling", entityId: studentPersonId, changeSummary: billingPartyId ? "Rechnungsempfänger zugeordnet" : "Zuordnung zum Rechnungsempfänger aufgehoben" } });
  });
}

/**
 * Legt einen Rechnungsempfänger aus einer vorhandenen Person an (z. B. Elternteil oder erwachsener Schüler)
 * und übernimmt Name, Anschrift und Kontaktdaten.
 */
export async function createBillingPartyFromPerson(db: DatabaseClient, personId: string, actor: string) {
  const person = await db.person.findUniqueOrThrow({ where: { id: personId }, include: { msDetails: true } });
  return createBillingParty(db, person.programId, {
    name: `${person.firstName} ${person.lastName}`,
    personId,
    street: person.msDetails?.street,
    postalCode: person.msDetails?.postalCode,
    city: person.msDetails?.city,
    email: person.email,
    phone: person.phone,
  }, actor);
}

// ---------------------------------------------------------------- Unterrichtsorte

export type LocationInput = {
  name: string;
  kind: string;
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  distanceKm?: number;
  notes?: string | null;
  active?: boolean;
};

function locationData(input: LocationInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Der Name des Unterrichtsorts fehlt.");
  if (!isLocationKind(input.kind)) throw new Error("Gültige Art des Unterrichtsorts wählen.");
  const postalCode = clean(input.postalCode);
  checkAddress(postalCode, null);
  const distanceKm = Number(input.distanceKm ?? 0);
  if (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 1000) throw new Error("Die Entfernung muss zwischen 0 und 1000 km liegen.");
  return { name, kind: input.kind as LocationKind, street: clean(input.street), postalCode, city: clean(input.city), distanceKm: Math.round(distanceKm * 10) / 10, notes: clean(input.notes), active: input.active ?? true };
}

export async function createLocation(db: DatabaseClient, programId: string, input: LocationInput, actor: string) {
  const data = locationData(input);
  return db.$transaction(async (tx) => {
    const location = await tx.msLocation.create({ data: { id: randomUUID(), programId, ...data } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action: "CREATE", entityType: "MsLocation", entityId: location.id, changeSummary: "Unterrichtsort angelegt", changeDiffJson: fieldList(data) } });
    return location;
  });
}

export async function updateLocation(db: DatabaseClient, id: string, input: LocationInput, actor: string) {
  const data = locationData(input);
  return db.$transaction(async (tx) => {
    const existing = await tx.msLocation.findUniqueOrThrow({ where: { id } });
    const location = await tx.msLocation.update({ where: { id }, data });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: existing.programId, actor, action: "UPDATE", entityType: "MsLocation", entityId: id, changeSummary: "Unterrichtsort aktualisiert", changeDiffJson: fieldList(data) } });
    return location;
  });
}

// ---------------------------------------------------------------- Fächer

export async function createSubject(db: DatabaseClient, programId: string, name: string, actor: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Der Name des Fachs fehlt.");
  return db.$transaction(async (tx) => {
    const existing = await tx.msSubject.findUnique({ where: { programId_name: { programId, name: trimmed } } });
    if (existing) throw new Error("Dieses Fach gibt es schon.");
    const subject = await tx.msSubject.create({ data: { id: randomUUID(), programId, name: trimmed } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action: "CREATE", entityType: "MsSubject", entityId: subject.id, changeSummary: "Fach angelegt" } });
    return subject;
  });
}

export async function setSubjectActive(db: DatabaseClient, id: string, active: boolean, actor: string) {
  return db.$transaction(async (tx) => {
    const subject = await tx.msSubject.update({ where: { id }, data: { active } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: subject.programId, actor, action: "UPDATE", entityType: "MsSubject", entityId: id, changeSummary: active ? "Fach aktiviert" : "Fach deaktiviert" } });
    return subject;
  });
}
