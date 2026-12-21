// Musikschule Phase 4: Druckansicht einer Rechnung oder Mahnung (A4). In Safari: Teilen → Drucken bzw. „Als PDF sichern“.
import { notFound, redirect } from "next/navigation";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { TAX_NOTES } from "@/musikschule/abrechnung";
import { germanDate } from "@/musikschule/abrechnung-anzeige";
import { openAmount } from "@/musikschule/abrechnung-service";
import { formatCents } from "@/musikschule/unterricht";
import { PrintButton } from "@/musikschule/components/print-button";

export const metadata = { title: "Rechnung drucken" };

export default async function DruckPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mahnung?: string }> }) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_FINANCIALS")) redirect("/today");
  const db = getDb();
  const invoice = await db.msInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { position: "asc" } }, payments: true, reminders: { orderBy: { level: "asc" } }, cancels: true, directDebitBatch: true } });
  if (!invoice) notFound();
  const settings = await db.msInvoiceSettings.findUnique({ where: { programId: invoice.programId } });
  const reminder = query.mahnung ? invoice.reminders.find((entry) => entry.level === Number(query.mahnung)) : undefined;
  const sender = settings ? [settings.issuerName, settings.street, [settings.postalCode, settings.city].filter(Boolean).join(" ")].filter(Boolean) : ["Absender fehlt – bitte Einstellungen ausfüllen"];
  const taxRules = [...new Set(invoice.lines.map((line) => line.taxRule))];
  const draft = invoice.status === "DRAFT";
  const title = reminder ? (reminder.level === 1 ? "Zahlungserinnerung" : `${reminder.level - 1}. Mahnung`) : invoice.kind === "CANCELLATION" ? "Stornorechnung" : "Rechnung";

  return <main className="ms-print">
    <div className="ms-print-toolbar"><PrintButton /></div>
    <article className="ms-sheet">
      {draft ? <div className="ms-draft-mark">ENTWURF – keine gültige Rechnung</div> : null}
      <header className="ms-sheet-head">
        <div className="ms-sender-line">{sender.join(" · ")}</div>
        <div className="ms-recipient">{[invoice.recipientName, ...invoice.recipientAddress.split("\n")].map((line, index) => <div key={index}>{line}</div>)}</div>
        <dl className="ms-meta">
          <div><dt>{title === "Rechnung" ? "Rechnungsnummer" : "Zu Rechnung"}</dt><dd>{invoice.number ?? "–"}</dd></div>
          <div><dt>{reminder ? "Datum" : "Rechnungsdatum"}</dt><dd>{germanDate(reminder?.date ?? invoice.issueDate)}</dd></div>
          {reminder ? <div><dt>Rechnungsdatum</dt><dd>{germanDate(invoice.issueDate)}</dd></div> : null}
          <div><dt>Leistungszeitraum</dt><dd>{germanDate(invoice.serviceFrom)} – {germanDate(invoice.serviceTo)}</dd></div>
          {settings?.taxNumber ? <div><dt>Steuernummer</dt><dd>{settings.taxNumber}</dd></div> : null}
          {settings?.vatId ? <div><dt>USt-IdNr.</dt><dd>{settings.vatId}</dd></div> : null}
        </dl>
      </header>

      <h1>{title}{invoice.number && title === "Rechnung" ? ` ${invoice.number}` : ""}</h1>
      {invoice.cancels ? <p>Diese Stornorechnung hebt die Rechnung {invoice.cancels.number} vom {germanDate(invoice.cancels.issueDate)} vollständig auf.</p> : null}

      {reminder ? <>
        <p>{reminder.level === 1 ? "sicher ist es Ihrer Aufmerksamkeit entgangen: Für die folgende Rechnung konnten wir noch keinen Zahlungseingang feststellen." : "trotz unserer Erinnerung ist die folgende Rechnung noch nicht beglichen."} Bitte überweisen Sie den offenen Betrag bis zum <strong>{germanDate(reminder.dueDate)}</strong>.</p>
        <table className="ms-lines"><tbody>
          <tr><td>Rechnung {invoice.number} vom {germanDate(invoice.issueDate)}</td><td className="num">{formatCents(invoice.totalCents)}</td></tr>
          {invoice.payments.length ? <tr><td>Bereits gezahlt</td><td className="num">−{formatCents(invoice.payments.reduce((sum, payment) => sum + payment.amountCents, 0))}</td></tr> : null}
          {invoice.reminders.filter((entry) => entry.level <= reminder.level && entry.feeCents).map((entry) => <tr key={entry.id}><td>Mahngebühr ({entry.level - 1}. Mahnung)</td><td className="num">{formatCents(entry.feeCents)}</td></tr>)}
          <tr className="total"><td>Offener Betrag</td><td className="num">{formatCents(openAmount({ ...invoice, reminders: invoice.reminders.filter((entry) => entry.level <= reminder.level) }))}</td></tr>
        </tbody></table>
        <p>Sollten Sie die Zahlung bereits veranlasst haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.</p>
      </> : <>
        {settings?.introText && invoice.kind === "INVOICE" ? <p>{settings.introText}</p> : null}
        <table className="ms-lines">
          <thead><tr><th>Pos.</th><th>Beschreibung</th><th className="num">Menge</th><th className="num">Einzelpreis</th><th className="num">Betrag</th></tr></thead>
          <tbody>
            {invoice.lines.map((line) => <tr key={line.id}><td>{line.position}</td><td>{line.description}{taxRules.length > 1 ? <sup>{line.taxRule === "EXEMPT_4_21" ? " 1" : " 2"}</sup> : null}</td><td className="num">{line.quantity.toLocaleString("de-DE")} {line.unit}</td><td className="num">{formatCents(line.unitPriceCents)}</td><td className="num">{formatCents(line.totalCents)}</td></tr>)}
            <tr className="total"><td colSpan={4}>Gesamtbetrag</td><td className="num">{formatCents(invoice.totalCents)}</td></tr>
          </tbody>
        </table>
        {taxRules.map((rule) => <p key={rule} className="ms-small">{taxRules.length > 1 ? (rule === "EXEMPT_4_21" ? "1 " : "2 ") : ""}{TAX_NOTES[rule]}</p>)}
        {invoice.kind === "INVOICE" ? (invoice.paymentMethod === "DIRECT_DEBIT"
          ? <p>Der Betrag wird {invoice.directDebitBatch ? `am ${germanDate(invoice.directDebitBatch.collectionDate)}` : "zum Fälligkeitstermin"} per SEPA-Lastschrift von Ihrem Konto {invoice.debtorIban ? `IBAN …${invoice.debtorIban.slice(-4)}` : ""} eingezogen. Mandatsreferenz: {invoice.mandateReference}{settings?.creditorId ? `, Gläubiger-ID: ${settings.creditorId}` : ""}.</p>
          : <p>Bitte überweisen Sie den Betrag bis zum <strong>{germanDate(invoice.dueDate)}</strong> unter Angabe der Rechnungsnummer{settings?.iban ? <> auf das Konto IBAN {settings.iban.replace(/(.{4})/g, "$1 ").trim()}{settings.bic ? `, BIC ${settings.bic}` : ""}{settings.bankName ? ` (${settings.bankName})` : ""}</> : null}.</p>) : null}
      </>}

      <footer className="ms-sheet-foot">
        {settings?.footerText ? <p>{settings.footerText}</p> : null}
        <p>{[settings?.issuerName, settings?.email, settings?.phone, settings?.website].filter(Boolean).join(" · ")}</p>
      </footer>
    </article>
  </main>;
}
