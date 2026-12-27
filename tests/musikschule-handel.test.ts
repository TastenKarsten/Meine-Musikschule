// Musikschule: Tests für Verkäufe und den Import von E-Rechnungen. Alle Firmen, Nummern und Beträge sind erfunden.
import { deflateSync } from "node:zlib";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { extractMailAttachments, parseEInvoiceXml, readEInvoice } from "@/musikschule/e-rechnung";
import { buildTaxExport, deleteSale, importEInvoices, saveExpense, saveSale, yearReport } from "@/musikschule/steuer-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const PROGRAMM = "ms-test-handel";
const ACTOR = "test-director";
const JAHR = 2035;

beforeAll(async () => {
  await db.program.upsert({ where: { id: PROGRAMM }, create: { id: PROGRAMM, name: "Test-Musikschule Handel" }, update: {} });
});

const UBL = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>RE-${JAHR}-0042</cbc:ID>
  <cbc:IssueDate>${JAHR}-03-04</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyName><cbc:Name>Notenversand Beispiel &amp; Co.</cbc:Name></cac:PartyName></cac:Party></cac:AccountingSupplierParty>
  <cac:LegalMonetaryTotal><cbc:TaxInclusiveAmount currencyID="EUR">59.80</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">59.80</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cac:Item><cbc:Name>Klavierschule Band 1</cbc:Name></cac:Item></cac:InvoiceLine>
  <cac:InvoiceLine><cbc:ID>2</cbc:ID><cac:Item><cbc:Name>Gitarrensaiten Satz</cbc:Name></cac:Item></cac:InvoiceLine>
</ubl:Invoice>`;

const CII = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument><ram:ID>MH-7781</ram:ID><ram:IssueDateTime><udt:DateTimeString format="102">${JAHR}0512</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem><ram:SpecifiedTradeProduct><ram:Name>Notenständer</ram:Name></ram:SpecifiedTradeProduct></ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Musikhaus Testdorf GmbH</ram:Name></ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>Musikschule Test</ram:Name></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:GrandTotalAmount>34.90</ram:GrandTotalAmount><ram:DuePayableAmount>34.90</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

function zugferdPdf(xml: string) {
  const packed = deflateSync(Buffer.from(xml, "utf8"));
  return Buffer.concat([
    Buffer.from("%PDF-1.7\n1 0 obj\n<< /Length 12 >>\nstream\nBT (Hallo) ET\nendstream\nendobj\n", "latin1"),
    Buffer.from(`2 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, "latin1"),
    packed,
    Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
  ]);
}

function mail(attachments: Array<{ name: string; type: string; data: Buffer }>) {
  const boundary = "----=_Teil_123";
  return Buffer.from([
    "From: rechnung@example.invalid", "To: test@example.invalid", "Subject: Ihre Rechnung", "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
    `--${boundary}`, "Content-Type: text/plain; charset=utf-8", "", "Anbei die Rechnung.", "",
    ...attachments.flatMap((file) => [`--${boundary}`, `Content-Type: ${file.type}; name="${file.name}"`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${file.name}"`, "", file.data.toString("base64").replace(/.{76}/g, "$&\r\n"), ""]),
    `--${boundary}--`, "",
  ].join("\r\n"), "latin1");
}

describe("Musikschule: E-Rechnungen lesen", () => {
  it("liest XRechnung (UBL) und ZUGFeRD (CII)", () => {
    expect(parseEInvoiceXml(UBL)).toEqual({ format: "UBL", number: `RE-${JAHR}-0042`, issueDate: `${JAHR}-03-04`, sellerName: "Notenversand Beispiel & Co.", payableCents: 5980, currency: "EUR", items: ["Klavierschule Band 1", "Gitarrensaiten Satz"] });
    expect(parseEInvoiceXml(CII)).toMatchObject({ format: "CII", number: "MH-7781", issueDate: `${JAHR}-05-12`, sellerName: "Musikhaus Testdorf GmbH", payableCents: 3490, items: ["Notenständer"] });
    const zugferd1 = `<rsm:CrossIndustryDocument xmlns:rsm="urn:ferd:CrossIndustryDocument:invoice:1p0" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:12" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:15">
      <rsm:HeaderExchangedDocument><ram:ID>Z1-9</ram:ID><ram:IssueDateTime><udt:DateTimeString format="102">${JAHR}0102</udt:DateTimeString></ram:IssueDateTime></rsm:HeaderExchangedDocument>
      <rsm:SpecifiedSupplyChainTradeTransaction><ram:ApplicableSupplyChainTradeAgreement><ram:SellerTradeParty><ram:Name>Saitenladen Test</ram:Name></ram:SellerTradeParty></ram:ApplicableSupplyChainTradeAgreement>
      <ram:ApplicableSupplyChainTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementMonetarySummation><ram:DuePayableAmount>9.50</ram:DuePayableAmount></ram:SpecifiedTradeSettlementMonetarySummation></ram:ApplicableSupplyChainTradeSettlement></rsm:SpecifiedSupplyChainTradeTransaction>
    </rsm:CrossIndustryDocument>`;
    expect(parseEInvoiceXml(zugferd1)).toMatchObject({ number: "Z1-9", issueDate: `${JAHR}-01-02`, sellerName: "Saitenladen Test", payableCents: 950 });
    expect(() => parseEInvoiceXml("<html><body>keine Rechnung</body></html>")).toThrow(/Keine E-Rechnung/);
    expect(() => parseEInvoiceXml(`<!DOCTYPE x [<!ENTITY a "b">]>${UBL}`)).toThrow(/nicht erlaubte/);
    expect(() => parseEInvoiceXml(UBL.replace("<cbc:DocumentCurrencyCode>EUR", "<cbc:DocumentCurrencyCode>USD"))).toThrow(/USD/);
  });

  it("findet die XML in einer ZUGFeRD-PDF und Anhänge in einer E-Mail", () => {
    expect(readEInvoice(zugferdPdf(CII)).sellerName).toBe("Musikhaus Testdorf GmbH");
    expect(() => readEInvoice(Buffer.from("%PDF-1.7\n%%EOF", "latin1"))).toThrow(/keine E-Rechnung/);
    const anhaenge = extractMailAttachments(mail([{ name: "rechnung.pdf", type: "application/pdf", data: zugferdPdf(CII) }, { name: "xrechnung.xml", type: "application/xml", data: Buffer.from(UBL) }]));
    expect(anhaenge.map((file) => [file.fileName, file.mimeType])).toEqual([["rechnung.pdf", "application/pdf"], ["xrechnung.xml", "application/xml"]]);
    expect(readEInvoice(anhaenge[1].data).number).toBe(`RE-${JAHR}-0042`);
  });
});

describe("Musikschule: Käufe und Verkäufe", () => {
  it("importiert E-Rechnungen aus E-Mails als Käufe mit Beleg und erkennt doppelte", async () => {
    const eml = { fileName: "Ihre Rechnung.eml", mimeType: "message/rfc822", data: mail([{ name: "rechnung.pdf", type: "application/pdf", data: zugferdPdf(CII) }]) };
    const xml = { fileName: "xrechnung.xml", mimeType: "text/xml", data: Buffer.from(UBL) };
    await expect(importEInvoices(db, PROGRAMM, [xml], "GIBTS_NICHT", ACTOR)).rejects.toThrow(/Kategorie/);
    const ergebnis = await importEInvoices(db, PROGRAMM, [eml, xml], "WAREN", ACTOR);
    expect(ergebnis.map((result) => result.ok)).toEqual([true, true]);
    const kaeufe = await db.msExpense.findMany({ where: { programId: PROGRAMM }, include: { receipt: true }, orderBy: { date: "asc" } });
    expect(kaeufe.map((kauf) => [kauf.vendor, kauf.amountCents, kauf.category, kauf.receipt?.mimeType])).toEqual([
      ["Notenversand Beispiel & Co.", 5980, "WAREN", "application/xml"],
      ["Musikhaus Testdorf GmbH", 3490, "WAREN", "application/pdf"],
    ]);
    expect(kaeufe[0].description).toBe("Klavierschule Band 1, Gitarrensaiten Satz");
    const nochmal = await importEInvoices(db, PROGRAMM, [xml], "WAREN", ACTOR);
    expect(nochmal).toEqual([expect.objectContaining({ ok: false, error: expect.stringMatching(/schon erfasst/) })]);
  });

  it("erfasst Verkäufe als Einnahmen und trennt Waren von gebrauchten Instrumenten", async () => {
    await expect(saveSale(db, PROGRAMM, { date: new Date(`${JAHR}-06-01T12:00:00`), amountCents: 0, kind: "WARE", description: "x" }, ACTOR)).rejects.toThrow(/Betrag/);
    await expect(saveSale(db, PROGRAMM, { date: new Date(`${JAHR}-06-01T12:00:00`), amountCents: 100, kind: "SONST", description: "x" }, ACTOR)).rejects.toThrow(/Art/);
    await saveSale(db, PROGRAMM, { date: new Date(`${JAHR}-06-01T12:00:00`), amountCents: 1250, kind: "WARE", description: "Klavierschule Band 1", buyer: "Familie Beispiel" }, ACTOR);
    await saveSale(db, PROGRAMM, { date: new Date(`${JAHR}-07-01T12:00:00`), amountCents: 30000, kind: "ANLAGE", description: "Altes Keyboard" }, ACTOR);
    const weg = await saveSale(db, PROGRAMM, { date: new Date(`${JAHR}-07-02T12:00:00`), amountCents: 500, kind: "WARE", description: "Fehlbuchung" }, ACTOR);
    await deleteSale(db, PROGRAMM, weg.id, ACTOR);
    await saveExpense(db, PROGRAMM, { date: new Date(`${JAHR}-08-01T12:00:00`), amountCents: 1000, category: "BUERO", description: "Porto" }, null, ACTOR);

    const bericht = await yearReport(db, PROGRAMM, JAHR);
    expect(bericht.salesCents).toBe(31250);
    expect(bericht.goodsSalesCents).toBe(1250);
    expect(bericht.assetSalesCents).toBe(30000);
    expect(bericht.incomeCents).toBe(31250);
    expect(bericht.smallBusinessTurnoverCents).toBe(1250);
    // Käufe aus dem Import zählen genau einmal als Ausgaben.
    expect(bericht.deductibleExpenseCents).toBe(5980 + 3490 + 1000);
    expect(bericht.resultCents).toBe(31250 - 10470);

    const zip = await JSZip.loadAsync(await buildTaxExport(db, PROGRAMM, JAHR));
    const verkaeufe = await zip.file(`verkaeufe-${JAHR}.csv`)!.async("string");
    expect(verkaeufe).toContain("Klavierschule Band 1");
    expect(verkaeufe).toContain("300,00");
    const uebersicht = await zip.file(`euer-uebersicht-${JAHR}.csv`)!.async("string");
    expect(uebersicht).toContain("davon Warenverkauf (Kleinunternehmer § 19 UStG);12,50");
    expect(uebersicht).toContain("Betriebseinnahmen gesamt (Kleinunternehmer, ohne Umsatzsteuer);312,50");
    expect(namesOf(zip).filter((name) => name.startsWith("belege/") && !name.endsWith("/"))).toHaveLength(2);
  });
});

function namesOf(zip: JSZip) {
  return Object.keys(zip.files);
}
