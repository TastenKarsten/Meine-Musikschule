// Musikschule Phase 4: Abrechnung – Rechnungen, Rechnungslauf, Sammellastschrift, Import, Einstellungen.
import Link from "next/link";
import { redirect } from "next/navigation";
import { Banknote, FileInput, FileText, Landmark, Play, Plus, ReceiptEuro, Settings } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { PAYMENT_METHODS, SEPA_FORMATS } from "@/musikschule/abrechnung";
import { createDirectDebitBatchAction, createManualDraftAction, issueAllDraftsAction, runBillingAction, saveInvoiceSettingsAction } from "@/musikschule/abrechnung-actions";
import { directDebitCandidates, openAmount } from "@/musikschule/abrechnung-service";
import { germanDate, invoiceState } from "@/musikschule/abrechnung-anzeige";
import { ImportStarMoney } from "@/musikschule/components/import-starmoney";
import { addDays, dayKey, formatCents } from "@/musikschule/unterricht";

export const metadata = { title: "Abrechnung" };

type Bereich = "rechnungen" | "lastschrift" | "import" | "einstellungen";
type Query = { bereich?: string; status?: string; success?: string; error?: string };

export default async function AbrechnungPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_FINANCIALS")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Abrechnung.");
  const canManage = hasPermission(user, "MANAGE_FINANCIALS");
  const bereich: Bereich = query.bereich === "lastschrift" || query.bereich === "import" || query.bereich === "einstellungen" ? query.bereich : "rechnungen";
  const program = await getProgram(getDb());
  const tabs: Array<{ key: Bereich; label: string; icon: typeof FileText; visible: boolean }> = [
    { key: "rechnungen", label: "Rechnungen", icon: FileText, visible: true },
    { key: "lastschrift", label: "Sammellastschrift", icon: Landmark, visible: true },
    { key: "import", label: "Import aus StarMoney", icon: FileInput, visible: canManage },
    { key: "einstellungen", label: "Einstellungen", icon: Settings, visible: true },
  ];
  return <main className="content">
    <PageHeader eyebrow="Musikschule" title="Abrechnung" description="Rechnungen aus den Unterrichtsverträgen, Zahlungen, Mahnungen und Sammellastschrift." icon={ReceiptEuro} />
    <FlashMessage success={query.success} error={query.error} />
    <nav className="ms-tabs" aria-label="Bereiche der Abrechnung">{tabs.filter((tab) => tab.visible).map((tab) => <Link key={tab.key} className={tab.key === bereich ? "button small primary" : "button small secondary"} href={`/abrechnung?bereich=${tab.key}`}><tab.icon size={15} />{tab.label}</Link>)}</nav>
    <div className="top-gap">
      {bereich === "rechnungen" ? await Rechnungen({ programId: program.id, status: query.status, canManage }) : null}
      {bereich === "lastschrift" ? await Lastschrift({ programId: program.id, canManage }) : null}
      {bereich === "import" && canManage ? <section className="work-panel"><div className="panel-heading"><div><FileInput size={18} /><h2>Adressbuch aus StarMoney übernehmen</h2></div></div>
        <p className="ms-muted">In StarMoney das Adressbuch als CSV exportieren und hier hochladen. Du siehst zuerst eine Vorschau. Vorhandene Empfänger (gleicher Name oder gleiche IBAN) werden nicht doppelt angelegt.</p>
        <ImportStarMoney /></section> : null}
      {bereich === "einstellungen" ? await Einstellungen({ programId: program.id, canManage }) : null}
    </div>
  </main>;
}

async function Rechnungen({ programId, status, canManage }: { programId: string; status?: string; canManage: boolean }) {
  const db = getDb();
  const today = dayKey(new Date());
  const filter = status === "DRAFT" || status === "ISSUED" || status === "OPEN" ? status : "ALL";
  const [invoices, parties, draftCount] = await Promise.all([
    db.msInvoice.findMany({
      where: { programId, ...(filter === "DRAFT" ? { status: "DRAFT" } : filter === "ISSUED" || filter === "OPEN" ? { status: "ISSUED" } : {}) },
      include: { payments: true, reminders: true },
      orderBy: [{ issueDate: { sort: "desc", nulls: "first" } }, { number: "desc" }, { recipientName: "asc" }],
      take: 300,
    }),
    canManage ? db.msBillingParty.findMany({ where: { programId, active: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    db.msInvoice.count({ where: { programId, status: "DRAFT" } }),
  ]);
  const shown = filter === "OPEN" ? invoices.filter((invoice) => openAmount(invoice) > 0) : invoices;
  const openTotal = invoices.reduce((sum, invoice) => sum + Math.max(0, openAmount(invoice)), 0);
  const nextMonth = today.slice(0, 7);
  const filters = [["ALL", "Alle"], ["DRAFT", `Entwürfe (${draftCount})`], ["OPEN", "Offen"], ["ISSUED", "Festgeschrieben"]];

  return <section className="work-panel">
    <div className="panel-heading"><div><FileText size={18} /><h2>Rechnungen</h2></div>
      {canManage ? <div className="ms-week-nav">
        <details className="popover"><summary className="button small primary"><Play size={15} />Rechnungslauf</summary>
          <form action={runBillingAction} className="popover-panel form-grid"><h3>Rechnungslauf</h3>
            <p className="ms-muted field-wide">Erstellt Entwürfe aus allen laufenden Verträgen. Monatstarife: ein Monatsbeitrag. Stundentarife: gehaltene Stunden laut Wochenplan. Schon abgerechnete Verträge werden übersprungen.</p>
            <Field label="Monat"><input type="month" name="period" required defaultValue={nextMonth} /></Field>
            <div className="form-actions field-wide"><SubmitButton>Entwürfe erstellen</SubmitButton></div>
          </form>
        </details>
        <details className="popover"><summary className="button small secondary"><Plus size={15} />Einzelrechnung</summary>
          <form action={createManualDraftAction} className="popover-panel form-grid"><h3>Einzelrechnung</h3>
            <Field label="Rechnungsempfänger" wide><select name="billingPartyId" required defaultValue="">{[<option key="" value="" disabled>Bitte wählen</option>, ...parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)]}</select></Field>
            <Field label="Leistung von"><input type="date" name="serviceFrom" required defaultValue={today} /></Field>
            <Field label="bis"><input type="date" name="serviceTo" /></Field>
            <div className="form-actions field-wide"><SubmitButton>Entwurf anlegen</SubmitButton></div>
          </form>
        </details>
      </div> : null}
    </div>
    <nav className="ms-tabs top-gap" aria-label="Filter">{filters.map(([key, label]) => <Link key={key} className={key === filter ? "button small primary" : "button small ghost"} href={`/abrechnung?status=${key}`}>{label}</Link>)}</nav>
    <p className="ms-muted">Offene Forderungen: <strong>{formatCents(openTotal)}</strong></p>
    {canManage && draftCount ? <form action={issueAllDraftsAction} className="inline-form top-gap">
      <label className="field"><span>Rechnungsdatum</span><input type="date" name="issueDate" defaultValue={today} /></label>
      <SubmitButton className="button small primary">Alle {draftCount} Entwürfe festschreiben</SubmitButton>
    </form> : null}
    {shown.length ? <div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Nummer</th><th>Empfänger</th><th>Zeitraum</th><th>Betrag</th><th>Zahlung</th><th>Fällig</th><th>Status</th></tr></thead><tbody>
      {shown.map((invoice) => {
        const state = invoiceState(invoice, today);
        return <tr key={invoice.id}>
          <td><Link className="row-link" href={`/abrechnung/${invoice.id}`}>{invoice.number ?? "Entwurf"}</Link></td>
          <td>{invoice.recipientName}</td>
          <td>{germanDate(invoice.serviceFrom)} – {germanDate(invoice.serviceTo)}</td>
          <td>{formatCents(invoice.totalCents)}</td>
          <td>{PAYMENT_METHODS[invoice.paymentMethod as keyof typeof PAYMENT_METHODS] ?? invoice.paymentMethod}</td>
          <td>{germanDate(invoice.dueDate)}</td>
          <td><span className={state.tone}>{state.label}</span></td>
        </tr>;
      })}
    </tbody></table></div> : <div className="panel-empty">Keine Rechnungen in dieser Ansicht.</div>}
  </section>;
}

async function Lastschrift({ programId, canManage }: { programId: string; canManage: boolean }) {
  const db = getDb();
  const [candidates, batches, settings] = await Promise.all([
    directDebitCandidates(db, programId),
    db.msDirectDebitBatch.findMany({ where: { programId }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.msInvoiceSettings.findUnique({ where: { programId } }),
  ]);
  const earliest = addDays(dayKey(new Date()), settings?.directDebitLeadDays ?? 5);
  return <section className="work-panel">
    <div className="panel-heading"><div><Landmark size={18} /><h2>Sammellastschrift für StarMoney</h2></div></div>
    <p className="ms-muted">Festgeschriebene Rechnungen mit Lastschrift werden zu einer SEPA-Datei ({settings?.sepaFormat ?? "pain.008.001.08"}) zusammengefasst. In StarMoney: Zahlungsverkehr → Sammelaufträge → Import, Datei wählen, prüfen und senden.</p>
    {!settings?.iban || !settings.creditorId ? <div className="panel-empty bordered top-gap">Zuerst unter <Link className="row-link" href="/abrechnung?bereich=einstellungen">Einstellungen</Link> deine IBAN und Gläubiger-ID eintragen.</div> : null}
    {canManage && candidates.length && settings?.iban && settings.creditorId ? <form action={createDirectDebitBatchAction} className="top-gap">
      <ul className="ms-lessons">{candidates.map((invoice) => <li key={invoice.id} className="ms-lesson">
        <label className="ms-time"><input type="checkbox" name="invoiceId" value={invoice.id} defaultChecked /> {invoice.number}</label>
        <span className="ms-who">{invoice.debtorName ?? invoice.recipientName} · Mandat {invoice.mandateReference}</span>
        <span className="ms-state">{formatCents(openAmount(invoice))}</span>
      </li>)}</ul>
      <div className="inline-form top-gap">
        <label className="field"><span>Fälligkeitstag (frühestens {germanDate(earliest)})</span><input type="date" name="collectionDate" required min={addDays(dayKey(new Date()), 1)} defaultValue={earliest} /></label>
        <SubmitButton className="button small primary">SEPA-Datei erstellen</SubmitButton>
      </div>
    </form> : <div className="panel-empty top-gap">Keine offenen Rechnungen mit Lastschrift.</div>}
    <h3 className="top-gap">Erstellte Dateien</h3>
    {batches.length ? <ul className="ms-lessons">{batches.map((batch) => <li key={batch.id} className="ms-lesson">
      <span className="ms-time">{germanDate(batch.collectionDate)}</span>
      <span className="ms-who">{batch.count} Lastschriften · {formatCents(batch.totalCents)} · {batch.format}</span>
      <span className="ms-state">erstellt {germanDate(batch.createdAt)}</span>
      <a className="button small secondary ms-actions" href={`/api/musikschule/lastschrift/${batch.id}`} download><Banknote size={15} />Datei laden</a>
    </li>)}</ul> : <p className="ms-muted">Noch keine.</p>}
  </section>;
}

async function Einstellungen({ programId, canManage }: { programId: string; canManage: boolean }) {
  const settings = await getDb().msInvoiceSettings.findUnique({ where: { programId } });
  const disabled = !canManage;
  return <section className="work-panel">
    <div className="panel-heading"><div><Settings size={18} /><h2>Absender, Bank und Rechnungsnummern</h2></div></div>
    <form action={saveInvoiceSettingsAction} className="form-grid top-gap">
      <fieldset disabled={disabled} className="form-grid field-wide ms-fieldset">
        <h3 className="field-wide">Absender (Pflichtangaben auf der Rechnung)</h3>
        <Field label="Name bzw. Firma" wide><input name="issuerName" required defaultValue={settings?.issuerName ?? ""} placeholder="z. B. Mobile Musikschule Vorname Nachname" /></Field>
        <Field label="Straße und Hausnummer" wide><input name="street" defaultValue={settings?.street ?? ""} /></Field>
        <Field label="PLZ"><input name="postalCode" inputMode="numeric" maxLength={5} defaultValue={settings?.postalCode ?? ""} /></Field>
        <Field label="Ort"><input name="city" defaultValue={settings?.city ?? ""} /></Field>
        <Field label="E-Mail"><input name="email" type="email" defaultValue={settings?.email ?? ""} /></Field>
        <Field label="Telefon"><input name="phone" defaultValue={settings?.phone ?? ""} /></Field>
        <Field label="Webseite"><input name="website" defaultValue={settings?.website ?? ""} /></Field>
        <Field label="Steuernummer" hint="Pflicht auf Rechnungen (oder USt-IdNr.)"><input name="taxNumber" defaultValue={settings?.taxNumber ?? ""} /></Field>
        <Field label="USt-IdNr. (falls vorhanden)"><input name="vatId" defaultValue={settings?.vatId ?? ""} /></Field>
        <h3 className="field-wide">Bank und Lastschrift</h3>
        <Field label="IBAN" wide><input name="iban" defaultValue={settings?.iban ?? ""} /></Field>
        <Field label="BIC (optional)"><input name="bic" defaultValue={settings?.bic ?? ""} /></Field>
        <Field label="Bank"><input name="bankName" defaultValue={settings?.bankName ?? ""} /></Field>
        <Field label="Gläubiger-Identifikationsnummer" hint="Von der Bundesbank, z. B. DE98ZZZ09999999999"><input name="creditorId" defaultValue={settings?.creditorId ?? ""} /></Field>
        <Field label="SEPA-Format für StarMoney"><select name="sepaFormat" defaultValue={settings?.sepaFormat ?? "pain.008.001.08"}>{Object.entries(SEPA_FORMATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field label="Vorlauf Lastschrift (Tage)"><input name="directDebitLeadDays" inputMode="numeric" defaultValue={settings?.directDebitLeadDays ?? 5} /></Field>
        <h3 className="field-wide">Rechnungen und Mahnungen</h3>
        <Field label="Präfix der Nummer" hint="Leer lassen ergibt 2027-0001"><input name="numberPrefix" defaultValue={settings?.numberPrefix ?? ""} placeholder="z. B. MS-" /></Field>
        <Field label="Zahlungsziel (Tage)"><input name="paymentTermDays" inputMode="numeric" defaultValue={settings?.paymentTermDays ?? 14} /></Field>
        <Field label="Mahngebühr ab 1. Mahnung (€)"><input name="reminderFee" inputMode="decimal" defaultValue={settings ? (settings.reminderFeeCents / 100).toFixed(2).replace(".", ",") : "0,00"} /></Field>
        <Field label="Einleitungstext" wide><textarea name="introText" rows={2} defaultValue={settings?.introText ?? ""} placeholder="z. B. Vielen Dank für das Vertrauen. Ich berechne für den Unterricht:" /></Field>
        <Field label="Fußzeile" wide><textarea name="footerText" rows={2} defaultValue={settings?.footerText ?? ""} /></Field>
        {canManage ? <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div> : null}
      </fieldset>
    </form>
  </section>;
}
