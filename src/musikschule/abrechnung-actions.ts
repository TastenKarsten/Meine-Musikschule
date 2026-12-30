"use server";
// Musikschule Phase 4: Server-Aktionen für die Abrechnung.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, optional, run, text } from "@/musikschule/form-helpers";
import { decodeCsv, detectColumns, fromHeaderRow, mergeImportRows, parseCsv, readImportRows, type ImportField, type ImportRow } from "@/musikschule/abrechnung";
import { addLine, cancelInvoice, createDirectDebitBatch, createManualDraft, createReminder, deleteDraft, deleteLine, importBillingParties, issueInvoice, recordPayment, runBilling, saveInvoiceSettings, setPaymentMethod, updateLine, type LineInput } from "@/musikschule/abrechnung-service";
import { dayKey, parseEuroToCents } from "@/musikschule/unterricht";

function int(formData: FormData, key: string, fallback: number) {
  const value = text(formData, key);
  if (!value) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number)) throw new Error("Bitte eine ganze Zahl angeben.");
  return number;
}

function signedCents(value: string) {
  const negative = value.trim().startsWith("-");
  const cents = parseEuroToCents(value.trim().replace(/^-/, ""));
  return cents === null ? null : negative ? -cents : cents;
}

function quantity(formData: FormData) {
  const value = Number(text(formData, "quantity").replace(",", "."));
  return Number.isFinite(value) ? value : NaN;
}

async function programId() {
  return (await getProgram(getDb())).id;
}

export async function saveInvoiceSettingsAction(formData: FormData) {
  await run("/abrechnung?bereich=einstellungen", "Einstellungen gespeichert.", async () => saveInvoiceSettings(getDb(), await programId(), {
    issuerName: text(formData, "issuerName"), street: optional(formData, "street"), postalCode: optional(formData, "postalCode"), city: optional(formData, "city"),
    email: optional(formData, "email"), phone: optional(formData, "phone"), website: optional(formData, "website"), taxNumber: optional(formData, "taxNumber"), vatId: optional(formData, "vatId"),
    iban: optional(formData, "iban"), bic: optional(formData, "bic"), bankName: optional(formData, "bankName"), creditorId: optional(formData, "creditorId"), numberPrefix: optional(formData, "numberPrefix"),
    paymentTermDays: int(formData, "paymentTermDays", 14), directDebitLeadDays: int(formData, "directDebitLeadDays", 5), sepaFormat: text(formData, "sepaFormat"),
    introText: optional(formData, "introText"), footerText: optional(formData, "footerText"), reminderFeeCents: parseEuroToCents(text(formData, "reminderFee")) ?? 0,
  }, await actor("MANAGE_FINANCIALS")));
}

export async function runBillingAction(formData: FormData) {
  const period = text(formData, "period");
  let summary = "";
  await run(`/abrechnung?bereich=rechnungen&status=DRAFT`, "Rechnungslauf abgeschlossen.", async () => {
    const result = await runBilling(getDb(), await programId(), period, await actor("MANAGE_FINANCIALS"));
    summary = `${result.created} Entwürfe mit ${result.lines} Positionen.`;
    if (result.alreadyBilled) summary += ` ${result.alreadyBilled} Verträge waren schon abgerechnet.`;
    if (result.withoutLessons) summary += ` ${result.withoutLessons} Verträge ohne gehaltene Stunden.`;
    if (result.withoutRecipient.length) summary += ` Ohne Rechnungsempfänger: ${result.withoutRecipient.join(", ")}.`;
    if (!result.created) throw new Error(`Keine neuen Entwürfe. ${summary}`);
  }, () => summary);
}

export async function createManualDraftAction(formData: FormData) {
  let id = "";
  await run(`/abrechnung`, "Entwurf angelegt.", async () => {
    const invoice = await createManualDraft(getDb(), await programId(), text(formData, "billingPartyId"), text(formData, "serviceFrom"), text(formData, "serviceTo") || text(formData, "serviceFrom"), await actor("MANAGE_FINANCIALS"));
    id = invoice.id;
  }, undefined, () => `/abrechnung/${id}`);
}

function lineInput(formData: FormData): LineInput {
  return { description: text(formData, "description"), quantity: quantity(formData), unit: text(formData, "unit"), unitPriceCents: signedCents(text(formData, "unitPrice")), taxRule: text(formData, "taxRule") };
}

export async function addLineAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Position hinzugefügt.", async () => addLine(getDb(), id, lineInput(formData), await actor("MANAGE_FINANCIALS")));
}

export async function updateLineAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Position gespeichert.", async () => updateLine(getDb(), text(formData, "lineId"), lineInput(formData), await actor("MANAGE_FINANCIALS")));
}

export async function deleteLineAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Position entfernt.", async () => deleteLine(getDb(), text(formData, "lineId"), await actor("MANAGE_FINANCIALS")));
}

export async function setPaymentMethodAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Zahlungsart geändert.", async () => setPaymentMethod(getDb(), id, text(formData, "paymentMethod"), await actor("MANAGE_FINANCIALS")));
}

export async function deleteDraftAction(formData: FormData) {
  await run(`/abrechnung?status=DRAFT`, "Entwurf gelöscht.", async () => deleteDraft(getDb(), text(formData, "invoiceId"), await actor("MANAGE_FINANCIALS")));
}

export async function issueInvoiceAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Rechnung festgeschrieben.", async () => issueInvoice(getDb(), id, text(formData, "issueDate") || dayKey(new Date()), await actor("MANAGE_FINANCIALS")));
}

/** Schreibt alle Entwürfe auf einmal fest; bricht beim ersten Fehler ab und nennt ihn. */
export async function issueAllDraftsAction(formData: FormData) {
  const issueDate = text(formData, "issueDate") || dayKey(new Date());
  let count = 0;
  await run(`/abrechnung?status=ISSUED`, "Rechnungen festgeschrieben.", async () => {
    const username = await actor("MANAGE_FINANCIALS");
    const drafts = await getDb().msInvoice.findMany({ where: { programId: await programId(), status: "DRAFT" }, orderBy: [{ recipientName: "asc" }] });
    if (!drafts.length) throw new Error("Keine Entwürfe vorhanden.");
    for (const draft of drafts) {
      try { await issueInvoice(getDb(), draft.id, issueDate, username); count += 1; }
      catch (error) { throw new Error(`${count} festgeschrieben. Bei ${draft.recipientName}: ${error instanceof Error ? error.message : "Fehler"}`); }
    }
  }, () => `${count} Rechnungen festgeschrieben.`);
}

export async function cancelInvoiceAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  let stornoId = "";
  await run(`/abrechnung/${id}`, "Rechnung storniert.", async () => {
    stornoId = (await cancelInvoice(getDb(), id, text(formData, "issueDate") || dayKey(new Date()), text(formData, "reason"), await actor("MANAGE_FINANCIALS"))).id;
  }, undefined, () => `/abrechnung/${stornoId}`);
}

export async function recordPaymentAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Zahlung erfasst.", async () => recordPayment(getDb(), id, { date: text(formData, "date"), amountCents: signedCents(text(formData, "amount")), method: text(formData, "method"), reference: optional(formData, "reference"), note: optional(formData, "note") }, await actor("MANAGE_FINANCIALS")));
}

export async function createReminderAction(formData: FormData) {
  const id = text(formData, "invoiceId");
  await run(`/abrechnung/${id}`, "Mahnstufe angelegt.", async () => createReminder(getDb(), id, text(formData, "date") || dayKey(new Date()), await actor("MANAGE_FINANCIALS")));
}

export async function createDirectDebitBatchAction(formData: FormData) {
  await run(`/abrechnung?bereich=lastschrift`, "Sammellastschrift erstellt. Datei herunterladen und in StarMoney importieren.", async () => createDirectDebitBatch(getDb(), await programId(), formData.getAll("invoiceId").map(String), text(formData, "collectionDate"), await actor("MANAGE_FINANCIALS")));
}

// ---------------------------------------------------------------- Import (zweistufig: Vorschau, dann Übernahme)

export type ImportState = { step: "start" | "preview" | "done"; error?: string; csv?: string; headers?: string[]; sourceRows?: number; mapping?: Partial<Record<ImportField, number>>; rows?: ImportRow[]; message?: string };

export async function importStarMoneyAction(_previous: ImportState, formData: FormData): Promise<ImportState> {
  try {
    const username = await actor("MANAGE_FINANCIALS");
    // Erster Schritt: Datei hochladen. Danach wird der gelesene Text mitgeschickt, weil das Formular nach dem Absenden zurückgesetzt wird.
    const file = formData.get("file");
    let csv = text(formData, "csv");
    if (!csv) {
      if (!(file instanceof File) || !file.size) return { step: "start", error: "Bitte eine CSV-Datei auswählen." };
      if (file.size > 2_000_000) return { step: "start", error: "Die Datei ist zu groß (höchstens 2 MB)." };
      csv = decodeCsv(new Uint8Array(await file.arrayBuffer()));
    }
    const table = fromHeaderRow(parseCsv(csv), (cells) => detectColumns(cells).name !== undefined);
    if (table.length < 2) return { step: "start", error: "Die Datei enthält keine Einträge." };
    const headers = table[0];
    const detected = detectColumns(headers);
    const mapping: Partial<Record<ImportField, number>> = { ...detected };
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("map_")) continue;
      const field = key.slice(4) as ImportField;
      if (value === "") delete mapping[field];
      else mapping[field] = Number(value);
    }
    if (mapping.name === undefined) return { step: "preview", csv, headers, mapping, rows: [], error: "Bitte die Spalte mit dem Namen zuordnen." };
    const rows = mergeImportRows(readImportRows(table, mapping));
    if (formData.get("confirm") !== "1") return { step: "preview", csv, headers, mapping, rows, sourceRows: table.length - 1 };
    const result = await importBillingParties(getDb(), await programId(), rows, username);
    return { step: "done", message: `${result.created} Rechnungsempfänger übernommen, ${result.skippedExisting} schon vorhanden, ${result.skippedInvalid} fehlerhaft übersprungen.` };
  } catch (error) {
    return { step: "start", error: error instanceof Error ? error.message : "Der Import ist fehlgeschlagen." };
  }
}
