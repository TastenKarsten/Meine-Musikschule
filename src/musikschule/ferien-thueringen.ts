// Musikschule: Schulferien und gesetzliche Feiertage in Thüringen zum Vorbelegen.
// Schulferien laut Beschluss des Thüringer Bildungsministeriums (Stand Dezember 2026, Quellen:
// schulferien.eu und kalenderpedia.de, übereinstimmend). Bewegliche Ferientage legt jede Schule
// selbst fest; sie fehlen hier und werden bei Bedarf von Hand eingetragen.
import { addDays } from "@/musikschule/unterricht";

export type VorgabeZeitraum = { name: string; kind: "SCHOOL_HOLIDAY" | "PUBLIC_HOLIDAY"; startDate: string; endDate: string };

const SCHULFERIEN: VorgabeZeitraum[] = [
  { name: "Weihnachtsferien", startDate: "2026-12-23", endDate: "2027-01-02" },
  { name: "Winterferien", startDate: "2027-02-01", endDate: "2027-02-06" },
  { name: "Osterferien", startDate: "2027-03-22", endDate: "2027-04-03" },
  { name: "Ferientag (Brückentag)", startDate: "2027-05-07", endDate: "2027-05-07" },
  { name: "Sommerferien", startDate: "2027-07-10", endDate: "2027-08-20" },
  { name: "Herbstferien", startDate: "2027-10-09", endDate: "2027-10-23" },
  { name: "Weihnachtsferien", startDate: "2027-12-23", endDate: "2027-12-31" },
  { name: "Winterferien", startDate: "2028-02-07", endDate: "2028-02-12" },
  { name: "Osterferien", startDate: "2028-04-03", endDate: "2028-04-15" },
  { name: "Ferientag (Brückentag)", startDate: "2028-05-26", endDate: "2028-05-26" },
  { name: "Sommerferien", startDate: "2028-07-22", endDate: "2028-09-01" },
].map((ferien) => ({ ...ferien, kind: "SCHOOL_HOLIDAY" as const }));

/** Jahre, für die Schulferien hinterlegt sind. */
export const FERIEN_JAHRE = [...new Set(SCHULFERIEN.map((ferien) => Number(ferien.startDate.slice(0, 4))))];

/** Ostersonntag nach der Gaußschen Osterformel (Algorithmus von Meeus/Jones/Butcher). */
export function ostersonntag(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Landesweite gesetzliche Feiertage in Thüringen (Fronleichnam gilt nur in Teilen des Eichsfelds und fehlt). */
export function feiertageThueringen(year: number): VorgabeZeitraum[] {
  const ostern = ostersonntag(year);
  const tage: Array<[string, string]> = [
    ["Neujahr", `${year}-01-01`],
    ["Karfreitag", addDays(ostern, -2)],
    ["Ostermontag", addDays(ostern, 1)],
    ["Tag der Arbeit", `${year}-05-01`],
    ["Christi Himmelfahrt", addDays(ostern, 39)],
    ["Pfingstmontag", addDays(ostern, 50)],
    ["Weltkindertag", `${year}-09-20`],
    ["Tag der Deutschen Einheit", `${year}-10-03`],
    ["Reformationstag", `${year}-10-31`],
    ["1. Weihnachtsfeiertag", `${year}-12-25`],
    ["2. Weihnachtsfeiertag", `${year}-12-26`],
  ];
  return tage.map(([name, date]) => ({ name, kind: "PUBLIC_HOLIDAY", startDate: date, endDate: date }));
}

/** Schulferien, die im angegebenen Jahr beginnen, und die Feiertage des Jahres. */
export function vorgabenThueringen(year: number): VorgabeZeitraum[] {
  return [...SCHULFERIEN.filter((ferien) => ferien.startDate.startsWith(`${year}-`)), ...feiertageThueringen(year)]
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}
