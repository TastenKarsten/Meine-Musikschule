// Musikschule: Fahrten aus einer CSV-Datei übernehmen, z. B. aus einer Fahrtenbuch-App, aus Excel oder einem anderen Fahrtenbuch.
// Spalten werden an den Überschriften erkannt. Privatfahrten und Wege zwischen Wohnung und fester Arbeitsstätte werden ausgelassen.
import { decodeCsv, fromHeaderRow, parseCsv, parseGermanDate } from "@/musikschule/abrechnung";

export type TripImportRow = { line: number; date: string; distanceKm: number; purpose: string; route: string; notes: string | null };
export type TripImportResult = { rows: TripImportRow[]; skipped: Array<{ line: number; reason: string }>; columns: string[] };

const MAX_ROWS = 5000;

type Field = "kmStart" | "kmEnd" | "distance" | "date" | "from" | "to" | "route" | "purpose" | "partner" | "kind" | "notes";

// Reihenfolge zählt: Kilometerstände vor der Strecke, damit „km“ nicht den Kilometerstand erwischt.
const HINTS: Array<[Field, string[]]> = [
  ["kmStart", ["km-stand start", "km-stand beginn", "km-stand abfahrt", "kilometerstand start", "kilometerstand beginn", "kilometerstand abfahrt", "km start", "km beginn", "anfangskilometer", "anfangs-km", "start km", "km-stand von", "odometer start"]],
  ["kmEnd", ["km-stand ende", "km-stand ziel", "km-stand ankunft", "kilometerstand ende", "kilometerstand ziel", "kilometerstand ankunft", "km ende", "endkilometer", "end-km", "ende km", "km-stand bis", "odometer end"]],
  ["distance", ["km", "kilometer", "gefahrene km", "gefahrene kilometer", "strecke (km)", "strecke km", "strecke in km", "gefahrene strecke", "distanz", "distanz (km)", "entfernung", "entfernung (km)", "betriebliche km", "geschäftliche km", "km gesamt", "distance", "distance (km)", "fahrstrecke"]],
  ["date", ["datum", "fahrtdatum", "datum beginn", "datum start", "abfahrt datum", "beginn", "start", "date", "tag"]],
  ["from", ["von", "startort", "abfahrtsort", "start adresse", "startadresse", "ausgangsort", "abfahrt ort", "abfahrt", "from"]],
  ["to", ["nach", "ziel", "zielort", "reiseziel", "fahrtziel", "zieladresse", "ziel adresse", "ankunft ort", "to"]],
  ["route", ["strecke", "route", "fahrtstrecke", "reiseroute", "von - nach", "von-nach", "von/nach"]],
  ["purpose", ["zweck", "reisezweck", "fahrtzweck", "grund", "anlass", "reisegrund", "fahrtgrund", "purpose"]],
  ["partner", ["geschäftspartner", "geschaeftspartner", "kunde", "besuchte person", "besuchter kunde", "firma", "partner"]],
  ["kind", ["fahrtart", "fahrttyp", "art", "typ", "kategorie", "art der fahrt", "type"]],
  ["notes", ["notiz", "notizen", "bemerkung", "bemerkungen", "kommentar", "anmerkung"]],
];

function normalize(value: string) {
  return value.toLowerCase().replace(/[_]/g, " ").replace(/\s+/g, " ").trim();
}

export function detectTripColumns(headers: string[]) {
  const normalized = headers.map(normalize);
  const used = new Set<number>();
  const mapping: Partial<Record<Field, number>> = {};
  for (const [field, hints] of HINTS) {
    let index = normalized.findIndex((header, i) => !used.has(i) && hints.includes(header));
    if (index < 0) index = normalized.findIndex((header, i) => !used.has(i) && hints.some((hint) => hint.length > 3 && header.includes(hint)));
    if (index >= 0) { mapping[field] = index; used.add(index); }
  }
  // Letzter Versuch für die Kilometer: jede noch freie Spalte mit „km“ oder „kilometer“ im Namen, außer Kilometerständen.
  if (mapping.distance === undefined && (mapping.kmStart === undefined || mapping.kmEnd === undefined)) {
    const index = normalized.findIndex((header, i) => !used.has(i) && /\bkm\b|kilometer/.test(header) && !/stand/.test(header));
    if (index >= 0) { mapping.distance = index; used.add(index); }
  }
  return mapping;
}

/** Deutsche und englische Zahlen: „1.234,5“, „12,5“, „12.5“, „12 km“. */
export function parseKm(value: string): number | null {
  let text = value.replace(/km/i, "").replace(/\s/g, "");
  if (!text) return null;
  if (/,\d+$/.test(text)) text = text.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, "");
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

/** Datum, auch mit Uhrzeit dahinter („02.03.2026 14:10“) oder ausgeschrieben („2. März 2026“). */
function dateOf(value: string) {
  const trimmed = value.trim();
  return parseGermanDate(trimmed) ?? parseGermanDate(trimmed.split(/[ T]/)[0]) ?? parseGermanDate(trimmed.replace(/[ ,T]+\d{1,2}:\d{2}(:\d{2})?( ?uhr)?$/i, ""));
}

const PRIVATE = /privat|wohnung.*arbeit|arbeitsweg|arbeitsstätte|arbeitsstaette|pendel/i;

export function parseTripCsv(bytes: Uint8Array): TripImportResult {
  const table = fromHeaderRow(parseCsv(decodeCsv(bytes)), (cells) => detectTripColumns(cells).date !== undefined);
  if (table.length < 2) throw new Error("Die Datei enthält keine Fahrten. Erwartet wird eine Kopfzeile und darunter je Fahrt eine Zeile.");
  if (table.length > MAX_ROWS + 1) throw new Error(`Bitte höchstens ${MAX_ROWS} Fahrten auf einmal übernehmen.`);
  const [headers, ...lines] = table;
  const columns = detectTripColumns(headers);
  if (columns.date === undefined) throw new Error("Keine Spalte „Datum“ gefunden.");
  if (columns.distance === undefined && (columns.kmStart === undefined || columns.kmEnd === undefined)) throw new Error("Keine Spalte mit Kilometern gefunden (z. B. „km“ oder „Kilometerstand Beginn“ und „Ende“).");
  const cell = (row: string[], field: Field) => (columns[field] === undefined ? "" : (row[columns[field]!] ?? "").trim());
  const rows: TripImportRow[] = [];
  const skipped: TripImportResult["skipped"] = [];
  lines.forEach((row, index) => {
    const line = index + 2;
    const kind = cell(row, "kind");
    if (kind && PRIVATE.test(kind)) { skipped.push({ line, reason: "Privatfahrt oder Arbeitsweg" }); return; }
    const date = dateOf(cell(row, "date"));
    if (!date) { skipped.push({ line, reason: "Datum fehlt oder ist ungültig" }); return; }
    let distance = parseKm(cell(row, "distance"));
    if (distance === null && columns.kmStart !== undefined && columns.kmEnd !== undefined) {
      const start = parseKm(cell(row, "kmStart"));
      const end = parseKm(cell(row, "kmEnd"));
      distance = start !== null && end !== null ? end - start : null;
    }
    if (distance === null || distance <= 0 || distance > 2000) { skipped.push({ line, reason: "Kilometer fehlen oder sind unplausibel" }); return; }
    const from = cell(row, "from");
    const to = cell(row, "to");
    const route = cell(row, "route") || [from, to].filter(Boolean).join(" – ") || "aus Import";
    const partner = cell(row, "partner");
    const purpose = [cell(row, "purpose"), partner].filter(Boolean).join(", ") || "Betriebliche Fahrt";
    rows.push({ line, date, distanceKm: Math.round(distance * 10) / 10, purpose: purpose.slice(0, 200), route: route.slice(0, 200), notes: cell(row, "notes").slice(0, 500) || null });
  });
  return { rows, skipped, columns: Object.keys(columns) };
}
