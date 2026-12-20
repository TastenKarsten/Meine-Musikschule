// Musikschule Phase 4: eine Rechnung – Entwurf bearbeiten, festschreiben, Zahlungen, Mahnungen, Storno.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Lock, Printer, ReceiptEuro, ShieldAlert, ShieldCheck } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PAYMENT_METHODS, TAX_NOTES } from "@/musikschule/abrechnung";
import { addLineAction, cancelInvoiceAction, createReminderAction, deleteDraftAction, deleteLineAction, issueInvoiceAction, recordPaymentAction, setPaymentMethodAction, updateLineAction } from "@/musikschule/abrechnung-actions";
import { germanDate, invoiceState } from "@/musikschule/abrechnung-anzeige";
import { openAmount, verifyInvoice } from "@/musikschule/abrechnung-service";
import { TAX_RULES, dayKey, formatCents } from "@/musikschule/unterricht";

export const metadata = { title: "Rechnung" };

const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export default async function RechnungPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ success?: string; error?: string; zeile?: string }> }) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_FINANCIALS")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Abrechnung.");
  const canManage = hasPermission(user, "MANAGE_FINANCIALS");
  const invoice = await getDb().msInvoice.findUnique({
    where: { id },
    include: { lines: { orderBy: { position: "asc" } }, payments: { orderBy: { date: "asc" } }, reminders: { orderBy: { level: "asc" } }, billingParty: true, cancels: true, cancelledBy: true, directDebitBatch: true },
  });
  if (!invoice) notFound();
  const today = dayKey(new Date());
  const draft = invoice.status === "DRAFT";
  const state = invoiceState(invoice, today);
  const open = openAmount(invoice);
  const intact = draft || verifyInvoice(invoice, invoice.lines);
  const taxRules = [...new Set(invoice.lines.map((line) => line.taxRule))];

  return <main className="content">
    <PageHeader eyebrow="Abrechnung" title={invoice.kind === "CANCELLATION" ? `Stornorechnung ${invoice.number}` : invoice.number ? `Rechnung ${invoice.number}` : "Rechnungsentwurf"} description={`${invoice.recipientName} · ${germanDate(invoice.serviceFrom)} – ${germanDate(invoice.serviceTo)}`} icon={ReceiptEuro} />
    <FlashMessage success={query.success} error={query.error} />
    <div className="ms-week-nav">
      <Link className="button small secondary" href="/abrechnung"><ArrowLeft size={15} />Alle Rechnungen</Link>
      {invoice.lines.length ? <Link className="button small secondary" href={`/druck/rechnung/${invoice.id}`} target="_blank"><Printer size={15} />{draft ? "Vorschau drucken" : "Drucken / PDF"}</Link> : null}
      <span className={state.tone}>{state.label}</span>
    </div>

    {!draft ? <p className="ms-muted top-gap">{intact ? <><ShieldCheck size={14} /> Festgeschrieben am {germanDate(invoice.issuedAt)} von {invoice.issuedBy}. Inhalt unverändert (Prüfsumme stimmt).</> : <strong className="ms-warning"><ShieldAlert size={14} /> Achtung: Der gespeicherte Inhalt passt nicht mehr zur Prüfsumme beim Festschreiben.</strong>}</p> : null}
    {invoice.cancels ? <p className="ms-muted">Storniert Rechnung <Link className="row-link" href={`/abrechnung/${invoice.cancels.id}`}>{invoice.cancels.number}</Link>.</p> : null}
    {invoice.cancelledBy ? <p className="ms-muted">Storniert durch <Link className="row-link" href={`/abrechnung/${invoice.cancelledBy.id}`}>{invoice.cancelledBy.number}</Link>.</p> : null}

    <section className="work-panel top-gap">
      <div className="panel-heading"><div><h2>Positionen</h2></div><strong>{formatCents(invoice.totalCents)}</strong></div>
      <ul className="ms-lessons">{invoice.lines.map((line) => <li key={line.id} className="ms-lesson">
        <span className="ms-time">{line.quantity.toLocaleString("de-DE")} {line.unit}</span>
        <span className="ms-who">{line.description}<small> · {line.taxRule === "EXEMPT_4_21" ? "§ 4 Nr. 21" : "§ 19"}</small></span>
        <span className="ms-state">{formatCents(line.unitPriceCents)} → <strong>{formatCents(line.totalCents)}</strong></span>
        {draft && canManage ? <span className="ms-actions">
          <Link className="button small ghost" href={`/abrechnung/${invoice.id}?zeile=${line.id}`}>Ändern</Link>
          <form action={deleteLineAction}><input type="hidden" name="invoiceId" value={invoice.id} /><input type="hidden" name="lineId" value={line.id} /><SubmitButton className="button small ghost">Entfernen</SubmitButton></form>
        </span> : null}
        {draft && canManage && query.zeile === line.id ? <form action={updateLineAction} className="form-grid ms-exception-form"><input type="hidden" name="invoiceId" value={invoice.id} /><input type="hidden" name="lineId" value={line.id} /><LineFields line={line} /><div className="form-actions field-wide"><Link className="button secondary" href={`/abrechnung/${invoice.id}`}>Abbrechen</Link><SubmitButton>Speichern</SubmitButton></div></form> : null}
      </li>)}</ul>
      {!invoice.lines.length ? <div className="panel-empty">Noch keine Positionen.</div> : null}
      {taxRules.map((rule) => <p key={rule} className="ms-muted">{TAX_NOTES[rule]}</p>)}
      {draft && canManage ? <details className="top-gap"><summary className="button small secondary">Position hinzufügen</summary>
        <form action={addLineAction} className="form-grid top-gap"><input type="hidden" name="invoiceId" value={invoice.id} /><LineFields /><div className="form-actions field-wide"><SubmitButton>Hinzufügen</SubmitButton></div></form>
      </details> : null}
    </section>

    {draft && canManage ? <section className="work-panel top-gap">
      <div className="panel-heading"><div><Lock size={18} /><h2>Festschreiben</h2></div></div>
      <p className="ms-muted">Beim Festschreiben bekommt die Rechnung ihre fortlaufende Nummer. Danach kann sie nicht mehr geändert, nur noch storniert werden.</p>
      <form action={setPaymentMethodAction} className="inline-form top-gap"><input type="hidden" name="invoiceId" value={invoice.id} />
        <label className="field"><span>Zahlungsart</span><select name="paymentMethod" defaultValue={invoice.paymentMethod}><option value="TRANSFER">Überweisung</option><option value="DIRECT_DEBIT" disabled={!invoice.billingParty.directDebit}>SEPA-Lastschrift{invoice.billingParty.directDebit ? "" : " (kein Mandat)"}</option></select></label>
        <SubmitButton className="button small secondary">Ändern</SubmitButton>
      </form>
      <form action={issueInvoiceAction} className="inline-form top-gap"><input type="hidden" name="invoiceId" value={invoice.id} />
        <label className="field"><span>Rechnungsdatum</span><input type="date" name="issueDate" defaultValue={today} /></label>
        <SubmitButton className="button small primary">Festschreiben</SubmitButton>
      </form>
      <form action={deleteDraftAction} className="top-gap"><input type="hidden" name="invoiceId" value={invoice.id} /><SubmitButton className="button small ghost">Entwurf löschen</SubmitButton></form>
    </section> : null}

    {!draft && invoice.kind === "INVOICE" ? <section className="work-panel top-gap">
      <div className="panel-heading"><div><h2>Zahlungen</h2></div><span>Offen: <strong>{formatCents(Math.max(open, 0))}</strong>{open < 0 ? ` (Guthaben ${formatCents(-open)})` : ""}</span></div>
      <p className="ms-muted">{PAYMENT_METHODS[invoice.paymentMethod as keyof typeof PAYMENT_METHODS]}{invoice.mandateReference ? ` · Mandat ${invoice.mandateReference}` : ""} · fällig {germanDate(invoice.dueDate)}{invoice.directDebitBatch ? ` · in Sammellastschrift zum ${germanDate(invoice.directDebitBatch.collectionDate)}` : ""}</p>
      {invoice.payments.length ? <ul className="ms-lessons top-gap">{invoice.payments.map((payment) => <li key={payment.id} className="ms-lesson">
        <span className="ms-time">{germanDate(payment.date)}</span>
        <span className="ms-who">{PAYMENT_METHODS[payment.method as keyof typeof PAYMENT_METHODS] ?? payment.method}{payment.reference ? ` · ${payment.reference}` : ""}{payment.note ? ` · ${payment.note}` : ""}</span>
        <span className="ms-state"><strong>{formatCents(payment.amountCents)}</strong></span>
      </li>)}</ul> : null}
      {invoice.reminders.length ? <ul className="ms-lessons top-gap">{invoice.reminders.map((reminder) => <li key={reminder.id} className="ms-lesson">
        <span className="ms-time">{germanDate(reminder.date)}</span>
        <span className="ms-who">{reminder.level === 1 ? "Zahlungserinnerung" : `${reminder.level - 1}. Mahnung`}{reminder.feeCents ? ` · Gebühr ${formatCents(reminder.feeCents)}` : ""} · neue Frist {germanDate(reminder.dueDate)}</span>
        <Link className="button small ghost ms-actions" href={`/druck/rechnung/${invoice.id}?mahnung=${reminder.level}`} target="_blank"><Printer size={15} />Drucken</Link>
      </li>)}</ul> : null}
      {canManage && invoice.status === "ISSUED" ? <div className="top-gap">
        <details><summary className="button small secondary">Zahlung erfassen</summary>
          <form action={recordPaymentAction} className="form-grid top-gap"><input type="hidden" name="invoiceId" value={invoice.id} />
            <Field label="Datum"><input type="date" name="date" required defaultValue={today} /></Field>
            <Field label="Betrag (€)" hint="Negativ für Rücklastschrift oder Erstattung"><input name="amount" required inputMode="decimal" defaultValue={open > 0 ? euroInput(open) : ""} /></Field>
            <Field label="Art"><select name="method" defaultValue={invoice.paymentMethod === "DIRECT_DEBIT" ? "DIRECT_DEBIT" : "TRANSFER"}>{Object.entries(PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
            <Field label="Verwendungszweck / Beleg"><input name="reference" /></Field>
            <Field label="Notiz" wide><input name="note" /></Field>
            <div className="form-actions field-wide"><SubmitButton>Erfassen</SubmitButton></div>
          </form>
        </details>
        {open > 0 && invoice.dueDate && dayKey(invoice.dueDate) < today && invoice.reminders.length < 3 ? <form action={createReminderAction} className="inline-form top-gap"><input type="hidden" name="invoiceId" value={invoice.id} />
          <SubmitButton className="button small secondary">{invoice.reminders.length === 0 ? "Zahlungserinnerung anlegen" : `${invoice.reminders.length}. Mahnung anlegen`}</SubmitButton>
        </form> : null}
        <details className="top-gap"><summary className="button small ghost">Stornieren</summary>
          <form action={cancelInvoiceAction} className="form-grid top-gap"><input type="hidden" name="invoiceId" value={invoice.id} />
            <p className="ms-muted field-wide">Es entsteht eine Stornorechnung mit eigener Nummer und negativen Beträgen. Die Originalrechnung bleibt erhalten.</p>
            <Field label="Datum"><input type="date" name="issueDate" defaultValue={today} /></Field>
            <Field label="Grund" wide><input name="reason" required placeholder="z. B. falscher Betrag" /></Field>
            <div className="form-actions field-wide"><SubmitButton>Stornorechnung erstellen</SubmitButton></div>
          </form>
        </details>
      </div> : null}
    </section> : null}
  </main>;
}

function LineFields({ line }: { line?: { description: string; quantity: number; unit: string; unitPriceCents: number; taxRule: string } }) {
  return <>
    <Field label="Beschreibung" wide><input name="description" required defaultValue={line?.description} placeholder="z. B. Notenheft Klavierschule Band 1" /></Field>
    <Field label="Menge"><input name="quantity" required inputMode="decimal" defaultValue={line ? String(line.quantity).replace(".", ",") : "1"} /></Field>
    <Field label="Einheit"><input name="unit" defaultValue={line?.unit ?? "Stk."} /></Field>
    <Field label="Einzelpreis (€)"><input name="unitPrice" required inputMode="decimal" defaultValue={line ? euroInput(line.unitPriceCents) : ""} /></Field>
    <Field label="Umsatzsteuer" hint="Unterricht: § 4 Nr. 21, Material und Sonstiges: § 19"><select name="taxRule" defaultValue={line?.taxRule ?? "SMALL_BUSINESS_19"}>{Object.entries(TAX_RULES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
  </>;
}
