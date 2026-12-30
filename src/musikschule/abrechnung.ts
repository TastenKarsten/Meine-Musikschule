// Musikschule Phase 4: Abrechnung. Reine Hilfsfunktionen ohne Datenbank:
// Rechnungsnummer, Prüfsumme, Steuervermerke, SEPA-Lastschriftdatei und CSV-Import aus StarMoney.
import { createHash } from "node:crypto";
import { isValidIban, normalizeIban } from "@/musikschule/validierung";

export const TAX_NOTES: Record<string, string> = {
  EXEMPT_4_21: "Umsatzsteuerfrei nach § 4 Nr. 21 UStG.",
  SMALL_BUSINESS_19: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).",
};

export const PAYMENT_METHODS = { TRANSFER: "Überweisung", DIRECT_DEBIT: "SEPA-Lastschrift", CASH: "Bar", OTHER: "Sonstige" } as const;
export const SEPA_FORMATS = { "pain.008.001.08": "pain.008.001.08 (StarMoney ab 15.11.2026)", "pain.008.001.02": "pain.008.001.02 (älteres Format, bis Juni 2027)" } as const;
export type SepaFormat = keyof typeof SEPA_FORMATS;

export function formatInvoiceNumber(prefix: string, year: number, sequence: number) {
  return `${prefix}${year}-${String(sequence).padStart(4, "0")}`;
}

/** Fester Inhalt einer Rechnung, aus dem die Prüfsumme gebildet wird. */
export type InvoiceContent = {
  number: string;
  kind: string;
  issueDate: string;
  serviceFrom: string;
  serviceTo: string;
  recipientName: string;
  recipientAddress: string;
  totalCents: number;
  lines: Array<{ position: number; description: string; quantity: number; unit: string; unitPriceCents: number; totalCents: number; taxRule: string }>;
};

/** SHA-256 über den festgeschriebenen Inhalt. Eine spätere Änderung in der Datenbank fällt beim Vergleich auf. */
export function invoiceHash(content: InvoiceContent) {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export function lineTotal(quantity: number, unitPriceCents: number) {
  return Math.round(quantity * unitPriceCents);
}

export function monthBounds(period: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error("Abrechnungsmonat im Format JJJJ-MM angeben.");
  const [year, month] = period.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, "0")}` };
}

export function monthLabel(period: string) {
  const [year, month] = period.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 15)));
}

// ---------------------------------------------------------------- SEPA-Lastschrift (pain.008)

// Zulässige Zeichen nach DK-Spezifikation (Anlage 3), inklusive deutscher Umlaute.
const SEPA_CHARS = /[^A-Za-z0-9/\-?:().,'+ &*$%äöüÄÖÜß]/g;

export function sepaText(value: string, max: number) {
  return value.normalize("NFC").replace(SEPA_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function xml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;").replace(/"/g, "&quot;");
}

function euro(cents: number) {
  return (cents / 100).toFixed(2);
}

export function isValidCreditorId(value: string) {
  const id = value.replace(/\s/g, "").toUpperCase();
  if (!/^DE\d{2}[A-Z0-9]{3}\d{11}$/.test(id)) return false;
  // Prüfziffer wie bei der IBAN, ohne die Geschäftsbereichskennung (Stellen 5–7).
  const rearranged = `${id.slice(7)}${id.slice(0, 4)}`.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  let remainder = 0;
  for (const digit of rearranged) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1;
}

export type DirectDebitTransaction = { endToEndId: string; amountCents: number; mandateId: string; mandateDate: string; debtorName: string; debtorIban: string; remittance: string };
export type DirectDebitFile = {
  format: SepaFormat;
  messageId: string;
  createdAt: Date;
  collectionDate: string;
  creditor: { name: string; iban: string; bic?: string | null; creditorId: string };
  transactions: DirectDebitTransaction[];
};

/** Erzeugt eine SEPA-Basislastschrift (CORE, wiederkehrend) als Sammelauftrag. */
export function buildDirectDebitXml(file: DirectDebitFile) {
  if (!file.transactions.length) throw new Error("Keine Lastschriften für die Datei.");
  const v08 = file.format === "pain.008.001.08";
  const total = file.transactions.reduce((sum, tx) => sum + tx.amountCents, 0);
  const bicTag = v08 ? "BICFI" : "BIC";
  const agent = (bic?: string | null) => bic ? `<FinInstnId><${bicTag}>${xml(bic.replace(/\s/g, "").toUpperCase())}</${bicTag}></FinInstnId>` : "<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>";
  const created = file.createdAt.toISOString().slice(0, 19);
  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:${file.format}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`,
    `<CstmrDrctDbtInitn>`,
    `<GrpHdr><MsgId>${xml(sepaText(file.messageId, 35))}</MsgId><CreDtTm>${created}</CreDtTm><NbOfTxs>${file.transactions.length}</NbOfTxs><CtrlSum>${euro(total)}</CtrlSum><InitgPty><Nm>${xml(sepaText(file.creditor.name, 70))}</Nm></InitgPty></GrpHdr>`,
    `<PmtInf><PmtInfId>${xml(sepaText(`${file.messageId}-1`, 35))}</PmtInfId><PmtMtd>DD</PmtMtd><BtchBookg>true</BtchBookg><NbOfTxs>${file.transactions.length}</NbOfTxs><CtrlSum>${euro(total)}</CtrlSum>`,
    `<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>RCUR</SeqTp></PmtTpInf>`,
    `<ReqdColltnDt>${file.collectionDate}</ReqdColltnDt>`,
    `<Cdtr><Nm>${xml(sepaText(file.creditor.name, 70))}</Nm></Cdtr><CdtrAcct><Id><IBAN>${normalizeIban(file.creditor.iban)}</IBAN></Id></CdtrAcct><CdtrAgt>${agent(file.creditor.bic)}</CdtrAgt><ChrgBr>SLEV</ChrgBr>`,
    `<CdtrSchmeId><Id><PrvtId><Othr><Id>${xml(file.creditor.creditorId.replace(/\s/g, "").toUpperCase())}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>`,
    ...file.transactions.map((tx) => [
      `<DrctDbtTxInf><PmtId><EndToEndId>${xml(sepaText(tx.endToEndId, 35))}</EndToEndId></PmtId><InstdAmt Ccy="EUR">${euro(tx.amountCents)}</InstdAmt>`,
      `<DrctDbtTx><MndtRltdInf><MndtId>${xml(sepaText(tx.mandateId, 35))}</MndtId><DtOfSgntr>${tx.mandateDate}</DtOfSgntr></MndtRltdInf></DrctDbtTx>`,
      `<DbtrAgt>${agent(null)}</DbtrAgt><Dbtr><Nm>${xml(sepaText(tx.debtorName, 70))}</Nm></Dbtr><DbtrAcct><Id><IBAN>${normalizeIban(tx.debtorIban)}</IBAN></Id></DbtrAcct>`,
      `<RmtInf><Ustrd>${xml(sepaText(tx.remittance, 140))}</Ustrd></RmtInf></DrctDbtTxInf>`,
    ].join("")),
    `</PmtInf>`,
    `</CstmrDrctDbtInitn>`,
    `</Document>`,
  ];
  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------- CSV-Import (StarMoney-Adressbuch)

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

import { IMPORT_FIELDS, type ImportField } from "@/musikschule/abrechnung-felder";
export { IMPORT_FIELDS, type ImportField };

const HEADER_HINTS: Record<ImportField, string[]> = {
  name: ["name", "name1", "empfänger", "empfaenger", "zahlungspflichtiger", "kontoinhaber", "auftraggeber", "zahlungsempfänger", "firma"],
  iban: ["iban", "kontonummer/iban", "iban/kontonummer"],
  mandateReference: ["mandatsreferenz", "mandats-referenz", "mandatsref", "mandat", "mandatsreferenznummer", "mandats-id", "mandatsid"],
  mandateSignedAt: ["mandatsdatum", "datum des mandats", "unterschriftsdatum", "datum der unterschrift", "ausstellungsdatum", "mandat vom", "mandatsunterschrift", "unterschrieben am"],
  street: ["straße", "strasse", "str.", "anschrift", "adresse"],
  postalCode: ["plz", "postleitzahl"],
  city: ["ort", "stadt", "wohnort"],
  email: ["e-mail", "email", "mail"],
  phone: ["telefon", "tel", "tel.", "telefonnummer", "handy", "mobil"],
};

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[_]/g, " ").replace(/\s+/g, " ").trim();
}

/** Ordnet Spaltenüberschriften den Feldern zu. Unbekannte Spalten bleiben unberücksichtigt. */
export function detectColumns(headers: string[]): Partial<Record<ImportField, number>> {
  const mapping: Partial<Record<ImportField, number>> = {};
  const normalized = headers.map(normalizeHeader);
  for (const field of Object.keys(HEADER_HINTS) as ImportField[]) {
    const exact = normalized.findIndex((header) => HEADER_HINTS[field].includes(header));
    const partial = exact >= 0 ? exact : normalized.findIndex((header, index) => !Object.values(mapping).includes(index) && HEADER_HINTS[field].some((hint) => hint.length > 3 && header.includes(hint)));
    if (partial >= 0 && !Object.values(mapping).includes(partial)) mapping[field] = partial;
  }
  return mapping;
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

export type ImportRow = {
  line: number;
  name: string;
  iban: string | null;
  mandateReference: string | null;
  mandateSignedAt: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  problems: string[];
};

export function readImportRows(rows: string[][], mapping: Partial<Record<ImportField, number>>): ImportRow[] {
  const cell = (row: string[], field: ImportField) => {
    const index = mapping[field];
    const value = index === undefined ? "" : (row[index] ?? "").trim();
    return value || null;
  };
  return rows.slice(1).map((row, index) => {
    const problems: string[] = [];
    const name = cell(row, "name") ?? "";
    if (!name) problems.push("Name fehlt");
    const rawIban = cell(row, "iban");
    const iban = rawIban ? normalizeIban(rawIban) : null;
    if (iban && !isValidIban(iban)) problems.push("IBAN ungültig");
    const rawDate = cell(row, "mandateSignedAt");
    const mandateSignedAt = rawDate ? parseGermanDate(rawDate) : null;
    if (rawDate && !mandateSignedAt) problems.push("Mandatsdatum unlesbar");
    let postalCode = cell(row, "postalCode");
    let city = cell(row, "city");
    const combined = postalCode && !city ? /^(\d{5})\s+(.+)$/.exec(postalCode) : null;
    if (combined) { postalCode = combined[1]; city = combined[2]; }
    return { line: index + 2, name, iban, mandateReference: cell(row, "mandateReference"), mandateSignedAt, street: cell(row, "street"), postalCode, city, email: cell(row, "email"), phone: cell(row, "phone"), problems };
  });
}
