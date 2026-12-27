// Musikschule: Eingangsrechnungen als E-Rechnung lesen (XRechnung im Format UBL oder CII, ZUGFeRD/Factur-X als PDF mit eingebetteter XML).
// Bewusst ohne zusätzliche Bibliothek: Es werden nur wenige Felder gebraucht, und die Datei bleibt unverändert als Beleg erhalten.
import { inflateSync } from "node:zlib";

export type EInvoice = {
  format: "UBL" | "CII";
  number: string | null;
  issueDate: string | null; // JJJJ-MM-TT
  sellerName: string | null;
  payableCents: number;
  currency: string | null;
  items: string[];
};

const MAX_XML_BYTES = 5 * 1024 * 1024;

function decodeEntities(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    .trim();
}

/** Inhalt aller Elemente mit diesem lokalen Namen (Namensraum-Präfix egal). */
function blocks(xml: string, name: string) {
  const pattern = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, "g");
  return [...xml.matchAll(pattern)].map((match) => match[1]);
}

function first(xml: string | undefined, ...path: string[]): string | undefined {
  let current = xml;
  for (const name of path) {
    if (current === undefined) return undefined;
    current = blocks(current, name)[0];
  }
  return current;
}

function value(xml: string | undefined, ...path: string[]) {
  const found = first(xml, ...path);
  return found === undefined ? null : decodeEntities(found.replace(/<[^>]+>/g, "")) || null;
}

function attribute(xml: string, name: string, attr: string) {
  const match = new RegExp(`<(?:[\\w.-]+:)?${name}\\s[^>]*\\b${attr}="([^"]*)"`).exec(xml);
  return match ? match[1] : null;
}

function cents(text: string | null) {
  if (!text) return null;
  const number = Number(text.replace(/\s/g, ""));
  return Number.isFinite(number) ? Math.round(number * 100) : null;
}

function isoDate(text: string | null) {
  if (!text) return null;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return iso ? iso[1] : null;
}

function finish(invoice: Omit<EInvoice, "payableCents"> & { payableCents: number | null }): EInvoice {
  if (invoice.payableCents === null || invoice.payableCents <= 0) throw new Error("In der E-Rechnung steht kein zu zahlender Betrag.");
  if (invoice.currency && invoice.currency !== "EUR") throw new Error(`Die E-Rechnung ist in ${invoice.currency}, nicht in Euro.`);
  return { ...invoice, payableCents: invoice.payableCents, items: invoice.items.filter(Boolean).slice(0, 20) };
}

/** Liest eine E-Rechnung im XML-Format (UBL oder CII). */
export function parseEInvoiceXml(xml: string): EInvoice {
  if (xml.length > MAX_XML_BYTES) throw new Error("Die E-Rechnung ist zu groß.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Die Datei enthält nicht erlaubte XML-Angaben.");
  if (/<(?:[\w.-]+:)?CrossIndustryInvoice[\s>]/.test(xml)) {
    const agreement = first(xml, "ApplicableHeaderTradeAgreement");
    const settlement = first(xml, "ApplicableHeaderTradeSettlement");
    const summation = first(settlement, "SpecifiedTradeSettlementHeaderMonetarySummation");
    return finish({
      format: "CII",
      number: value(xml, "ExchangedDocument", "ID"),
      issueDate: isoDate(value(xml, "ExchangedDocument", "IssueDateTime", "DateTimeString")),
      sellerName: value(agreement, "SellerTradeParty", "Name"),
      payableCents: cents(value(summation, "DuePayableAmount")) ?? cents(value(summation, "GrandTotalAmount")),
      currency: value(settlement, "InvoiceCurrencyCode"),
      items: blocks(xml, "IncludedSupplyChainTradeLineItem").map((line) => value(line, "SpecifiedTradeProduct", "Name") ?? ""),
    });
  }
  if (/<(?:[\w.-]+:)?CrossIndustryDocument[\s>]/.test(xml)) {
    // ZUGFeRD 1.0 (ältere Rechnungen, z. B. aus Shops und Warenwirtschaft)
    const agreement = first(xml, "ApplicableSupplyChainTradeAgreement");
    const settlement = first(xml, "ApplicableSupplyChainTradeSettlement");
    const summation = first(settlement, "SpecifiedTradeSettlementMonetarySummation");
    return finish({
      format: "CII",
      number: value(xml, "HeaderExchangedDocument", "ID"),
      issueDate: isoDate(value(xml, "HeaderExchangedDocument", "IssueDateTime", "DateTimeString")),
      sellerName: value(agreement, "SellerTradeParty", "Name"),
      payableCents: cents(value(summation, "DuePayableAmount")) ?? cents(value(summation, "GrandTotalAmount")),
      currency: value(settlement, "InvoiceCurrencyCode"),
      items: blocks(xml, "IncludedSupplyChainTradeLineItem").map((line) => value(line, "SpecifiedTradeProduct", "Name") ?? ""),
    });
  }
  if (/<(?:[\w.-]+:)?(?:Invoice|CreditNote)[\s>]/.test(xml) && /urn:oasis:names:specification:ubl/.test(xml)) {
    if (/<(?:[\w.-]+:)?CreditNote[\s>]/.test(xml)) throw new Error("Gutschriften bitte von Hand als Ausgabe korrigieren.");
    const seller = first(xml, "AccountingSupplierParty", "Party");
    const total = first(xml, "LegalMonetaryTotal");
    // Kopfdaten stehen vor den Positionen; so greifen ID und Datum nicht versehentlich auf eine Position zu.
    const head = xml.split(/<(?:[\w.-]+:)?(?:InvoiceLine|AccountingSupplierParty)[\s>]/)[0];
    return finish({
      format: "UBL",
      number: value(head, "ID"),
      issueDate: isoDate(value(head, "IssueDate")),
      sellerName: value(seller, "PartyName", "Name") ?? value(seller, "PartyLegalEntity", "RegistrationName"),
      payableCents: cents(value(total, "PayableAmount")) ?? cents(value(total, "TaxInclusiveAmount")),
      currency: value(head, "DocumentCurrencyCode") ?? (total ? attribute(total, "PayableAmount", "currencyID") : null),
      items: blocks(xml, "InvoiceLine").map((line) => value(line, "Item", "Name") ?? ""),
    });
  }
  throw new Error("Keine E-Rechnung erkannt. Erwartet wird XRechnung oder ZUGFeRD.");
}

/** Sucht in einer PDF-Datei (ZUGFeRD/Factur-X) die eingebettete Rechnungs-XML. */
export function extractXmlFromPdf(pdf: Buffer): string | null {
  const raw = pdf.toString("latin1");
  const streamPattern = /(?<!end)stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(raw))) {
    const start = match.index + match[0].length;
    const dictionary = raw.slice(Math.max(0, match.index - 600), match.index);
    const ownDictionary = dictionary.slice(dictionary.lastIndexOf("<<"));
    // Direkt angegebene Länge bevorzugen, weil komprimierte Daten zufällig „endstream“ enthalten können.
    const length = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(ownDictionary);
    const declaredEnd = length ? start + Number(length[1]) : -1;
    const end = declaredEnd > start && declaredEnd <= raw.length && /^\s*endstream/.test(raw.slice(declaredEnd, declaredEnd + 20)) ? declaredEnd : raw.indexOf("endstream", start);
    if (end < 0) break;
    const body = pdf.subarray(start, end);
    let content: Buffer | null = null;
    if (/\/FlateDecode/.test(ownDictionary)) {
      try { content = inflateSync(body); } catch { content = null; }
    } else {
      content = body;
    }
    if (content && content.length < MAX_XML_BYTES) {
      const text = content.toString("utf8");
      // Nur echte Rechnungs-Wurzelelemente zählen; die XMP-Metadaten der PDF nennen ZUGFeRD nur.
      const root = /<(?:[\w.-]+:)?(CrossIndustryInvoice|CrossIndustryDocument|Invoice)[\s>]/.exec(text);
      if (root && (root[1] !== "Invoice" || /urn:oasis:names:specification:ubl/.test(text))) return text.slice(text.indexOf("<"));
    }
    streamPattern.lastIndex = end;
  }
  return null;
}

/** Erkennt XML oder PDF und liefert die gelesene Rechnung. */
export function readEInvoice(data: Buffer): EInvoice {
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") {
    const xml = extractXmlFromPdf(data);
    if (!xml) throw new Error("Dieses PDF enthält keine E-Rechnung (ZUGFeRD). Bitte als normale Ausgabe mit Beleg erfassen.");
    return parseEInvoiceXml(xml);
  }
  return parseEInvoiceXml(data.toString("utf8").replace(/^\uFEFF/, ""));
}

export type MailAttachment = { fileName: string; mimeType: string; data: Buffer };

function headerValue(headers: string, name: string) {
  const unfolded = headers.replace(/\r?\n[ \t]+/g, " ");
  const match = new RegExp(`^${name}:\\s*(.*)$`, "im").exec(unfolded);
  return match ? match[1].trim() : "";
}

function parameter(header: string, name: string) {
  const extended = new RegExp(`\\b${name}\\*(?:0\\*)?=([^;]+)`, "i").exec(header);
  if (extended) {
    const parts = extended[1].trim().replace(/^"|"$/g, "").split("'");
    try { return decodeURIComponent(parts[parts.length - 1]); } catch { return parts[parts.length - 1]; }
  }
  const plain = new RegExp(`\\b${name}=("([^"]*)"|[^;\\s]+)`, "i").exec(header);
  return plain ? (plain[2] ?? plain[1]) : "";
}

/** Dekodiert MIME-Wörter wie =?UTF-8?B?...?= in Dateinamen. */
function decodeWords(value: string) {
  return value.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, _charset: string, encoding: string, text: string) =>
    encoding.toUpperCase() === "B" ? Buffer.from(text, "base64").toString("utf8") : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (__, hex: string) => String.fromCharCode(parseInt(hex, 16))), "latin1").toString("utf8"));
}

function decodeBody(body: string, encoding: string) {
  const kind = encoding.toLowerCase();
  if (kind === "base64") return Buffer.from(body.replace(/\s+/g, ""), "base64");
  if (kind === "quoted-printable") {
    const softBreaks = body.replace(/=\r?\n/g, "");
    return Buffer.from(softBreaks.replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), "latin1");
  }
  return Buffer.from(body, "latin1");
}

/** Holt PDF- und XML-Anhänge aus einer gespeicherten E-Mail (.eml, z. B. aus Apple Mail gezogen). */
export function extractMailAttachments(raw: Buffer, depth = 0): MailAttachment[] {
  if (depth > 5) return [];
  const text = raw.toString("latin1");
  const split = text.search(/\r?\n\r?\n/);
  if (split < 0) return [];
  const headers = text.slice(0, split);
  const body = text.slice(split).replace(/^\r?\n\r?\n/, "");
  const contentType = headerValue(headers, "Content-Type") || "text/plain";
  const mimeType = contentType.split(";")[0].trim().toLowerCase();
  if (mimeType.startsWith("multipart/")) {
    const boundary = parameter(contentType, "boundary");
    if (!boundary) return [];
    const parts = body.split(`--${boundary}`).slice(1);
    return parts.filter((part) => !part.startsWith("--")).flatMap((part) => extractMailAttachments(Buffer.from(part.replace(/^\r?\n/, ""), "latin1"), depth + 1));
  }
  if (mimeType === "message/rfc822") return extractMailAttachments(decodeBody(body, headerValue(headers, "Content-Transfer-Encoding")), depth + 1);
  const fileName = decodeWords(parameter(headerValue(headers, "Content-Disposition"), "filename") || parameter(contentType, "name"));
  const lowerName = fileName.toLowerCase();
  const isPdf = mimeType === "application/pdf" || lowerName.endsWith(".pdf");
  const isXml = mimeType === "application/xml" || mimeType === "text/xml" || lowerName.endsWith(".xml");
  if (!isPdf && !isXml) return [];
  return [{ fileName: fileName || (isPdf ? "rechnung.pdf" : "rechnung.xml"), mimeType: isPdf ? "application/pdf" : "application/xml", data: decodeBody(body, headerValue(headers, "Content-Transfer-Encoding")) }];
}
