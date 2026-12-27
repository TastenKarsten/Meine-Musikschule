"use server";
// Musikschule Phase 5: Server-Aktionen für Ausgaben und Fahrtenbuch.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, date, optional, run, text } from "@/musikschule/form-helpers";
import { parseTripCsv } from "@/musikschule/fahrtenbuch-import";
import { addSuggestedTrips, deleteExpense, importEInvoices, importTrips, deleteSale, deleteTrip, saveExpense, saveSale, saveTrip, type ReceiptInput } from "@/musikschule/steuer-service";
import { isDayKey, parseEuroToCents } from "@/musikschule/unterricht";

async function programId() {
  return (await getProgram(getDb())).id;
}

function back(formData: FormData, tab: string) {
  const year = text(formData, "jahr");
  return `/steuer?bereich=${tab}${/^\d{4}$/.test(year) ? `&jahr=${year}` : ""}`;
}

async function receipt(formData: FormData): Promise<ReceiptInput | null> {
  const file = formData.get("receipt");
  if (!(file instanceof File) || !file.size) return null;
  return { fileName: file.name, mimeType: file.type, data: Buffer.from(await file.arrayBuffer()) };
}

/** Käufe werden auch im Reiter „Käufe & Verkäufe“ erfasst; danach dorthin zurück. */
function expenseTab(formData: FormData) {
  return text(formData, "bereich") === "handel" ? "handel" : "ausgaben";
}

export async function saveExpenseAction(formData: FormData) {
  const id = text(formData, "id") || undefined;
  await run(back(formData, expenseTab(formData)), id ? "Ausgabe gespeichert." : "Ausgabe erfasst.", async () => saveExpense(getDb(), await programId(), {
    date: date(formData, "date"), amountCents: parseEuroToCents(text(formData, "amount")), category: text(formData, "category"), description: text(formData, "description"),
    vendor: optional(formData, "vendor"), paymentMethod: text(formData, "paymentMethod"), notes: optional(formData, "notes"),
  }, await receipt(formData), await actor("MANAGE_FINANCIALS"), id));
}

export async function deleteExpenseAction(formData: FormData) {
  await run(back(formData, expenseTab(formData)), "Ausgabe gelöscht.", async () => deleteExpense(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_FINANCIALS")));
}

export async function importEInvoicesAction(formData: FormData) {
  let summary = "";
  await run(back(formData, "handel"), "", async () => {
    const files: ReceiptInput[] = [];
    for (const entry of formData.getAll("files")) {
      if (entry instanceof File && entry.size) files.push({ fileName: entry.name, mimeType: entry.type, data: Buffer.from(await entry.arrayBuffer()) });
    }
    const results = await importEInvoices(getDb(), await programId(), files, text(formData, "category"), await actor("MANAGE_FINANCIALS"));
    const imported = results.filter((result) => result.ok);
    const failed = results.filter((result) => !result.ok);
    if (!imported.length) throw new Error(failed.map((result) => `${result.fileName}: ${result.error}`).join(" ") || "Keine E-Rechnung gefunden.");
    summary = `${imported.length === 1 ? "1 E-Rechnung" : `${imported.length} E-Rechnungen`} übernommen. Bitte Kategorie und Zahlungsdatum prüfen.${failed.length ? ` Nicht übernommen: ${failed.map((result) => `${result.fileName} (${result.error})`).join(", ")}` : ""}`;
  }, () => summary);
}

export async function saveSaleAction(formData: FormData) {
  const id = text(formData, "id") || undefined;
  await run(back(formData, "handel"), id ? "Verkauf gespeichert." : "Verkauf erfasst.", async () => saveSale(getDb(), await programId(), {
    date: date(formData, "date"), amountCents: parseEuroToCents(text(formData, "amount")), kind: text(formData, "kind"), description: text(formData, "description"),
    buyer: optional(formData, "buyer"), paymentMethod: text(formData, "paymentMethod"), notes: optional(formData, "notes"),
  }, await actor("MANAGE_FINANCIALS"), id));
}

export async function deleteSaleAction(formData: FormData) {
  await run(back(formData, "handel"), "Verkauf gelöscht.", async () => deleteSale(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_FINANCIALS")));
}

function km(formData: FormData) {
  const value = text(formData, "distanceKm").replace(",", ".");
  return value ? Number(value) : null;
}

export async function saveTripAction(formData: FormData) {
  const id = text(formData, "id") || undefined;
  await run(back(formData, "fahrten"), id ? "Fahrt gespeichert." : "Fahrt eingetragen.", async () => saveTrip(getDb(), await programId(), {
    date: date(formData, "date"), purpose: text(formData, "purpose"), route: text(formData, "route"), distanceKm: km(formData), locationId: optional(formData, "locationId"), notes: optional(formData, "notes"),
  }, await actor("MANAGE_FINANCIALS"), id));
}

export async function deleteTripAction(formData: FormData) {
  await run(back(formData, "fahrten"), "Fahrt gelöscht.", async () => deleteTrip(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_FINANCIALS")));
}

export async function addSuggestedTripsAction(formData: FormData) {
  let count = 0;
  await run(back(formData, "fahrten"), "", async () => {
    const from = text(formData, "from");
    const to = text(formData, "to");
    if (!isDayKey(from) || !isDayKey(to) || from > to) throw new Error("Gültigen Zeitraum wählen.");
    count = await addSuggestedTrips(getDb(), await programId(), from, to, await actor("MANAGE_FINANCIALS"));
  }, () => count ? `${count} Fahrten aus dem Stundenplan übernommen.` : "Keine neuen Fahrten im Stundenplan gefunden.");
}

export async function importTripsAction(formData: FormData) {
  let summary = "";
  await run(back(formData, "fahrten"), "", async () => {
    const file = formData.get("file");
    if (!(file instanceof File) || !file.size) throw new Error("CSV-Datei mit Fahrten auswählen.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Die Datei ist größer als 5 MB.");
    const parsed = parseTripCsv(new Uint8Array(await file.arrayBuffer()));
    const result = await importTrips(getDb(), await programId(), parsed.rows, await actor("MANAGE_FINANCIALS"));
    const parts = [`${result.added === 1 ? "1 Fahrt" : `${result.added} Fahrten`} übernommen.`];
    if (result.duplicates) parts.push(`${result.duplicates === 1 ? "1 war" : `${result.duplicates} waren`} schon im Fahrtenbuch.`);
    if (parsed.skipped.length) parts.push(`${parsed.skipped.length === 1 ? "1 Zeile" : `${parsed.skipped.length} Zeilen`} ausgelassen (${[...new Set(parsed.skipped.map((entry) => entry.reason))].join(", ")}).`);
    summary = parts.join(" ");
  }, () => summary);
}
