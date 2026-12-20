// Musikschule: Prüfregeln für deutsche Stammdaten.

/** Prüft eine IBAN nach ISO 13616 (Prüfziffer Modulo 97). Leerzeichen sind erlaubt. */
export function normalizeIban(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(value: string): boolean {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  if (iban.startsWith("DE") && iban.length !== 22) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const digits = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** IBAN zur Anzeige in Vierergruppen, mit Ausnahme der letzten vier Stellen maskiert. */
export function maskIban(value: string | null | undefined): string {
  if (!value) return "";
  const iban = normalizeIban(value);
  const visible = iban.slice(0, 4) + "•".repeat(Math.max(0, iban.length - 8)) + iban.slice(-4);
  return visible.replace(/(.{4})/g, "$1 ").trim();
}

export function isValidGermanPostalCode(value: string): boolean {
  return /^\d{5}$/.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export const LOCATION_KINDS = {
  HOME_VISIT: "Hausbesuch",
  SCHOOL: "Schule",
  DAYCARE: "Kita",
  OWN_ROOM: "Eigener Raum",
  ONLINE: "Online",
} as const;

export type LocationKind = keyof typeof LOCATION_KINDS;

export function isLocationKind(value: string): value is LocationKind {
  return Object.prototype.hasOwnProperty.call(LOCATION_KINDS, value);
}
