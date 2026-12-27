// Musikschule Phase 5: Ausgaben mit Belegen, Fahrtenbuch, EÜR-Übersicht und Export für WISO Steuer.
// Alle Änderungen werden protokolliert. Die App ersetzt keine Steuerberatung.
import { createHash, randomUUID } from "node:crypto";
import JSZip from "jszip";
import type { createPrismaClient } from "@/lib/db";
import { TAX_NOTES } from "@/musikschule/abrechnung";
import { EXPENSE_CATEGORIES, KM_RATE_CENTS, MAX_RECEIPT_BYTES, RECEIPT_TYPES, SALE_KINDS, centsToCsv, csvRow, splitByTaxRule, tripCostCents } from "@/musikschule/steuer";
import { extractMailAttachments, readEInvoice, type EInvoice } from "@/musikschule/e-rechnung";
import type { TripImportRow } from "@/musikschule/fahrtenbuch-import";
import { loadSchedule } from "@/musikschule/unterricht-service";
import { dayKey } from "@/musikschule/unterricht";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

export const PAYMENT_KINDS = { TRANSFER: "Überweisung / Lastschrift", CARD: "Karte", CASH: "Bar", PAYPAL: "PayPal" } as const;

function clean(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function audit(tx: Pick<DatabaseClient, "auditLog">, programId: string, actor: string, action: string, entityType: string, entityId: string, changeSummary: string) {
  return tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action, entityType, entityId, changeSummary } });
}

function validDate(date: Date | null) {
  if (!date || Number.isNaN(date.getTime())) throw new Error("Gültiges Datum angeben.");
  return date;
}

// ---------- Ausgaben ----------

export type ExpenseInput = { date: Date | null; amountCents: number | null; category: string; description: string; vendor?: string | null; paymentMethod?: string; notes?: string | null };
export type ReceiptInput = { fileName: string; mimeType: string; data: Buffer };

function receiptData(receipt: ReceiptInput) {
  const mimeType = receipt.mimeType === "image/jpg" ? "image/jpeg" : receipt.mimeType === "text/xml" ? "application/xml" : receipt.mimeType;
  if (!RECEIPT_TYPES[mimeType]) throw new Error("Beleg als Foto (JPG, PNG, HEIC), PDF oder E-Rechnung (XML) hochladen.");
  if (!receipt.data.length) throw new Error("Die Belegdatei ist leer.");
  if (receipt.data.length > MAX_RECEIPT_BYTES) throw new Error("Der Beleg ist größer als 10 MB.");
  const fileName = receipt.fileName.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || `beleg${RECEIPT_TYPES[mimeType]}`;
  return { fileName, mimeType, byteSize: receipt.data.length, sha256: createHash("sha256").update(receipt.data).digest("hex"), data: new Uint8Array(receipt.data) };
}

export async function saveExpense(db: DatabaseClient, programId: string, input: ExpenseInput, receipt: ReceiptInput | null, actor: string, id?: string) {
  const date = validDate(input.date);
  if (input.amountCents === null || !Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error("Betrag größer als 0 € angeben.");
  if (!Object.prototype.hasOwnProperty.call(EXPENSE_CATEGORIES, input.category)) throw new Error("Gültige Kategorie wählen.");
  const description = input.description.trim();
  if (!description) throw new Error("Beschreibung angeben, z. B. „Notenheft Klavierschule Band 2“.");
  const paymentMethod = input.paymentMethod && Object.prototype.hasOwnProperty.call(PAYMENT_KINDS, input.paymentMethod) ? input.paymentMethod : "TRANSFER";
  const file = receipt ? receiptData(receipt) : null;
  const data = { date, amountCents: input.amountCents, category: input.category, description, vendor: clean(input.vendor), paymentMethod, notes: clean(input.notes) };
  return db.$transaction(async (tx) => {
    let expenseId = id;
    if (id) {
      const existing = await tx.msExpense.findUnique({ where: { id } });
      if (!existing || existing.programId !== programId) throw new Error("Ausgabe nicht gefunden.");
      await tx.msExpense.update({ where: { id }, data });
      await audit(tx, programId, actor, "UPDATE", "MsExpense", id, "Ausgabe geändert");
    } else {
      expenseId = randomUUID();
      await tx.msExpense.create({ data: { id: expenseId, programId, createdBy: actor, ...data } });
      await audit(tx, programId, actor, "CREATE", "MsExpense", expenseId, "Ausgabe erfasst");
    }
    if (file) {
      await tx.msReceipt.upsert({ where: { expenseId: expenseId! }, create: { id: randomUUID(), expenseId: expenseId!, ...file }, update: file });
      await audit(tx, programId, actor, "ATTACH", "MsReceipt", expenseId!, `Beleg gespeichert (${file.fileName})`);
    }
    return tx.msExpense.findUniqueOrThrow({ where: { id: expenseId! }, include: { receipt: { select: { id: true, fileName: true } } } });
  });
}

export async function deleteExpense(db: DatabaseClient, programId: string, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msExpense.findUnique({ where: { id } });
    if (!existing || existing.programId !== programId) throw new Error("Ausgabe nicht gefunden.");
    await tx.msExpense.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", "MsExpense", id, "Ausgabe gelöscht");
  });
}

// ---------- E-Rechnungen ----------

export type EInvoiceImportResult = { fileName: string; ok: true; invoice: EInvoice; expenseId: string } | { fileName: string; ok: false; error: string };

function eInvoiceMarker(invoice: EInvoice) {
  return `E-Rechnung Nr. ${invoice.number ?? "ohne Nummer"}`;
}

/**
 * Liest E-Rechnungen (XRechnung, ZUGFeRD) aus hochgeladenen Dateien oder gespeicherten E-Mails (.eml)
 * und legt je Rechnung einen Kauf mit der Originaldatei als Beleg an. Doppelte Rechnungen werden übersprungen.
 */
export async function importEInvoices(db: DatabaseClient, programId: string, files: ReceiptInput[], category: string, actor: string): Promise<EInvoiceImportResult[]> {
  if (!Object.prototype.hasOwnProperty.call(EXPENSE_CATEGORIES, category)) throw new Error("Gültige Kategorie wählen.");
  if (!files.length) throw new Error("E-Rechnung oder E-Mail auswählen.");
  const candidates: ReceiptInput[] = [];
  const results: EInvoiceImportResult[] = [];
  for (const file of files) {
    if (file.fileName.toLowerCase().endsWith(".eml") || file.mimeType === "message/rfc822") {
      const attachments = extractMailAttachments(file.data);
      if (!attachments.length) results.push({ fileName: file.fileName, ok: false, error: "In der E-Mail ist keine PDF- oder XML-Rechnung angehängt." });
      candidates.push(...attachments);
    } else {
      const isPdf = file.data.subarray(0, 5).toString("latin1") === "%PDF-";
      candidates.push({ ...file, mimeType: isPdf ? "application/pdf" : "application/xml" });
    }
  }
  // Bei ZUGFeRD hängen oft PDF und XML derselben Rechnung an. Die PDF ist der lesbarere Beleg.
  candidates.sort((a, b) => (a.mimeType === "application/pdf" ? 0 : 1) - (b.mimeType === "application/pdf" ? 0 : 1));
  const seen = new Set<string>();
  for (const file of candidates) {
    let invoice: EInvoice;
    try { invoice = readEInvoice(file.data); } catch (error) {
      results.push({ fileName: file.fileName, ok: false, error: error instanceof Error ? error.message : "Datei nicht lesbar." });
      continue;
    }
    const marker = eInvoiceMarker(invoice);
    const key = `${invoice.sellerName}|${marker}|${invoice.payableCents}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const duplicate = await db.msExpense.findFirst({ where: { programId, vendor: invoice.sellerName, amountCents: invoice.payableCents, notes: { startsWith: marker } } });
    if (duplicate) {
      results.push({ fileName: file.fileName, ok: false, error: `Rechnung ${invoice.number ?? ""} von ${invoice.sellerName ?? "unbekannt"} ist schon erfasst.` });
      continue;
    }
    const description = invoice.items.length ? invoice.items.slice(0, 3).join(", ") + (invoice.items.length > 3 ? ` und ${invoice.items.length - 3} weitere` : "") : `Rechnung ${invoice.number ?? ""}`.trim();
    const expense = await saveExpense(db, programId, {
      date: invoice.issueDate ? new Date(`${invoice.issueDate}T12:00:00`) : new Date(),
      amountCents: invoice.payableCents, category, description: description.slice(0, 200), vendor: invoice.sellerName, paymentMethod: "TRANSFER",
      notes: `${marker} (${invoice.format === "CII" ? "ZUGFeRD/XRechnung CII" : "XRechnung UBL"}), Datum ist das Rechnungsdatum`,
    }, file, actor);
    results.push({ fileName: file.fileName, ok: true, invoice, expenseId: expense.id });
  }
  return results;
}

// ---------- Verkäufe ----------

export type SaleInput = { date: Date | null; amountCents: number | null; kind: string; description: string; buyer?: string | null; paymentMethod?: string; notes?: string | null };

export async function saveSale(db: DatabaseClient, programId: string, input: SaleInput, actor: string, id?: string) {
  const date = validDate(input.date);
  if (input.amountCents === null || !Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error("Betrag größer als 0 € angeben.");
  if (!Object.prototype.hasOwnProperty.call(SALE_KINDS, input.kind)) throw new Error("Art des Verkaufs wählen.");
  const description = input.description.trim();
  if (!description) throw new Error("Angeben, was verkauft wurde, z. B. „Notenheft Klavierschule Band 1“.");
  const paymentMethod = input.paymentMethod && Object.prototype.hasOwnProperty.call(PAYMENT_KINDS, input.paymentMethod) ? input.paymentMethod : "CASH";
  const data = { date, amountCents: input.amountCents, kind: input.kind, description, buyer: clean(input.buyer), paymentMethod, notes: clean(input.notes) };
  return db.$transaction(async (tx) => {
    if (id) {
      const existing = await tx.msSale.findUnique({ where: { id } });
      if (!existing || existing.programId !== programId) throw new Error("Verkauf nicht gefunden.");
      const updated = await tx.msSale.update({ where: { id }, data });
      await audit(tx, programId, actor, "UPDATE", "MsSale", id, "Verkauf geändert");
      return updated;
    }
    const created = await tx.msSale.create({ data: { id: randomUUID(), programId, createdBy: actor, ...data } });
    await audit(tx, programId, actor, "CREATE", "MsSale", created.id, "Verkauf erfasst");
    return created;
  });
}

export async function deleteSale(db: DatabaseClient, programId: string, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msSale.findUnique({ where: { id } });
    if (!existing || existing.programId !== programId) throw new Error("Verkauf nicht gefunden.");
    await tx.msSale.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", "MsSale", id, "Verkauf gelöscht");
  });
}

// ---------- Fahrtenbuch ----------

export type TripInput = { date: Date | null; purpose: string; route: string; distanceKm: number | null; locationId?: string | null; notes?: string | null };

export async function saveTrip(db: DatabaseClient, programId: string, input: TripInput, actor: string, id?: string) {
  const date = validDate(input.date);
  const purpose = input.purpose.trim();
  if (!purpose) throw new Error("Zweck der Fahrt angeben, z. B. „Unterricht bei Familie …“.");
  const route = input.route.trim();
  if (!route) throw new Error("Strecke angeben, z. B. „Wohnung – Erfurt-Nord – Wohnung“.");
  if (input.distanceKm === null || !Number.isFinite(input.distanceKm) || input.distanceKm <= 0 || input.distanceKm > 2000) throw new Error("Gefahrene Kilometer angeben.");
  const locationId = clean(input.locationId);
  if (locationId) {
    const location = await db.msLocation.findUnique({ where: { id: locationId } });
    if (!location || location.programId !== programId) throw new Error("Unterrichtsort aus dieser Musikschule wählen.");
  }
  const data = { date, purpose, route, distanceKm: Math.round(input.distanceKm * 10) / 10, locationId, notes: clean(input.notes) };
  return db.$transaction(async (tx) => {
    if (id) {
      const existing = await tx.msTrip.findUnique({ where: { id } });
      if (!existing || existing.programId !== programId) throw new Error("Fahrt nicht gefunden.");
      const updated = await tx.msTrip.update({ where: { id }, data });
      await audit(tx, programId, actor, "UPDATE", "MsTrip", id, "Fahrt geändert");
      return updated;
    }
    const created = await tx.msTrip.create({ data: { id: randomUUID(), programId, createdBy: actor, ...data } });
    await audit(tx, programId, actor, "CREATE", "MsTrip", created.id, "Fahrt eingetragen");
    return created;
  });
}

export async function deleteTrip(db: DatabaseClient, programId: string, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msTrip.findUnique({ where: { id } });
    if (!existing || existing.programId !== programId) throw new Error("Fahrt nicht gefunden.");
    await tx.msTrip.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", "MsTrip", id, "Fahrt gelöscht");
  });
}

/** Übernimmt Fahrten aus einer importierten Datei. Fahrten mit gleichem Tag, gleichen Kilometern und gleicher Strecke werden nur einmal angelegt. */
export async function importTrips(db: DatabaseClient, programId: string, rows: TripImportRow[], actor: string) {
  if (!rows.length) return { added: 0, duplicates: 0 };
  const dates = rows.map((row) => row.date).sort();
  const existing = await db.msTrip.findMany({ where: { programId, date: { gte: new Date(`${dates[0]}T00:00:00Z`), lte: new Date(`${dates[dates.length - 1]}T23:59:59Z`) } }, select: { date: true, distanceKm: true, route: true } });
  const key = (date: string, km: number, route: string) => `${date}|${km.toFixed(1)}|${route.trim().toLowerCase()}`;
  const seen = new Set(existing.map((trip) => key(dayKey(trip.date), trip.distanceKm, trip.route)));
  const fresh = rows.filter((row) => {
    const k = key(row.date, row.distanceKm, row.route);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (fresh.length) {
    await db.$transaction(async (tx) => {
      await tx.msTrip.createMany({ data: fresh.map((row) => ({ id: randomUUID(), programId, date: new Date(`${row.date}T12:00:00`), purpose: row.purpose, route: row.route, distanceKm: row.distanceKm, notes: row.notes, source: "IMPORT", createdBy: actor })) });
      await audit(tx, programId, actor, "CREATE", "MsTrip", programId, `${fresh.length} Fahrten aus einer Datei übernommen`);
    });
  }
  return { added: fresh.length, duplicates: rows.length - fresh.length };
}

/** Kilometer und Betrag je Monat, zum Abgleich mit WISO Steuer. */
export function tripsByMonth(trips: Array<{ date: Date; distanceKm: number }>) {
  const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, count: 0, km: 0, cents: 0 }));
  for (const trip of trips) {
    const entry = months[Number(dayKey(trip.date).slice(5, 7)) - 1];
    entry.count += 1;
    entry.km = Math.round((entry.km + trip.distanceKm) * 10) / 10;
    entry.cents += tripCostCents(trip.distanceKm);
  }
  return months;
}

const TRIP_SOURCE: Record<string, string> = { MANUAL: "von Hand", SCHEDULE: "aus Stundenplan", IMPORT: "importiert" };

/** Fahrtenbuch eines Jahres als CSV (Semikolon, UTF-8 mit BOM), zum Nachweis und zum Abgleich mit WISO Steuer. */
export function tripsCsv(trips: Array<{ date: Date; purpose: string; route: string; distanceKm: number; source: string; notes: string | null }>) {
  const date = (value: Date) => dayKey(value).split("-").reverse().join(".");
  const sum = trips.reduce((total, trip) => total + trip.distanceKm, 0);
  return "\uFEFF" + [
    csvRow(["Datum", "Zweck", "Strecke", "Kilometer", `Betrag (EUR, ${centsToCsv(KM_RATE_CENTS)} je km)`, "Erfasst", "Notiz"]),
    ...trips.map((trip) => csvRow([date(trip.date), trip.purpose, trip.route, String(trip.distanceKm).replace(".", ","), centsToCsv(tripCostCents(trip.distanceKm)), TRIP_SOURCE[trip.source] ?? trip.source, trip.notes])),
    csvRow(["Summe", "", "", (Math.round(sum * 10) / 10).toString().replace(".", ","), centsToCsv(trips.reduce((total, trip) => total + tripCostCents(trip.distanceKm), 0)), "", ""]),
  ].join("\r\n");
}

export type TripSuggestion = { date: string; locationId: string; locationName: string; distanceKm: number; purpose: string; route: string };

/**
 * Vorschläge aus dem Stundenplan: je Tag und Unterrichtsort mit Entfernung eine Hin- und Rückfahrt (2 × Entfernung).
 * Bereits eingetragene Fahrten (gleicher Tag und Ort) werden ausgelassen. Ausgefallene Stunden zählen nicht.
 */
export async function suggestTrips(db: DatabaseClient, programId: string, from: string, to: string): Promise<TripSuggestion[]> {
  const [lessons, locations, existing] = await Promise.all([
    loadSchedule(db, programId, from, to),
    db.msLocation.findMany({ where: { programId } }),
    db.msTrip.findMany({ where: { programId, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T23:59:59Z`) } }, select: { date: true, locationId: true } }),
  ]);
  const byName = new Map(locations.filter((location) => location.distanceKm > 0).map((location) => [location.name, location]));
  const taken = new Set(existing.map((trip) => `${dayKey(trip.date)}|${trip.locationId}`));
  const result = new Map<string, TripSuggestion & { students: Set<string> }>();
  for (const lesson of lessons) {
    if (lesson.status !== "PLANNED" && lesson.status !== "MOVED_HERE") continue;
    const location = lesson.locationName ? byName.get(lesson.locationName) : undefined;
    if (!location) continue;
    const key = `${lesson.date}|${location.id}`;
    if (taken.has(key)) continue;
    const entry = result.get(key) ?? { date: lesson.date, locationId: location.id, locationName: location.name, distanceKm: Math.round(location.distanceKm * 20) / 10, purpose: "", route: `Wohnung – ${[location.name, location.city].filter(Boolean).join(", ")} – Wohnung`, students: new Set<string>() };
    entry.students.add(lesson.studentName);
    result.set(key, entry);
  }
  return [...result.values()].map(({ students, ...suggestion }) => ({ ...suggestion, purpose: `Unterricht: ${[...students].join(", ")}` })).sort((a, b) => a.date.localeCompare(b.date) || a.locationName.localeCompare(b.locationName));
}

export async function addSuggestedTrips(db: DatabaseClient, programId: string, from: string, to: string, actor: string) {
  const suggestions = await suggestTrips(db, programId, from, to);
  if (!suggestions.length) return 0;
  await db.$transaction(async (tx) => {
    await tx.msTrip.createMany({ data: suggestions.map((suggestion) => ({ id: randomUUID(), programId, date: new Date(`${suggestion.date}T12:00:00`), purpose: suggestion.purpose, route: suggestion.route, distanceKm: suggestion.distanceKm, locationId: suggestion.locationId, source: "SCHEDULE", createdBy: actor })) });
    await audit(tx, programId, actor, "CREATE", "MsTrip", programId, `${suggestions.length} Fahrten aus dem Stundenplan übernommen (${from} bis ${to})`);
  });
  return suggestions.length;
}

// ---------- EÜR ----------

function yearRange(year: number) {
  // Datumswerte werden mittags gespeichert; die Grenzen in UTC sind daher eindeutig.
  return { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
}

/** Einnahmen nach Zahlungseingang (Zuflussprinzip), Ausgaben nach Zahlungsdatum, Fahrten mit 0,30 € je km. */
export async function yearReport(db: DatabaseClient, programId: string, year: number) {
  const range = yearRange(year);
  const [payments, expenses, trips, sales] = await Promise.all([
    db.msPayment.findMany({ where: { date: range, invoice: { programId } }, include: { invoice: { include: { lines: { select: { totalCents: true, taxRule: true } } } } }, orderBy: { date: "asc" } }),
    db.msExpense.findMany({ where: { programId, date: range }, include: { receipt: { select: { id: true, fileName: true, mimeType: true } } }, orderBy: { date: "asc" } }),
    db.msTrip.findMany({ where: { programId, date: range }, orderBy: { date: "asc" } }),
    db.msSale.findMany({ where: { programId, date: range }, orderBy: { date: "asc" } }),
  ]);
  const incomeByRule = new Map<string, number>();
  const incomeRows = payments.map((payment) => {
    const split = splitByTaxRule(payment.amountCents, payment.invoice.lines);
    for (const [rule, cents] of split) incomeByRule.set(rule, (incomeByRule.get(rule) ?? 0) + cents);
    return { date: payment.date, number: payment.invoice.number, recipient: payment.invoice.recipientName, amountCents: payment.amountCents, method: payment.method, split };
  });
  const lessonIncomeCents = incomeRows.reduce((sum, row) => sum + row.amountCents, 0);
  // Verkäufe: Waren nach § 19 UStG (zählen zur Kleinunternehmergrenze), Anlageverkäufe getrennt (zählen nach § 19 Abs. 2 UStG nicht mit).
  const goodsSalesCents = sales.filter((sale) => sale.kind === "WARE").reduce((sum, sale) => sum + sale.amountCents, 0);
  const assetSalesCents = sales.filter((sale) => sale.kind === "ANLAGE").reduce((sum, sale) => sum + sale.amountCents, 0);
  const salesCents = goodsSalesCents + assetSalesCents;
  const incomeCents = lessonIncomeCents + salesCents;
  const byCategory = new Map<string, number>();
  for (const expense of expenses) byCategory.set(expense.category, (byCategory.get(expense.category) ?? 0) + expense.amountCents);
  const depreciableCents = byCategory.get("INSTRUMENT_AFA") ?? 0;
  const deductibleExpenseCents = expenses.reduce((sum, expense) => sum + expense.amountCents, 0) - depreciableCents;
  const tripKm = Math.round(trips.reduce((sum, trip) => sum + trip.distanceKm, 0) * 10) / 10;
  const tripCents = trips.reduce((sum, trip) => sum + tripCostCents(trip.distanceKm), 0);
  return {
    year, incomeRows, lessonIncomeCents, sales, goodsSalesCents, assetSalesCents, salesCents, incomeCents, incomeByRule, expenses, byCategory, depreciableCents, deductibleExpenseCents, trips, tripKm, tripCents,
    // Ohne Abschreibung: Anschaffungen über 800 € netto werden in WISO über das Anlageverzeichnis verteilt.
    resultCents: incomeCents - deductibleExpenseCents - tripCents,
    missingReceipts: expenses.filter((expense) => !expense.receipt).length,
    // Für die Kleinunternehmergrenze zählen Umsätze nach § 4 Nr. 21 UStG nicht mit (§ 19 Abs. 2 UStG).
    smallBusinessTurnoverCents: (incomeByRule.get("SMALL_BUSINESS_19") ?? 0) + goodsSalesCents,
  };
}

const RULE_LABEL: Record<string, string> = { EXEMPT_4_21: "steuerfrei § 4 Nr. 21 UStG", SMALL_BUSINESS_19: "Kleinunternehmer § 19 UStG" };

/** ZIP mit CSV-Dateien (Semikolon, UTF-8 mit BOM, deutsches Zahlenformat), Belegen und einer Übersicht zum Übertragen in WISO Steuer. */
export async function buildTaxExport(db: DatabaseClient, programId: string, year: number) {
  const report = await yearReport(db, programId, year);
  const zip = new JSZip();
  const bom = "\uFEFF";
  const date = (value: Date) => dayKey(value).split("-").reverse().join(".");

  zip.file(`einnahmen-${year}.csv`, bom + [
    csvRow(["Datum", "Rechnung", "Zahler", "Betrag (EUR)", "davon § 4 Nr. 21 (EUR)", "davon § 19 (EUR)", "Zahlungsart"]),
    ...report.incomeRows.map((row) => csvRow([date(row.date), row.number, row.recipient, centsToCsv(row.amountCents), centsToCsv(row.split.get("EXEMPT_4_21") ?? 0), centsToCsv(row.split.get("SMALL_BUSINESS_19") ?? 0), row.method])),
  ].join("\r\n"));

  zip.file(`verkaeufe-${year}.csv`, bom + [
    csvRow(["Datum", "Art", "Was", "Käufer", "Betrag (EUR)", "Zahlungsart", "Notiz"]),
    ...report.sales.map((sale) => csvRow([date(sale.date), SALE_KINDS[sale.kind as keyof typeof SALE_KINDS] ?? sale.kind, sale.description, sale.buyer, centsToCsv(sale.amountCents), PAYMENT_KINDS[sale.paymentMethod as keyof typeof PAYMENT_KINDS] ?? sale.paymentMethod, sale.notes])),
  ].join("\r\n"));

  const receiptNames = new Map<string, string>();
  const receipts = await db.msReceipt.findMany({ where: { expense: { programId, date: yearRange(year) } } });
  report.expenses.forEach((expense, index) => {
    if (!expense.receipt) return;
    const receipt = receipts.find((entry) => entry.expenseId === expense.id);
    if (!receipt) return;
    const name = `belege/${String(index + 1).padStart(3, "0")}_${dayKey(expense.date)}${RECEIPT_TYPES[receipt.mimeType] ?? ""}`;
    receiptNames.set(expense.id, name);
    zip.file(name, Buffer.from(receipt.data));
  });
  zip.file(`ausgaben-${year}.csv`, bom + [
    csvRow(["Nr.", "Datum", "Kategorie", "Beschreibung", "Lieferant", "Betrag (EUR)", "Zahlungsart", "Beleg"]),
    ...report.expenses.map((expense, index) => csvRow([index + 1, date(expense.date), EXPENSE_CATEGORIES[expense.category as keyof typeof EXPENSE_CATEGORIES] ?? expense.category, expense.description, expense.vendor, centsToCsv(expense.amountCents), PAYMENT_KINDS[expense.paymentMethod as keyof typeof PAYMENT_KINDS] ?? expense.paymentMethod, receiptNames.get(expense.id) ?? "fehlt"])),
  ].join("\r\n"));

  zip.file(`fahrtenbuch-${year}.csv`, tripsCsv(report.trips));

  zip.file(`euer-uebersicht-${year}.csv`, bom + [
    csvRow(["Bereich", "Posten", "Betrag (EUR)"]),
    csvRow(["Einnahmen", "Betriebseinnahmen gesamt (Kleinunternehmer, ohne Umsatzsteuer)", centsToCsv(report.incomeCents)]),
    ...[...report.incomeByRule].map(([rule, cents]) => csvRow(["Einnahmen", `davon Unterricht ${RULE_LABEL[rule] ?? rule}`, centsToCsv(cents)])),
    ...(report.goodsSalesCents ? [csvRow(["Einnahmen", "davon Warenverkauf (Kleinunternehmer § 19 UStG)", centsToCsv(report.goodsSalesCents)])] : []),
    ...(report.assetSalesCents ? [csvRow(["Einnahmen", "davon Verkauf von Anlagevermögen (gebrauchte Instrumente/Geräte)", centsToCsv(report.assetSalesCents)])] : []),
    ...[...report.byCategory].filter(([category]) => category !== "INSTRUMENT_AFA").map(([category, cents]) => csvRow(["Ausgaben", EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] ?? category, centsToCsv(cents)])),
    csvRow(["Ausgaben", `Fahrtkosten mit privatem Pkw (${String(report.tripKm).replace(".", ",")} km × ${centsToCsv(KM_RATE_CENTS)} €)`, centsToCsv(report.tripCents)]),
    csvRow(["Ergebnis", "Überschuss ohne Abschreibungen", centsToCsv(report.resultCents)]),
    ...(report.depreciableCents ? [csvRow(["Anlagevermögen", "Anschaffungen über 800 € netto (nicht im Überschuss, in WISO im Anlageverzeichnis abschreiben)", centsToCsv(report.depreciableCents)])] : []),
  ].join("\r\n"));

  zip.file("LIESMICH.txt", [
    `Steuerunterlagen ${year} – erstellt am ${date(new Date())}`,
    "",
    "Übertragung in WISO Steuer (Anlage EÜR):",
    "- Betriebseinnahmen: Summe aus euer-uebersicht als Einnahmen eines umsatzsteuerlichen Kleinunternehmers eintragen.",
    "- Ausgaben: je Kategorie den passenden Posten in WISO wählen; Einzelaufstellung in ausgaben.csv, Belege im Ordner belege.",
    `- Fahrten mit dem privaten Pkw: in WISO bei den Fahrtkosten für Fahrzeuge, die nicht zum Betriebsvermögen gehören, ${String(report.tripKm).replace(".", ",")} km eintragen (= ${centsToCsv(report.tripCents)} EUR bei ${centsToCsv(KM_RATE_CENTS)} EUR je km). Einzelnachweis: fahrtenbuch.csv.`,
    "- WISO Steuer übernimmt keine Fahrtenbuch-Datei. Es reicht die Summe der Kilometer; das Fahrtenbuch aus der App dient als Nachweis fürs Finanzamt.",
    "- Instrumente/Geräte über 800 € netto: nicht sofort abziehbar, in WISO im Anlageverzeichnis mit Abschreibung erfassen.",
    "- Verkäufe (verkaeufe.csv) sind in den Betriebseinnahmen enthalten. Beim Verkauf eines Instruments aus dem Anlageverzeichnis in WISO den Abgang buchen, damit der Restbuchwert als Ausgabe zählt.",
    "",
    `Hinweise zur Umsatzsteuer: ${TAX_NOTES.EXEMPT_4_21} ${TAX_NOTES.SMALL_BUSINESS_19}`,
    "Für die Kleinunternehmergrenze zählen Umsätze nach § 4 Nr. 21 UStG nicht mit.",
    "",
    "Diese Aufstellung ersetzt keine Steuerberatung. Bitte Zuordnung und Beträge vor der Abgabe prüfen.",
  ].join("\r\n"));

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
