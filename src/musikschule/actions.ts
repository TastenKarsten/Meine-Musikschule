"use server";
// Musikschule: Server-Aktionen für die Stammdaten.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, checked, date, optional, run, safeReturn, text } from "@/musikschule/form-helpers";
import { assignBillingParty, createBillingParty, createBillingPartyFromPerson, createLocation, createSubject, savePersonDetails, setSubjectActive, updateBillingParty, updateLocation, type BillingPartyInput, type LocationInput } from "@/musikschule/stammdaten-service";

// ---------------------------------------------------------------- Person

export async function savePersonDetailsAction(formData: FormData) {
  const personId = text(formData, "personId");
  await run(`/roster/${personId}`, "Angaben zur Person gespeichert.", async () => savePersonDetails(getDb(), personId, {
    salutation: optional(formData, "salutation"),
    birthDate: date(formData, "birthDate"),
    isAdult: checked(formData, "isAdult"),
    street: optional(formData, "street"),
    postalCode: optional(formData, "postalCode"),
    city: optional(formData, "city"),
    emergencyContact: optional(formData, "emergencyContact"),
    privacyConsent: checked(formData, "privacyConsent"),
    photoConsent: checked(formData, "photoConsent"),
  }, await actor("MANAGE_PEOPLE")));
}

export async function assignBillingPartyAction(formData: FormData) {
  const personId = text(formData, "personId");
  const billingPartyId = text(formData, "billingPartyId") || null;
  await run(`/roster/${personId}`, billingPartyId ? "Rechnungsempfänger zugeordnet." : "Zuordnung aufgehoben.", async () => assignBillingParty(getDb(), personId, billingPartyId, await actor("MANAGE_FINANCIALS")));
}

export async function createBillingPartyFromPersonAction(formData: FormData) {
  const personId = text(formData, "personId");
  const studentId = text(formData, "studentId");
  const path = `/roster/${studentId || personId}`;
  await run(path, "Rechnungsempfänger angelegt.", async () => {
    const username = await actor("MANAGE_FINANCIALS");
    const party = await createBillingPartyFromPerson(getDb(), personId, username);
    if (studentId) await assignBillingParty(getDb(), studentId, party.id, username);
  });
}

// ---------------------------------------------------------------- Rechnungsempfänger

function billingInput(formData: FormData): BillingPartyInput {
  return {
    name: text(formData, "name"),
    addressAddition: optional(formData, "addressAddition"),
    street: optional(formData, "street"),
    postalCode: optional(formData, "postalCode"),
    city: optional(formData, "city"),
    email: optional(formData, "email"),
    phone: optional(formData, "phone"),
    isBusiness: checked(formData, "isBusiness"),
    vatId: optional(formData, "vatId"),
    leitwegId: optional(formData, "leitwegId"),
    directDebit: checked(formData, "directDebit"),
    iban: optional(formData, "iban"),
    accountHolder: optional(formData, "accountHolder"),
    mandateReference: optional(formData, "mandateReference"),
    mandateSignedAt: date(formData, "mandateSignedAt"),
    notes: optional(formData, "notes"),
    active: formData.has("active") ? checked(formData, "active") : true,
  };
}

export async function createBillingPartyAction(formData: FormData) {
  await run(safeReturn(formData, "/stammdaten"), "Rechnungsempfänger angelegt.", async () => {
    const username = await actor("MANAGE_FINANCIALS");
    const program = await getProgram(getDb());
    await createBillingParty(getDb(), program.id, billingInput(formData), username);
  });
}

export async function updateBillingPartyAction(formData: FormData) {
  const id = text(formData, "id");
  await run(safeReturn(formData, "/stammdaten"), "Rechnungsempfänger gespeichert.", async () => updateBillingParty(getDb(), id, billingInput(formData), await actor("MANAGE_FINANCIALS")));
}

// ---------------------------------------------------------------- Orte und Fächer

function locationInput(formData: FormData): LocationInput {
  return {
    name: text(formData, "name"),
    kind: text(formData, "kind"),
    street: optional(formData, "street"),
    postalCode: optional(formData, "postalCode"),
    city: optional(formData, "city"),
    distanceKm: Number(text(formData, "distanceKm").replace(",", ".") || 0),
    notes: optional(formData, "notes"),
    active: formData.has("active") ? checked(formData, "active") : true,
  };
}

export async function createLocationAction(formData: FormData) {
  await run("/stammdaten?bereich=orte", "Unterrichtsort angelegt.", async () => {
    const username = await actor("MANAGE_SETTINGS");
    await createLocation(getDb(), (await getProgram(getDb())).id, locationInput(formData), username);
  });
}

export async function updateLocationAction(formData: FormData) {
  await run("/stammdaten?bereich=orte", "Unterrichtsort gespeichert.", async () => updateLocation(getDb(), text(formData, "id"), locationInput(formData), await actor("MANAGE_SETTINGS")));
}

export async function createSubjectAction(formData: FormData) {
  await run("/stammdaten?bereich=faecher", "Fach angelegt.", async () => {
    const username = await actor("MANAGE_SETTINGS");
    await createSubject(getDb(), (await getProgram(getDb())).id, text(formData, "name"), username);
  });
}

export async function setSubjectActiveAction(formData: FormData) {
  await run("/stammdaten?bereich=faecher", "Fach gespeichert.", async () => setSubjectActive(getDb(), text(formData, "id"), text(formData, "active") === "true", await actor("MANAGE_SETTINGS")));
}
