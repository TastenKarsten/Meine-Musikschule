// Musikschule: Felder des Adressbuch-Imports (auch im Browser nutzbar, ohne Server-Abhängigkeiten).
export const IMPORT_FIELDS = {
  name: "Name",
  iban: "IBAN",
  mandateReference: "Mandatsreferenz",
  mandateSignedAt: "Datum des Mandats",
  street: "Straße",
  postalCode: "PLZ",
  city: "Ort",
  email: "E-Mail",
  phone: "Telefon",
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;
