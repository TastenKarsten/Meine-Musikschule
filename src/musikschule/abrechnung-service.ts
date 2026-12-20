// Musikschule Phase 4: Rechnungen, Zahlungen, Mahnungen, Sammellastschrift und Adressbuch-Import.
// Grundsätze (GoBD): Entwürfe dürfen geändert und gelöscht werden. Festgeschriebene Rechnungen
// bekommen eine fortlaufende Nummer und eine Prüfsumme und werden danach nicht mehr verändert;
// Korrekturen laufen über eine Stornorechnung mit eigener Nummer. Jede Änderung wird protokolliert.
import { randomUUID } from "node:crypto";
import type { createPrismaClient } from "@/lib/db";
import {
  PAYMENT_METHODS, SEPA_FORMATS, buildDirectDebitXml, formatInvoiceNumber, invoiceHash, isValidCreditorId, lineTotal, monthBounds, monthLabel,
  type ImportRow, type InvoiceContent, type SepaFormat,
} from "@/musikschule/abrechnung";
import { TAX_RULES, addDays, countHeldLessons, dateFromKey, dayKey, isDayKey, isKey } from "@/musikschule/unterricht";
import { loadSchedule } from "@/musikschule/unterricht-service";
import { isValidEmail, isValidGermanPostalCode, isValidIban, normalizeIban } from "@/musikschule/validierung";

type DatabaseClient = ReturnType<typeof createPrismaClient>;
type Tx = Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0];

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function audit(tx: Tx, programId: string, actor: string, action: string, entityType: string, entityId: string, changeSummary: string) {
  await tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action, entityType, entityId, changeSummary } });
}

export function addressLines(party: { name: string; addressAddition: string | null; street: string | null; postalCode: string | null; city: string | null }) {
  return [party.addressAddition, party.street, [party.postalCode, party.city].filter(Boolean).join(" ")].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------- Einstellungen

export type InvoiceSettingsInput = {
  issuerName: string; street?: string | null; postalCode?: string | null; city?: string | null; email?: string | null; phone?: string | null; website?: string | null;
  taxNumber?: string | null; vatId?: string | null; iban?: string | null; bic?: string | null; bankName?: string | null; creditorId?: string | null;
  numberPrefix?: string | null; paymentTermDays: number; directDebitLeadDays: number; sepaFormat: string; introText?: string | null; footerText?: string | null; reminderFeeCents: number;
};

export async function saveInvoiceSettings(db: DatabaseClient, programId: string, input: InvoiceSettingsInput, actor: string) {
  const issuerName = input.issuerName.trim();
  if (!issuerName) throw new Error("Name der Musikschule bzw. deinen Namen angeben.");
  const postalCode = clean(input.postalCode);
  if (postalCode && !isValidGermanPostalCode(postalCode)) throw new Error("Die Postleitzahl muss fünf Ziffern haben.");
  const email = clean(input.email);
  if (email && !isValidEmail(email)) throw new Error("Gültige E-Mail-Adresse eingeben.");
  const iban = clean(input.iban) ? normalizeIban(input.iban!) : null;
  if (iban && !isValidIban(iban)) throw new Error("Die IBAN ist ungültig.");
  const creditorId = clean(input.creditorId)?.replace(/\s/g, "").toUpperCase() ?? null;
  if (creditorId && !isValidCreditorId(creditorId)) throw new Error("Die Gläubiger-Identifikationsnummer ist ungültig (Aufbau DE..ZZZ...........).");
  const bic = clean(input.bic)?.replace(/\s/g, "").toUpperCase() ?? null;
  if (bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) throw new Error("Die BIC ist ungültig.");
  if (!Number.isInteger(input.paymentTermDays) || input.paymentTermDays < 0 || input.paymentTermDays > 90) throw new Error("Zahlungsziel zwischen 0 und 90 Tagen angeben.");
  if (!Number.isInteger(input.directDebitLeadDays) || input.directDebitLeadDays < 1 || input.directDebitLeadDays > 30) throw new Error("Vorlauf für Lastschriften zwischen 1 und 30 Tagen angeben.");
  if (!isKey(SEPA_FORMATS, input.sepaFormat)) throw new Error("SEPA-Format wählen.");
  if (!Number.isInteger(input.reminderFeeCents) || input.reminderFeeCents < 0 || input.reminderFeeCents > 5000) throw new Error("Mahngebühr zwischen 0 und 50 € angeben.");
  const numberPrefix = (input.numberPrefix ?? "").trim();
  if (!/^[A-Za-z0-9-]{0,10}$/.test(numberPrefix)) throw new Error("Das Präfix darf nur Buchstaben, Ziffern und Bindestriche enthalten (höchstens 10).");
  const data = {
    issuerName, street: clean(input.street), postalCode, city: clean(input.city), email, phone: clean(input.phone), website: clean(input.website),
    taxNumber: clean(input.taxNumber), vatId: clean(input.vatId), iban, bic, bankName: clean(input.bankName), creditorId, numberPrefix,
    paymentTermDays: input.paymentTermDays, directDebitLeadDays: input.directDebitLeadDays, sepaFormat: input.sepaFormat,
    introText: clean(input.introText), footerText: clean(input.footerText), reminderFeeCents: input.reminderFeeCents,
  };
  return db.$transaction(async (tx) => {
    const settings = await tx.msInvoiceSettings.upsert({ where: { programId }, create: { programId, ...data }, update: data });
    await audit(tx, programId, actor, "UPSERT", "MsInvoiceSettings", programId, "Rechnungseinstellungen gespeichert");
    return settings;
  });
}

function requireIssuable<T extends { issuerName: string; street: string | null; postalCode: string | null; city: string | null; taxNumber: string | null; vatId: string | null }>(settings: T | null): T {
  if (!settings) throw new Error("Zuerst unter Abrechnung → Einstellungen deine Absenderangaben eintragen.");
  if (!settings.street || !settings.postalCode || !settings.city) throw new Error("Für Rechnungen wird deine vollständige Anschrift benötigt (Einstellungen).");
  if (!settings.taxNumber && !settings.vatId) throw new Error("Für Rechnungen wird deine Steuernummer benötigt (Einstellungen).");
  return settings;
}

// ---------------------------------------------------------------- Rechnungslauf

export type BillingRunResult = { created: number; lines: number; alreadyBilled: number; withoutRecipient: string[]; withoutLessons: number };

/** Legt Rechnungsentwürfe für einen Monat an: je Rechnungsempfänger eine Rechnung mit einer Position je Vertrag. */
export async function runBilling(db: DatabaseClient, programId: string, period: string, actor: string): Promise<BillingRunResult> {
  const { from, to } = monthBounds(period);
  const scheduleDetails = await loadSchedule(db, programId, from, to);
  const lessons = countHeldLessons(scheduleDetails);
  return db.$transaction(async (tx) => {
    const contracts = await tx.msContract.findMany({
      where: { programId, status: { not: "PAUSED" }, startDate: { lte: dateFromKey(to) }, OR: [{ endDate: null }, { endDate: { gte: dateFromKey(from) } }] },
      include: { tariff: true, subject: true, student: { include: { msBillingAssignment: { include: { billingParty: true } } } } },
      orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
    });
    const billed = new Set((await tx.msInvoiceLine.findMany({
      where: { billingPeriod: period, contractId: { in: contracts.map((contract) => contract.id) }, invoice: { kind: "INVOICE", status: { not: "CANCELLED" } } },
      select: { contractId: true },
    })).map((line) => line.contractId));

    const result: BillingRunResult = { created: 0, lines: 0, alreadyBilled: 0, withoutRecipient: [], withoutLessons: 0 };
    type Party = NonNullable<(typeof contracts)[number]["student"]["msBillingAssignment"]>["billingParty"];
    type DraftLine = { description: string; quantity: number; unit: string; unitPriceCents: number; totalCents: number; taxRule: string; contractId: string; studentPersonId: string; billingPeriod: string };
    const byParty = new Map<string, { party: Party; lines: DraftLine[] }>();
    for (const contract of contracts) {
      if (contract.tariff.billingMode === "ONCE") continue;
      if (billed.has(contract.id)) { result.alreadyBilled += 1; continue; }
      const studentName = `${contract.student.firstName} ${contract.student.lastName}`;
      const party = contract.student.msBillingAssignment?.billingParty;
      if (!party || !party.active) { result.withoutRecipient.push(studentName); continue; }
      const price = contract.priceCentsOverride ?? contract.tariff.priceCents;
      const subject = contract.subject?.name ?? contract.tariff.name;
      let line;
      if (contract.tariff.billingMode === "MONTHLY") {
        line = { description: `${subject} (${contract.tariff.durationMinutes} Min.) für ${studentName}, ${monthLabel(period)}`, quantity: 1, unit: "Monat", unitPriceCents: price, totalCents: price };
      } else {
        const count = lessons.get(contract.id) ?? 0;
        if (!count) { result.withoutLessons += 1; continue; }
        const dates = scheduleDetails.filter((lesson) => lesson.contractId === contract.id && (lesson.status === "PLANNED" || lesson.status === "MOVED_HERE")).map((lesson) => lesson.date.slice(8, 10) + "." + lesson.date.slice(5, 7) + ".");
        line = { description: `${subject} (${contract.tariff.durationMinutes} Min.) für ${studentName}: ${dates.join(", ")}`, quantity: count, unit: "Std.", unitPriceCents: price, totalCents: lineTotal(count, price) };
      }
      const entry = byParty.get(party.id) ?? { party, lines: [] };
      entry.lines.push({ ...line, taxRule: contract.tariff.taxRule, contractId: contract.id, studentPersonId: contract.studentPersonId, billingPeriod: period });
      byParty.set(party.id, entry);
    }

    for (const { party, lines } of byParty.values()) {
      const invoice = await tx.msInvoice.create({
        data: {
          id: randomUUID(), programId, billingPartyId: party.id, recipientName: party.name, recipientAddress: addressLines(party), recipientEmail: party.email,
          serviceFrom: dateFromKey(from), serviceTo: dateFromKey(to), paymentMethod: party.directDebit ? "DIRECT_DEBIT" : "TRANSFER",
          totalCents: lines.reduce((sum, line) => sum + line.totalCents, 0),
        },
      });
      for (const [index, line] of lines.entries()) await tx.msInvoiceLine.create({ data: { id: randomUUID(), invoiceId: invoice.id, position: index + 1, ...line } });
      result.created += 1;
      result.lines += lines.length;
    }
    await audit(tx, programId, actor, "CREATE", "MsInvoice", `lauf-${period}`, `Rechnungslauf ${monthLabel(period)}: ${result.created} Entwürfe`);
    return result;
  });
}

// ---------------------------------------------------------------- Entwürfe bearbeiten

async function draft(tx: Tx, invoiceId: string) {
  const invoice = await tx.msInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: true } });
  if (invoice.status !== "DRAFT") throw new Error("Festgeschriebene Rechnungen können nicht mehr geändert werden. Bitte stornieren und neu erstellen.");
  return invoice;
}

async function recalc(tx: Tx, invoiceId: string) {
  const lines = await tx.msInvoiceLine.findMany({ where: { invoiceId }, orderBy: { position: "asc" } });
  for (const [index, line] of lines.entries()) if (line.position !== index + 1) await tx.msInvoiceLine.update({ where: { id: line.id }, data: { position: index + 1 } });
  await tx.msInvoice.update({ where: { id: invoiceId }, data: { totalCents: lines.reduce((sum, line) => sum + line.totalCents, 0) } });
}

export type LineInput = { description: string; quantity: number; unit: string; unitPriceCents: number | null; taxRule: string };

function lineData(input: LineInput) {
  const description = input.description.trim();
  if (!description) throw new Error("Beschreibung der Position fehlt.");
  if (!Number.isFinite(input.quantity) || input.quantity <= 0 || input.quantity > 1000) throw new Error("Menge zwischen 0 und 1000 angeben.");
  if (input.unitPriceCents === null || !Number.isInteger(input.unitPriceCents) || Math.abs(input.unitPriceCents) > 1_000_000) throw new Error("Einzelpreis angeben.");
  if (!isKey(TAX_RULES, input.taxRule)) throw new Error("Steuerregel wählen.");
  const unit = input.unit.trim() || "Stk.";
  return { description, quantity: input.quantity, unit, unitPriceCents: input.unitPriceCents, totalCents: lineTotal(input.quantity, input.unitPriceCents), taxRule: input.taxRule };
}

export async function addLine(db: DatabaseClient, invoiceId: string, input: LineInput, actor: string) {
  const data = lineData(input);
  return db.$transaction(async (tx) => {
    const invoice = await draft(tx, invoiceId);
    await tx.msInvoiceLine.create({ data: { id: randomUUID(), invoiceId, position: invoice.lines.length + 1, ...data } });
    await recalc(tx, invoiceId);
    await audit(tx, invoice.programId, actor, "UPDATE", "MsInvoice", invoiceId, "Position zum Rechnungsentwurf hinzugefügt");
  });
}

export async function updateLine(db: DatabaseClient, lineId: string, input: LineInput, actor: string) {
  const data = lineData(input);
  return db.$transaction(async (tx) => {
    const line = await tx.msInvoiceLine.findUniqueOrThrow({ where: { id: lineId } });
    const invoice = await draft(tx, line.invoiceId);
    await tx.msInvoiceLine.update({ where: { id: lineId }, data });
    await recalc(tx, invoice.id);
    await audit(tx, invoice.programId, actor, "UPDATE", "MsInvoice", invoice.id, "Position im Rechnungsentwurf geändert");
  });
}

export async function deleteLine(db: DatabaseClient, lineId: string, actor: string) {
  return db.$transaction(async (tx) => {
    const line = await tx.msInvoiceLine.findUniqueOrThrow({ where: { id: lineId } });
    const invoice = await draft(tx, line.invoiceId);
    await tx.msInvoiceLine.delete({ where: { id: lineId } });
    await recalc(tx, invoice.id);
    await audit(tx, invoice.programId, actor, "UPDATE", "MsInvoice", invoice.id, "Position aus Rechnungsentwurf entfernt");
  });
}

/** Entwürfe haben noch keine Nummer und dürfen gelöscht werden. */
export async function deleteDraft(db: DatabaseClient, invoiceId: string, actor: string) {
  return db.$transaction(async (tx) => {
    const invoice = await draft(tx, invoiceId);
    await tx.msInvoiceLine.deleteMany({ where: { invoiceId } });
    await tx.msInvoice.delete({ where: { id: invoiceId } });
    await audit(tx, invoice.programId, actor, "DELETE", "MsInvoice", invoiceId, `Rechnungsentwurf für ${invoice.recipientName} gelöscht`);
  });
}

export async function createManualDraft(db: DatabaseClient, programId: string, billingPartyId: string, serviceFrom: string, serviceTo: string, actor: string) {
  if (!isDayKey(serviceFrom) || !isDayKey(serviceTo) || serviceTo < serviceFrom) throw new Error("Gültigen Leistungszeitraum angeben.");
  return db.$transaction(async (tx) => {
    const party = await tx.msBillingParty.findUnique({ where: { id: billingPartyId } });
    if (!party || party.programId !== programId) throw new Error("Rechnungsempfänger wählen.");
    const invoice = await tx.msInvoice.create({ data: { id: randomUUID(), programId, billingPartyId, recipientName: party.name, recipientAddress: addressLines(party), recipientEmail: party.email, serviceFrom: dateFromKey(serviceFrom), serviceTo: dateFromKey(serviceTo), paymentMethod: party.directDebit ? "DIRECT_DEBIT" : "TRANSFER" } });
    await audit(tx, programId, actor, "CREATE", "MsInvoice", invoice.id, `Rechnungsentwurf für ${party.name} angelegt`);
    return invoice;
  });
}

// ---------------------------------------------------------------- Festschreiben und Storno

async function nextNumber(tx: Tx, programId: string, prefix: string, year: number) {
  const sequence = await tx.msNumberSequence.upsert({ where: { programId_year: { programId, year } }, create: { programId, year, lastNumber: 1 }, update: { lastNumber: { increment: 1 } } });
  return formatInvoiceNumber(prefix, year, sequence.lastNumber);
}

function contentOf(invoice: { number: string | null; kind: string; issueDate: Date | null; serviceFrom: Date; serviceTo: Date; recipientName: string; recipientAddress: string; totalCents: number }, lines: Array<{ position: number; description: string; quantity: number; unit: string; unitPriceCents: number; totalCents: number; taxRule: string }>): InvoiceContent {
  return {
    number: invoice.number ?? "", kind: invoice.kind, issueDate: invoice.issueDate ? dayKey(invoice.issueDate) : "", serviceFrom: dayKey(invoice.serviceFrom), serviceTo: dayKey(invoice.serviceTo),
    recipientName: invoice.recipientName, recipientAddress: invoice.recipientAddress, totalCents: invoice.totalCents,
    lines: [...lines].sort((a, b) => a.position - b.position).map(({ position, description, quantity, unit, unitPriceCents, totalCents, taxRule }) => ({ position, description, quantity, unit, unitPriceCents, totalCents, taxRule })),
  };
}

/** Prüft, ob der gespeicherte Inhalt noch zur Prüfsumme beim Festschreiben passt. */
export function verifyInvoice(invoice: Parameters<typeof contentOf>[0] & { contentHash: string | null }, lines: Parameters<typeof contentOf>[1]) {
  return Boolean(invoice.contentHash) && invoiceHash(contentOf(invoice, lines)) === invoice.contentHash;
}

/** Schreibt einen Entwurf fest: Nummer vergeben, Empfängerdaten einfrieren, Prüfsumme bilden. */
export async function issueInvoice(db: DatabaseClient, invoiceId: string, issueDate: string, actor: string) {
  if (!isDayKey(issueDate)) throw new Error("Gültiges Rechnungsdatum angeben.");
  return db.$transaction(async (tx) => {
    const invoice = await draft(tx, invoiceId);
    if (!invoice.lines.length) throw new Error("Die Rechnung hat keine Positionen.");
    if (invoice.totalCents <= 0) throw new Error("Der Rechnungsbetrag muss größer als 0 sein.");
    const settings = requireIssuable(await tx.msInvoiceSettings.findUnique({ where: { programId: invoice.programId } }));
    const party = await tx.msBillingParty.findUniqueOrThrow({ where: { id: invoice.billingPartyId } });
    const directDebit = invoice.paymentMethod === "DIRECT_DEBIT";
    if (directDebit && (!party.directDebit || !party.iban || !party.mandateReference || !party.mandateSignedAt)) throw new Error(`Für ${party.name} fehlt ein gültiges Lastschriftmandat. Zahlungsart auf Überweisung stellen oder Mandat eintragen.`);
    const number = await nextNumber(tx, invoice.programId, settings.numberPrefix, Number(issueDate.slice(0, 4)));
    const frozen = {
      number, status: "ISSUED", issueDate: dateFromKey(issueDate), dueDate: dateFromKey(addDays(issueDate, directDebit ? settings.directDebitLeadDays : settings.paymentTermDays)),
      recipientName: party.name, recipientAddress: addressLines(party), recipientEmail: party.email,
      debtorName: directDebit ? (party.accountHolder ?? party.name) : null, debtorIban: directDebit ? party.iban : null,
      mandateReference: directDebit ? party.mandateReference : null, mandateSignedAt: directDebit ? party.mandateSignedAt : null,
      issuedAt: new Date(), issuedBy: actor,
    };
    const contentHash = invoiceHash(contentOf({ ...invoice, ...frozen }, invoice.lines));
    const issued = await tx.msInvoice.update({ where: { id: invoiceId }, data: { ...frozen, contentHash } });
    await audit(tx, invoice.programId, actor, "ISSUE", "MsInvoice", invoiceId, `Rechnung ${number} festgeschrieben`);
    return issued;
  });
}

export async function setPaymentMethod(db: DatabaseClient, invoiceId: string, method: string, actor: string) {
  if (method !== "TRANSFER" && method !== "DIRECT_DEBIT") throw new Error("Zahlungsart wählen.");
  return db.$transaction(async (tx) => {
    const invoice = await draft(tx, invoiceId);
    await tx.msInvoice.update({ where: { id: invoiceId }, data: { paymentMethod: method } });
    await audit(tx, invoice.programId, actor, "UPDATE", "MsInvoice", invoiceId, `Zahlungsart: ${PAYMENT_METHODS[method as keyof typeof PAYMENT_METHODS]}`);
  });
}

/** Storniert eine festgeschriebene Rechnung durch eine Stornorechnung mit negativen Beträgen. */
export async function cancelInvoice(db: DatabaseClient, invoiceId: string, issueDate: string, reason: string, actor: string) {
  if (!isDayKey(issueDate)) throw new Error("Gültiges Datum angeben.");
  const why = reason.trim();
  if (!why) throw new Error("Grund für das Storno angeben.");
  return db.$transaction(async (tx) => {
    const original = await tx.msInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: true } });
    if (original.status !== "ISSUED" || original.kind !== "INVOICE") throw new Error("Nur festgeschriebene Rechnungen können storniert werden.");
    if (original.directDebitBatchId) throw new Error("Diese Rechnung steckt in einer Sammellastschrift. Erst die Lastschrift zurückbuchen (Zahlung mit negativem Betrag), dann stornieren.");
    const settings = requireIssuable(await tx.msInvoiceSettings.findUnique({ where: { programId: original.programId } }));
    const number = await nextNumber(tx, original.programId, settings.numberPrefix, Number(issueDate.slice(0, 4)));
    const lines = original.lines.map((line) => ({ position: line.position, description: `Storno: ${line.description}`, quantity: line.quantity, unit: line.unit, unitPriceCents: -line.unitPriceCents, totalCents: -line.totalCents, taxRule: line.taxRule }));
    const head = {
      number, kind: "CANCELLATION", status: "ISSUED", issueDate: dateFromKey(issueDate), serviceFrom: original.serviceFrom, serviceTo: original.serviceTo,
      recipientName: original.recipientName, recipientAddress: original.recipientAddress, totalCents: -original.totalCents,
    };
    const contentHash = invoiceHash(contentOf(head, lines));
    const storno = await tx.msInvoice.create({
      data: { id: randomUUID(), programId: original.programId, billingPartyId: original.billingPartyId, recipientEmail: original.recipientEmail, paymentMethod: "TRANSFER", cancelsInvoiceId: original.id, dueDate: dateFromKey(issueDate), issuedAt: new Date(), issuedBy: actor, contentHash, ...head },
    });
    for (const line of lines) await tx.msInvoiceLine.create({ data: { id: randomUUID(), invoiceId: storno.id, ...line } });
    await tx.msInvoice.update({ where: { id: original.id }, data: { status: "CANCELLED" } });
    await audit(tx, original.programId, actor, "CANCEL", "MsInvoice", original.id, `Rechnung ${original.number} storniert durch ${number}: ${why}`);
    return storno;
  });
}

// ---------------------------------------------------------------- Zahlungen und Mahnungen

export function openAmount(invoice: { totalCents: number; status: string; kind: string; payments: Array<{ amountCents: number }>; reminders?: Array<{ feeCents: number }> }) {
  if (invoice.status !== "ISSUED" || invoice.kind !== "INVOICE") return 0;
  const fees = (invoice.reminders ?? []).reduce((sum, reminder) => sum + reminder.feeCents, 0);
  return invoice.totalCents + fees - invoice.payments.reduce((sum, payment) => sum + payment.amountCents, 0);
}

export async function recordPayment(db: DatabaseClient, invoiceId: string, input: { date: string; amountCents: number | null; method: string; reference?: string | null; note?: string | null }, actor: string) {
  if (!isDayKey(input.date)) throw new Error("Gültiges Zahlungsdatum angeben.");
  if (input.amountCents === null || !Number.isInteger(input.amountCents) || input.amountCents === 0 || Math.abs(input.amountCents) > 10_000_000) throw new Error("Betrag angeben (negativ für Rücklastschrift oder Erstattung).");
  if (!isKey(PAYMENT_METHODS, input.method)) throw new Error("Zahlungsart wählen.");
  return db.$transaction(async (tx) => {
    const invoice = await tx.msInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    if (invoice.status === "DRAFT") throw new Error("Zahlungen erst nach dem Festschreiben erfassen.");
    const payment = await tx.msPayment.create({ data: { id: randomUUID(), invoiceId, date: dateFromKey(input.date), amountCents: input.amountCents!, method: input.method, reference: clean(input.reference), note: clean(input.note), createdBy: actor } });
    await audit(tx, invoice.programId, actor, "CREATE", "MsPayment", payment.id, `${input.amountCents! < 0 ? "Rückbuchung" : "Zahlung"} zu Rechnung ${invoice.number} erfasst`);
    return payment;
  });
}

/** Nächste Mahnstufe (1 = Zahlungserinnerung ohne Gebühr, 2 und 3 mit Mahngebühr). */
export async function createReminder(db: DatabaseClient, invoiceId: string, date: string, actor: string) {
  if (!isDayKey(date)) throw new Error("Gültiges Datum angeben.");
  return db.$transaction(async (tx) => {
    const invoice = await tx.msInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: true, reminders: true } });
    if (openAmount(invoice) <= 0) throw new Error("Diese Rechnung ist nicht offen.");
    if (!invoice.dueDate || dayKey(invoice.dueDate) >= date) throw new Error("Die Rechnung ist noch nicht fällig.");
    const level = invoice.reminders.length + 1;
    if (level > 3) throw new Error("Es gibt bereits drei Mahnstufen.");
    const settings = await tx.msInvoiceSettings.findUnique({ where: { programId: invoice.programId } });
    const reminder = await tx.msReminder.create({ data: { id: randomUUID(), invoiceId, level, date: dateFromKey(date), dueDate: dateFromKey(addDays(date, 10)), feeCents: level >= 2 ? (settings?.reminderFeeCents ?? 0) : 0, createdBy: actor } });
    await audit(tx, invoice.programId, actor, "CREATE", "MsReminder", reminder.id, `${level === 1 ? "Zahlungserinnerung" : `${level - 1}. Mahnung`} zu Rechnung ${invoice.number}`);
    return reminder;
  });
}

// ---------------------------------------------------------------- Sammellastschrift

export async function directDebitCandidates(db: DatabaseClient, programId: string) {
  const invoices = await db.msInvoice.findMany({ where: { programId, status: "ISSUED", kind: "INVOICE", paymentMethod: "DIRECT_DEBIT", directDebitBatchId: null }, include: { payments: true, reminders: true }, orderBy: { number: "asc" } });
  return invoices.filter((invoice) => openAmount(invoice) > 0);
}

/** Erstellt die SEPA-Datei für StarMoney und verbucht die Beträge zum Fälligkeitstag als Zahlung per Lastschrift. */
export async function createDirectDebitBatch(db: DatabaseClient, programId: string, invoiceIds: string[], collectionDate: string, actor: string) {
  if (!isDayKey(collectionDate)) throw new Error("Gültiges Fälligkeitsdatum angeben.");
  if (!invoiceIds.length) throw new Error("Mindestens eine Rechnung auswählen.");
  return db.$transaction(async (tx) => {
    const settings = await tx.msInvoiceSettings.findUnique({ where: { programId } });
    if (!settings?.iban || !settings.creditorId) throw new Error("Für Lastschriften werden deine IBAN und Gläubiger-ID benötigt (Einstellungen).");
    if (collectionDate < addDays(dayKey(new Date()), 1)) throw new Error("Der Fälligkeitstag muss in der Zukunft liegen.");
    const invoices = await tx.msInvoice.findMany({ where: { id: { in: invoiceIds }, programId }, include: { payments: true, reminders: true } });
    if (invoices.length !== invoiceIds.length) throw new Error("Rechnung nicht gefunden.");
    for (const invoice of invoices) {
      if (invoice.paymentMethod !== "DIRECT_DEBIT" || invoice.status !== "ISSUED" || invoice.directDebitBatchId) throw new Error(`Rechnung ${invoice.number} kann nicht eingezogen werden.`);
      if (!invoice.debtorIban || !invoice.mandateReference || !invoice.mandateSignedAt) throw new Error(`Rechnung ${invoice.number}: Mandatsdaten fehlen.`);
      if (openAmount(invoice) <= 0) throw new Error(`Rechnung ${invoice.number} ist bereits bezahlt.`);
    }
    const createdAt = new Date();
    const messageId = `MS-${collectionDate.replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const transactions = invoices.map((invoice) => ({
      endToEndId: invoice.number!, amountCents: openAmount(invoice), mandateId: invoice.mandateReference!, mandateDate: dayKey(invoice.mandateSignedAt!),
      debtorName: invoice.debtorName ?? invoice.recipientName, debtorIban: invoice.debtorIban!, remittance: `Rechnung ${invoice.number} ${settings.issuerName}`,
    }));
    const xmlText = buildDirectDebitXml({ format: settings.sepaFormat as SepaFormat, messageId, createdAt, collectionDate, creditor: { name: settings.issuerName, iban: settings.iban, bic: settings.bic, creditorId: settings.creditorId }, transactions });
    const totalCents = transactions.reduce((sum, transaction) => sum + transaction.amountCents, 0);
    const batch = await tx.msDirectDebitBatch.create({ data: { id: randomUUID(), programId, messageId, collectionDate: dateFromKey(collectionDate), format: settings.sepaFormat, totalCents, count: transactions.length, xml: xmlText, createdBy: actor, createdAt } });
    for (const [index, invoice] of invoices.entries()) {
      await tx.msInvoice.update({ where: { id: invoice.id }, data: { directDebitBatchId: batch.id } });
      await tx.msPayment.create({ data: { id: randomUUID(), invoiceId: invoice.id, date: dateFromKey(collectionDate), amountCents: transactions[index].amountCents, method: "DIRECT_DEBIT", reference: messageId, createdBy: actor } });
    }
    await audit(tx, programId, actor, "CREATE", "MsDirectDebitBatch", batch.id, `Sammellastschrift mit ${transactions.length} Posten erstellt`);
    return batch;
  });
}

// ---------------------------------------------------------------- Import aus StarMoney

export type ImportResult = { created: number; skippedExisting: number; skippedInvalid: number };

/** Legt Rechnungsempfänger aus dem StarMoney-Adressbuch an. Vorhandene (gleiche IBAN oder gleicher Name) bleiben unberührt. */
export async function importBillingParties(db: DatabaseClient, programId: string, rows: ImportRow[], actor: string): Promise<ImportResult> {
  return db.$transaction(async (tx) => {
    const existing = await tx.msBillingParty.findMany({ where: { programId }, select: { name: true, iban: true } });
    const names = new Set(existing.map((party) => party.name.toLowerCase()));
    const ibans = new Set(existing.map((party) => party.iban).filter(Boolean));
    const result: ImportResult = { created: 0, skippedExisting: 0, skippedInvalid: 0 };
    for (const row of rows) {
      if (row.problems.length) { result.skippedInvalid += 1; continue; }
      if (names.has(row.name.toLowerCase()) || (row.iban && ibans.has(row.iban))) { result.skippedExisting += 1; continue; }
      const directDebit = Boolean(row.iban && row.mandateReference && row.mandateSignedAt);
      await tx.msBillingParty.create({
        data: {
          id: randomUUID(), programId, name: row.name, street: row.street, postalCode: row.postalCode && isValidGermanPostalCode(row.postalCode) ? row.postalCode : null, city: row.city,
          email: row.email && isValidEmail(row.email) ? row.email : null, phone: row.phone, iban: row.iban, accountHolder: row.iban ? row.name : null,
          directDebit, mandateReference: row.mandateReference, mandateSignedAt: row.mandateSignedAt ? dateFromKey(row.mandateSignedAt) : null, notes: "Aus StarMoney übernommen",
        },
      });
      names.add(row.name.toLowerCase());
      if (row.iban) ibans.add(row.iban);
      result.created += 1;
    }
    await audit(tx, programId, actor, "IMPORT", "MsBillingParty", `starmoney-${Date.now()}`, `Adressbuch aus StarMoney: ${result.created} Rechnungsempfänger übernommen`);
    return result;
  });
}
