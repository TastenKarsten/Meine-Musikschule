// Musikschule: Felder des Adressbuch-Imports (auch im Browser nutzbar, ohne Server-Abhängigkeiten).
export const IMPORT_FIELDS = {
  name: "Name (Zahler)",
  firstName: "Vorname (falls Name leer)",
  lastName: "Nachname (falls Name leer)",
  iban: "IBAN",
  mandateReference: "Mandatsreferenz",
  mandateSignedAt: "Datum des Mandats",
  mandateValid: "Mandat gültig (Ja/Nein)",
  street: "Straße",
  postalCode: "PLZ",
  city: "Ort",
  email: "E-Mail",
  phone: "Telefon",
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;

/** Erkennt den Export des StarMoney-Adressbuchs an typischen Spalten. */
export function isStarMoneyAddressBook(headers: string[]) {
  const normalized = new Set(headers.map((header) => header.toLowerCase().replace(/\s+/g, " ").trim()));
  return ["mandat-referenz", "sepa-konto-iban", "sepa-begünstigter zeile 1", "mandat-gültig"].filter((header) => normalized.has(header)).length >= 2;
}
