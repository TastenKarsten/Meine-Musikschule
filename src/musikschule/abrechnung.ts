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

import { parseGermanDate } from "@/musikschule/csv";
export { decodeCsv, fromHeaderRow, parseCsv, parseGermanDate } from "@/musikschule/csv";
export { isStarMoneyAddressBook } from "@/musikschule/abrechnung-felder";

import { IMPORT_FIELDS, type ImportField } from "@/musikschule/abrechnung-felder";
export { IMPORT_FIELDS, type ImportField };

// Reihenfolge innerhalb eines Feldes zählt: Der erste Treffer gewinnt. Das StarMoney-Adressbuch hat z. B. „Firma“ und „Empfänger“;
// Zahler ist der Empfänger. „Mandat-Art“ ist keine Mandatsreferenz.
const HEADER_HINTS: Record<ImportField, string[]> = {
  name: ["empfänger", "empfaenger", "sepa-begünstigter zeile 1", "sepa-beguenstigter zeile 1", "kontoinhaber", "zahlungspflichtiger", "name", "name1", "auftraggeber", "zahlungsempfänger"],
  firstName: ["vorname"],
  lastName: ["nachname", "familienname"],
  iban: ["sepa-konto-iban", "iban", "kontonummer/iban", "iban/kontonummer"],
  mandateReference: ["mandat-referenz", "mandatsreferenz", "mandats-referenz", "mandatsref", "mandatsreferenznummer", "mandats-id", "mandatsid"],
  mandateSignedAt: ["mandat-ausstellungsdatum", "mandatsdatum", "datum des mandats", "unterschriftsdatum", "datum der unterschrift", "ausstellungsdatum", "mandat vom", "mandatsunterschrift", "unterschrieben am"],
  mandateValid: ["mandat-gültig", "mandat-gueltig", "mandat gültig", "mandat gueltig", "mandat aktiv"],
  street: ["strasse", "straße", "str.", "anschrift", "adresse"],
  postalCode: ["plz", "postleitzahl"],
  city: ["ort", "stadt", "wohnort"],
  email: ["e-mail", "email", "mail"],
  phone: ["tel. priv.", "tel. mob.", "telefon", "tel", "tel.", "telefonnummer", "handy", "mobil", "tel. berufl."],
};

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[_]/g, " ").replace(/\s+/g, " ").trim();
}

/** Ordnet Spaltenüberschriften den Feldern zu. Erst genaue Treffer in der Reihenfolge der Hinweise, dann Teiltreffer. */
export function detectColumns(headers: string[]): Partial<Record<ImportField, number>> {
  const mapping: Partial<Record<ImportField, number>> = {};
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>();
  const fields = Object.keys(HEADER_HINTS) as ImportField[];
  for (const field of fields) {
    for (const hint of HEADER_HINTS[field]) {
      const index = normalized.findIndex((header, i) => !used.has(i) && header === hint);
      if (index >= 0) { mapping[field] = index; used.add(index); break; }
    }
  }
  for (const field of fields) {
    if (mapping[field] !== undefined) continue;
    const index = normalized.findIndex((header, i) => !used.has(i) && HEADER_HINTS[field].some((hint) => hint.length > 3 && header.includes(hint)));
    if (index >= 0) { mapping[field] = index; used.add(index); }
  }
  return mapping;
}

export type ImportRow = {
  /** Erste Zeile in der Datei; bei zusammengeführten Einträgen alle Zeilen in `lines`. */
  line: number;
  lines: number[];
  name: string;
  iban: string | null;
  mandateReference: string | null;
  mandateSignedAt: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  /** Verhindert die Übernahme. */
  problems: string[];
  /** Nur zur Info, z. B. „ungültiges Mandat nicht übernommen“. */
  notes: string[];
};

const NO = /^(nein|no|0|false|ungültig|ungueltig|inaktiv)$/i;

export function readImportRows(rows: string[][], mapping: Partial<Record<ImportField, number>>): ImportRow[] {
  const cell = (row: string[], field: ImportField) => {
    const index = mapping[field];
    const value = index === undefined ? "" : (row[index] ?? "").trim();
    return value || null;
  };
  return rows.slice(1).map((row, index) => {
    const problems: string[] = [];
    const notes: string[] = [];
    const name = (cell(row, "name") ?? [cell(row, "firstName"), cell(row, "lastName")].filter(Boolean).join(" ")).replace(/\s+/g, " ").trim();
    if (!name) problems.push("Name fehlt");
    const rawIban = cell(row, "iban");
    const iban = rawIban ? normalizeIban(rawIban) : null;
    if (iban && !isValidIban(iban)) problems.push("IBAN ungültig");
    let mandateReference = cell(row, "mandateReference");
    const rawDate = cell(row, "mandateSignedAt");
    let mandateSignedAt = rawDate ? parseGermanDate(rawDate) : null;
    if (rawDate && !mandateSignedAt) problems.push("Mandatsdatum unlesbar");
    const valid = cell(row, "mandateValid");
    if (mandateReference && valid && NO.test(valid)) {
      notes.push(`Mandat ${mandateReference} ist in StarMoney nicht gültig und wird nicht übernommen`);
      mandateReference = null;
      mandateSignedAt = null;
    }
    let postalCode = cell(row, "postalCode");
    let city = cell(row, "city");
    const combined = postalCode && !city ? /^(\d{5})\s+(.+)$/.exec(postalCode) : null;
    if (combined) { postalCode = combined[1]; city = combined[2]; }
    return { line: index + 2, lines: [index + 2], name, iban, mandateReference, mandateSignedAt, street: cell(row, "street"), postalCode, city, email: cell(row, "email"), phone: cell(row, "phone"), problems, notes };
  });
}

/**
 * StarMoney exportiert je Konto und je Mandat eine eigene Zeile mit denselben Kontaktdaten.
 * Zeilen mit gleichem Namen werden zu einem Zahler zusammengeführt. Ist das nicht eindeutig
 * (mehrere IBANs, mehrere gültige Mandate oder verschiedene Anschriften), wird nichts geraten:
 * Der Eintrag bekommt einen Hinweis und wird nicht übernommen.
 */
export function mergeImportRows(rows: ImportRow[]): ImportRow[] {
  const groups = new Map<string, ImportRow[]>();
  const result: ImportRow[] = [];
  for (const row of rows) {
    if (!row.name || row.problems.length) { result.push(row); continue; }
    const key = row.name.toLowerCase();
    const group = groups.get(key);
    if (group) group.push(row);
    else { const fresh = [row]; groups.set(key, fresh); result.push(row); }
  }
  return result.map((row) => {
    const group = row.problems.length || !row.name ? null : groups.get(row.name.toLowerCase());
    if (!group || group.length === 1) return row;
    const distinct = <T,>(values: Array<T | null>) => [...new Set(values.filter((value): value is T => value !== null && value !== ""))];
    const ibans = distinct(group.map((entry) => entry.iban));
    const mandates = distinct(group.map((entry) => entry.mandateReference));
    const addresses = distinct(group.map((entry) => (entry.street || entry.postalCode ? `${(entry.street ?? "").toLowerCase()}|${entry.postalCode ?? ""}` : null)));
    const problems: string[] = [];
    if (ibans.length > 1) problems.push(`Unklar: ${ibans.length} IBANs für denselben Namen`);
    if (mandates.length > 1) problems.push(`Unklar: ${mandates.length} gültige Mandate für denselben Namen`);
    if (addresses.length > 1) problems.push("Unklar: gleicher Name mit verschiedenen Anschriften");
    const pick = <K extends keyof ImportRow>(field: K) => group.map((entry) => entry[field]).find((value) => value !== null && value !== "") ?? null;
    const mandateRow = group.find((entry) => entry.mandateReference);
    return {
      ...row,
      lines: group.map((entry) => entry.line),
      iban: ibans.length === 1 ? ibans[0] : null,
      mandateReference: mandates.length === 1 ? mandates[0] : null,
      mandateSignedAt: mandates.length === 1 ? mandateRow?.mandateSignedAt ?? null : null,
      street: pick("street") as string | null, postalCode: pick("postalCode") as string | null, city: pick("city") as string | null,
      email: pick("email") as string | null, phone: pick("phone") as string | null,
      problems: problems.length ? [...problems, `bitte in StarMoney prüfen (Zeilen ${group.map((entry) => entry.line).join(", ")})`] : [],
      notes: [...new Set(group.flatMap((entry) => entry.notes))],
    };
  });
}
