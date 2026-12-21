"use server";
// Musikschule Phase 5: Server-Aktionen für Ausgaben und Fahrtenbuch.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, date, optional, run, text } from "@/musikschule/form-helpers";
import { addSuggestedTrips, deleteExpense, deleteTrip, saveExpense, saveTrip, type ReceiptInput } from "@/musikschule/steuer-service";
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

export async function saveExpenseAction(formData: FormData) {
  const id = text(formData, "id") || undefined;
  await run(back(formData, "ausgaben"), id ? "Ausgabe gespeichert." : "Ausgabe erfasst.", async () => saveExpense(getDb(), await programId(), {
    date: date(formData, "date"), amountCents: parseEuroToCents(text(formData, "amount")), category: text(formData, "category"), description: text(formData, "description"),
    vendor: optional(formData, "vendor"), paymentMethod: text(formData, "paymentMethod"), notes: optional(formData, "notes"),
  }, await receipt(formData), await actor("MANAGE_FINANCIALS"), id));
}

export async function deleteExpenseAction(formData: FormData) {
  await run(back(formData, "ausgaben"), "Ausgabe gelöscht.", async () => deleteExpense(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_FINANCIALS")));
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
