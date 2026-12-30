// Musikschule: CSV lesen, ohne Server-Abhängigkeiten (auch im Browser nutzbar).
// Unterstützt UTF-8, Windows-1252 und Mac Roman, die Excel-Zeile „sep=;“, CR-Zeilenenden und Titelzeilen über der Tabelle.

const GERMAN_LETTERS = /[äöüÄÖÜß]/g;
const BROKEN_LETTERS = /[\u0080-\u009f\u00c0-\u00c3\u00d2\u00d3\u00e0-\u00e3\u0160\u0178\u2020-\u2030]/g;

/**
 * Liest UTF-8, sonst Windows-1252 (StarMoney, Excel unter Windows) oder Mac Roman (Excel auf dem Mac,
 * Format „CSV (Trennzeichen-getrennt)“). Bei den beiden alten Kodierungen gewinnt die, die mehr Umlaute ergibt.
 */
export function decodeCsv(bytes: Uint8Array) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const score = (candidate: string) => (candidate.match(GERMAN_LETTERS)?.length ?? 0) - (candidate.match(BROKEN_LETTERS)?.length ?? 0);
    const windows = new TextDecoder("windows-1252").decode(bytes);
    const mac = new TextDecoder("macintosh").decode(bytes);
    text = score(mac) > score(windows) ? mac : windows;
  }
  return text.replace(/^\uFEFF/, "");
}

/** Erkennt das Trennzeichen an den ersten Zeilen (außerhalb von Anführungszeichen). Excel schreibt manchmal „sep=;“ in die erste Zeile. */
function detectDelimiter(lines: string[]) {
  const candidates = [";", "\t", ","];
  const counts = candidates.map((candidate) => {
    let total = 0;
    for (const line of lines) {
      let quoted = false;
      for (const char of line) {
        if (char === '"') quoted = !quoted;
        else if (!quoted && char === candidate) total += 1;
      }
    }
    return { candidate, total };
  });
  return counts.sort((a, b) => b.total - a.total)[0].candidate;
}

export function parseCsv(input: string): string[][] {
  let text = input;
  let delimiter: string | null = null;
  const sep = /^sep=(.)\s*(\r\n|\r|\n)/i.exec(text);
  if (sep) { delimiter = sep[1]; text = text.slice(sep[0].length); }
  // Alte Mac-Dateien trennen Zeilen nur mit CR.
  delimiter ??= detectDelimiter(text.split(/\r\n|\r|\n/, 6));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field); field = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows.map((cells) => cells.map((cell) => cell.trim()));
}

/**
 * Sucht die Kopfzeile: Über der Tabelle stehen in Excel und Numbers oft ein Titel oder leere Zeilen.
 * Liefert die Tabelle ab der ersten Zeile, die `isHeader` erfüllt (geprüft werden die ersten 10 Zeilen).
 */
export function fromHeaderRow(table: string[][], isHeader: (cells: string[]) => boolean) {
  const index = table.slice(0, 10).findIndex(isHeader);
  return index > 0 ? table.slice(index) : table;
}

const GERMAN_MONTHS = [/^jan/, /^feb/, /^(mär|mar|mrz)/, /^apr/, /^mai/, /^jun/, /^jul/, /^aug/, /^sep/, /^okt/, /^nov/, /^dez/];

export function parseGermanDate(value: string): string | null {
  const trimmed = value.trim();
  let match = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(trimmed);
  if (match) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    const key = `${year}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
    return new Date(`${key}T00:00:00Z`).toISOString().startsWith(key) ? key : null;
  }
  // Lange Schreibweise aus Numbers oder Excel, z. B. „2. März 2026“ oder „02. Mrz. 26“.
  match = /^(\d{1,2})\.?\s*([A-Za-zÄÖÜäöü]+)\.?\s+(\d{2}|\d{4})$/.exec(trimmed);
  if (match) {
    const month = GERMAN_MONTHS.findIndex((pattern) => pattern.test(match![2].toLowerCase())) + 1;
    if (month) return parseGermanDate(`${match[1]}.${month}.${match[3]}`);
  }
  match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (match) return parseGermanDate(`${match[3]}.${match[2]}.${match[1]}`);
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match && new Date(`${trimmed}T00:00:00Z`).toISOString().startsWith(trimmed)) return trimmed;
  return null;
}
