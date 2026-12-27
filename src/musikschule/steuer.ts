// Musikschule Phase 5: Steuer. Kategorien für Betriebsausgaben (angelehnt an die Anlage EÜR),
// Kilometerpauschale und Aufteilung von Zahlungen auf Steuerregeln. Ohne Datenbank.
// Hinweis: Die App ersetzt keine Steuerberatung. Zuordnung und Beträge vor der Übernahme in WISO prüfen.

export const KM_RATE_CENTS = 30; // 0,30 € je gefahrenem Kilometer mit dem privaten Pkw (§ 4 Abs. 5 Satz 1 Nr. 6 EStG i. V. m. BRKG)

export const EXPENSE_CATEGORIES = {
  NOTEN_LITERATUR: "Noten und Fachliteratur",
  UNTERRICHTSMATERIAL: "Unterrichtsmaterial",
  WAREN: "Waren zum Weiterverkauf (z. B. Notenhefte)",
  INSTRUMENT_GWG: "Instrumente und Geräte bis 800 € netto (GWG)",
  INSTRUMENT_AFA: "Instrumente und Geräte über 800 € (Abschreibung)",
  INSTRUMENT_PFLEGE: "Instrumentenpflege und Reparatur",
  RAUM: "Raumkosten, Miete für Unterrichtsräume",
  TELEKOM: "Telefon und Internet",
  SOFTWARE: "Software und Lizenzen",
  BUERO: "Bürobedarf und Porto",
  FORTBILDUNG: "Fortbildung",
  VERSICHERUNG: "Betriebliche Versicherungen und Beiträge",
  WERBUNG: "Werbung",
  BANK: "Kontoführung und Bankgebühren",
  REISE: "Reisekosten (Bahn, Parken, Übernachtung)",
  FREMDLEISTUNG: "Fremdleistungen (z. B. Vertretung)",
  SONSTIGE: "Sonstige Betriebsausgaben",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;

/** Ausgaben-Kategorien, die im Reiter „Käufe & Verkäufe“ als Käufe erscheinen. Es sind dieselben Datensätze wie unter „Ausgaben“. */
export const PURCHASE_CATEGORIES = ["WAREN", "NOTEN_LITERATUR", "UNTERRICHTSMATERIAL", "INSTRUMENT_GWG", "INSTRUMENT_AFA"] as const satisfies readonly ExpenseCategory[];

export const SALE_KINDS = {
  WARE: "Waren, z. B. Notenhefte, Saiten, Zubehör",
  ANLAGE: "Gebrauchtes Instrument oder Gerät aus der Musikschule",
} as const;
export type SaleKind = keyof typeof SALE_KINDS;

export const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/heic": ".heic", "image/heif": ".heif", "image/webp": ".webp", "application/pdf": ".pdf", "application/xml": ".xml",
};
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export function tripCostCents(distanceKm: number) {
  return Math.round(distanceKm * KM_RATE_CENTS);
}

/** Verteilt einen Zahlbetrag anteilig auf die Steuerregeln der Rechnungspositionen (Rundungsrest auf die größte Gruppe). */
export function splitByTaxRule(amountCents: number, lines: Array<{ totalCents: number; taxRule: string }>) {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.taxRule, (totals.get(line.taxRule) ?? 0) + line.totalCents);
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  const result = new Map<string, number>();
  if (!sum) { result.set("EXEMPT_4_21", amountCents); return result; }
  let assigned = 0;
  const entries = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  for (const [rule, total] of entries.slice(1)) {
    const part = Math.round((amountCents * total) / sum);
    result.set(rule, part);
    assigned += part;
  }
  result.set(entries[0][0], amountCents - assigned);
  return result;
}

export function csvRow(values: Array<string | number | null | undefined>) {
  return values.map((value) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(";");
}

export function centsToCsv(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}
