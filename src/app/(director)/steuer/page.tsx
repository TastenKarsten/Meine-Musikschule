// Musikschule Phase 5: Steuer – EÜR-Übersicht, Ausgaben mit Belegen, Fahrtenbuch und Export für WISO Steuer.
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeftRight, Calculator, Car, FileUp, Download, FileText, Mail, Paperclip, Plus, ReceiptEuro as Receipt, Route, ShoppingBag, Tag } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { germanDate } from "@/musikschule/abrechnung-anzeige";
import { EXPENSE_CATEGORIES, KM_RATE_CENTS, PURCHASE_CATEGORIES, SALE_KINDS, tripCostCents } from "@/musikschule/steuer";
import { addSuggestedTripsAction, deleteExpenseAction, deleteSaleAction, importEInvoicesAction, importTripsAction, deleteTripAction, saveExpenseAction, saveSaleAction, saveTripAction } from "@/musikschule/steuer-actions";
import { PAYMENT_KINDS, suggestTrips, tripsByMonth, yearReport } from "@/musikschule/steuer-service";
import { addDays, dayKey, formatCents } from "@/musikschule/unterricht";

export const metadata = { title: "Steuer" };

type Bereich = "uebersicht" | "ausgaben" | "handel" | "fahrten";
type Query = { bereich?: string; jahr?: string; bearbeiten?: string; von?: string; bis?: string; success?: string; error?: string };

const SMALL_BUSINESS_LIMIT_CENTS = 25_000_00;

export default async function SteuerPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_FINANCIALS")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Steuer.");
  const canManage = hasPermission(user, "MANAGE_FINANCIALS");
  const bereich: Bereich = query.bereich === "ausgaben" || query.bereich === "handel" || query.bereich === "fahrten" ? query.bereich : "uebersicht";
  const currentYear = Number(dayKey(new Date()).slice(0, 4));
  const year = /^\d{4}$/.test(query.jahr ?? "") ? Number(query.jahr) : currentYear;
  const db = getDb();
  const program = await getProgram(db);
  const report = await yearReport(db, program.id, year);
  const tabs = [
    { key: "uebersicht", label: "Übersicht (EÜR)", icon: Calculator },
    { key: "ausgaben", label: "Ausgaben", icon: Receipt },
    { key: "handel", label: "Käufe & Verkäufe", icon: ArrowLeftRight },
    { key: "fahrten", label: "Fahrtenbuch", icon: Car },
  ] as const;
  const link = (tab: string, y = year) => `/steuer?bereich=${tab}&jahr=${y}`;
  return <main className="content">
    <PageHeader eyebrow="Musikschule" title="Steuer" description="Einnahmen, Ausgaben und Fahrten für die Einnahmen-Überschuss-Rechnung, fertig für WISO Steuer." icon={Calculator}
      actions={<a className="button primary" href={`/api/musikschule/steuerexport/${year}`}><Download size={16} />Export {year} für WISO</a>} />
    <FlashMessage success={query.success} error={query.error} />
    <div className="ms-tax-bar">
      <nav className="ms-tabs" aria-label="Bereiche der Steuer">{tabs.map((tab) => <Link key={tab.key} className={tab.key === bereich ? "button small primary" : "button small secondary"} href={link(tab.key)}><tab.icon size={15} />{tab.label}</Link>)}</nav>
      <nav className="ms-tabs" aria-label="Jahr">{[currentYear - 2, currentYear - 1, currentYear].map((y) => <Link key={y} className={y === year ? "pill pill-active" : "pill"} href={link(bereich, y)}>{y}</Link>)}</nav>
    </div>
    <div className="top-gap">
      {bereich === "uebersicht" ? <Uebersicht report={report} /> : null}
      {bereich === "ausgaben" ? <Ausgaben report={report} canManage={canManage} editId={query.bearbeiten} /> : null}
      {bereich === "handel" ? <Handel report={report} canManage={canManage} /> : null}
      {bereich === "fahrten" ? await Fahrten({ programId: program.id, report, canManage, from: query.von, to: query.bis }) : null}
    </div>
  </main>;
}

type Report = Awaited<ReturnType<typeof yearReport>>;

function Uebersicht({ report }: { report: Report }) {
  const limitShare = Math.min(100, Math.round((report.smallBusinessTurnoverCents / SMALL_BUSINESS_LIMIT_CENTS) * 100));
  const categories = [...report.byCategory].sort((a, b) => b[1] - a[1]);
  return <>
    <div className="ms-kpis">
      <div className="ms-kpi"><small>Einnahmen</small><strong>{formatCents(report.incomeCents)}</strong><span>{report.incomeRows.length} Zahlungseingänge{report.sales.length ? `, ${report.sales.length === 1 ? "1 Verkauf" : `${report.sales.length} Verkäufe`}` : ""}</span></div>
      <div className="ms-kpi"><small>Ausgaben</small><strong>{formatCents(report.deductibleExpenseCents)}</strong><span>{report.expenses.length} Ausgaben{report.missingReceipts ? `, ${report.missingReceipts} ohne Beleg` : ""}</span></div>
      <div className="ms-kpi"><small>Fahrtkosten</small><strong>{formatCents(report.tripCents)}</strong><span>{report.tripKm.toLocaleString("de-DE")} km × {formatCents(KM_RATE_CENTS)}</span></div>
      <div className={report.resultCents < 0 ? "ms-kpi ms-kpi-result negative" : "ms-kpi ms-kpi-result"}><small>Überschuss</small><strong>{formatCents(report.resultCents)}</strong><span>ohne Abschreibungen</span></div>
    </div>
    <div className="ms-tax-grid top-gap">
      <section className="work-panel">
        <div className="panel-heading"><div><FileText size={18} /><h2>Einnahmen-Überschuss-Rechnung {report.year}</h2></div></div>
        <table className="ms-euer">
          <tbody>
            <tr className="ms-euer-head"><th colSpan={2}>Betriebseinnahmen (Kleinunternehmer, ohne Umsatzsteuer)</th></tr>
            <tr><td>Unterricht, steuerfrei nach § 4 Nr. 21 UStG</td><td className="num">{formatCents(report.incomeByRule.get("EXEMPT_4_21") ?? 0)}</td></tr>
            <tr><td>Übrige Umsätze nach § 19 UStG</td><td className="num">{formatCents(report.incomeByRule.get("SMALL_BUSINESS_19") ?? 0)}</td></tr>
            {report.goodsSalesCents ? <tr><td>Verkauf von Waren nach § 19 UStG</td><td className="num">{formatCents(report.goodsSalesCents)}</td></tr> : null}
            {report.assetSalesCents ? <tr><td>Verkauf gebrauchter Instrumente und Geräte</td><td className="num">{formatCents(report.assetSalesCents)}</td></tr> : null}
            <tr className="ms-euer-sum"><td>Summe Einnahmen</td><td className="num">{formatCents(report.incomeCents)}</td></tr>
            <tr className="ms-euer-head"><th colSpan={2}>Betriebsausgaben</th></tr>
            {categories.filter(([category]) => category !== "INSTRUMENT_AFA").map(([category, cents]) => <tr key={category}><td>{EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] ?? category}</td><td className="num">{formatCents(cents)}</td></tr>)}
            <tr><td>Fahrten mit privatem Pkw ({report.tripKm.toLocaleString("de-DE")} km)</td><td className="num">{formatCents(report.tripCents)}</td></tr>
            <tr className="ms-euer-sum"><td>Summe Ausgaben</td><td className="num">{formatCents(report.deductibleExpenseCents + report.tripCents)}</td></tr>
            <tr className="ms-euer-total"><td>Überschuss</td><td className="num">{formatCents(report.resultCents)}</td></tr>
          </tbody>
        </table>
        {report.depreciableCents ? <p className="ms-small-note ms-amber">Anschaffungen über 800 € ({formatCents(report.depreciableCents)}) sind nicht enthalten. Sie werden in WISO im Anlageverzeichnis über die Nutzungsdauer abgeschrieben.</p> : null}
      </section>
      <section className="work-panel">
        <div className="panel-heading"><div><Calculator size={18} /><h2>Kleinunternehmergrenze</h2></div></div>
        <p className="ms-muted">Umsätze nach § 19 UStG in {report.year}, einschließlich Warenverkauf. Unterricht nach § 4 Nr. 21 UStG und der Verkauf gebrauchter Instrumente aus der Musikschule zählen nicht mit. Grenze: 25.000 € im Vorjahr, 100.000 € im laufenden Jahr.</p>
        <div className="ms-meter" role="img" aria-label={`${limitShare} Prozent von 25.000 Euro`}><span style={{ width: `${limitShare}%` }} className={limitShare >= 80 ? "warn" : undefined} /></div>
        <p className="ms-meter-label"><strong>{formatCents(report.smallBusinessTurnoverCents)}</strong> von 25.000,00 € ({limitShare} %)</p>
        <div className="ms-wiso">
          <h3>So kommt es in WISO Steuer</h3>
          <ol>
            <li>Oben auf <strong>Export {report.year} für WISO</strong> tippen. Die ZIP-Datei enthält Übersicht, Einzelaufstellungen und alle Belege.</li>
            <li>In WISO Steuer die <strong>Anlage EÜR</strong> öffnen und die Summen aus <em>euer-uebersicht</em> übertragen.</li>
            <li>Fahrten als Fahrtkosten für <strong>nicht zum Betriebsvermögen gehörende Fahrzeuge</strong> eintragen.</li>
            <li>Belege aufbewahren. Die App ersetzt keine Steuerberatung.</li>
          </ol>
        </div>
      </section>
    </div>
  </>;
}

function Ausgaben({ report, canManage, editId }: { report: Report; canManage: boolean; editId?: string }) {
  const editing = editId ? report.expenses.find((expense) => expense.id === editId) : undefined;
  return <section className="work-panel">
    <div className="panel-heading"><div><Receipt size={18} /><h2>Ausgaben {report.year}</h2></div>
      {canManage ? <details className="popover wide" open={Boolean(editing)}><summary className="button small primary"><Plus size={15} />Neue Ausgabe</summary>
        <form action={saveExpenseAction} className="popover-panel form-grid" key={editing?.id ?? "neu"}>
          <h3>{editing ? "Ausgabe bearbeiten" : "Neue Ausgabe mit Beleg"}</h3>
          <input type="hidden" name="jahr" value={report.year} />
          {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
          <Field label="Datum der Zahlung"><input type="date" name="date" required defaultValue={dayKey(editing?.date ?? new Date())} /></Field>
          <Field label="Betrag (brutto)"><input name="amount" inputMode="decimal" required placeholder="z. B. 24,90" defaultValue={editing ? (editing.amountCents / 100).toFixed(2).replace(".", ",") : ""} /></Field>
          <Field label="Kategorie" wide><select name="category" defaultValue={editing?.category ?? "NOTEN_LITERATUR"}>{Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Beschreibung" wide><input name="description" required defaultValue={editing?.description ?? ""} placeholder="z. B. Klavierschule Band 2" /></Field>
          <Field label="Lieferant"><input name="vendor" defaultValue={editing?.vendor ?? ""} placeholder="z. B. Musikhaus" /></Field>
          <Field label="Bezahlt per"><select name="paymentMethod" defaultValue={editing?.paymentMethod ?? "TRANSFER"}>{Object.entries(PAYMENT_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label={editing?.receipt ? "Beleg ersetzen" : "Beleg (Foto oder PDF)"} hint="Auf dem iPhone direkt fotografieren" wide><input type="file" name="receipt" accept="image/*,application/pdf" /></Field>
          <Field label="Notiz" wide><input name="notes" defaultValue={editing?.notes ?? ""} /></Field>
          <div className="form-actions field-wide">{editing ? <Link className="button ghost" href={`/steuer?bereich=ausgaben&jahr=${report.year}`}>Abbrechen</Link> : null}<SubmitButton>Speichern</SubmitButton></div>
        </form></details> : null}
    </div>
    {report.expenses.length ? <ul className="ms-expenses">{[...report.expenses].reverse().map((expense) => <li key={expense.id} className="ms-expense">
      <span className="ms-expense-date">{germanDate(expense.date)}</span>
      <span className="ms-expense-main"><strong>{expense.description}</strong><small>{[EXPENSE_CATEGORIES[expense.category as keyof typeof EXPENSE_CATEGORIES] ?? expense.category, expense.vendor].filter(Boolean).join(" · ")}</small></span>
      <span className="ms-expense-amount">{formatCents(expense.amountCents)}</span>
      <span className="ms-actions">
        {expense.receipt ? <a className="button small ghost" href={`/api/musikschule/beleg/${expense.id}`} target="_blank" rel="noreferrer"><Paperclip size={14} />Beleg</a> : <span className="pill pill-missing">ohne Beleg</span>}
        {canManage ? <><Link className="button small ghost" href={`/steuer?bereich=ausgaben&jahr=${report.year}&bearbeiten=${expense.id}`}>Bearbeiten</Link>
          <form action={deleteExpenseAction}><input type="hidden" name="id" value={expense.id} /><input type="hidden" name="jahr" value={report.year} /><SubmitButton className="button small ghost">Löschen</SubmitButton></form></> : null}
      </span>
    </li>)}</ul> : <div className="panel-empty">Noch keine Ausgaben in {report.year}.</div>}
  </section>;
}

const euro = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

function Handel({ report, canManage }: { report: Report; canManage: boolean }) {
  const purchases = report.expenses.filter((expense) => (PURCHASE_CATEGORIES as readonly string[]).includes(expense.category));
  const purchaseCents = purchases.reduce((sum, expense) => sum + expense.amountCents, 0);
  const today = dayKey(new Date());
  const hidden = <><input type="hidden" name="jahr" value={report.year} /><input type="hidden" name="bereich" value="handel" /></>;
  const saleFields = (sale?: Report["sales"][number]) => <>
    <Field label="Datum"><input type="date" name="date" required defaultValue={dayKey(sale?.date ?? new Date())} /></Field>
    <Field label="Betrag erhalten"><input name="amount" inputMode="decimal" required placeholder="z. B. 12,50" defaultValue={sale ? euro(sale.amountCents) : ""} /></Field>
    <Field label="Art" wide><select name="kind" defaultValue={sale?.kind ?? "WARE"}>{Object.entries(SALE_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <Field label="Was wurde verkauft?" wide><input name="description" required defaultValue={sale?.description ?? ""} placeholder="z. B. Klavierschule Band 1" /></Field>
    <Field label="Käufer" hint="freiwillig"><input name="buyer" defaultValue={sale?.buyer ?? ""} /></Field>
    <Field label="Bezahlt per"><select name="paymentMethod" defaultValue={sale?.paymentMethod ?? "CASH"}>{Object.entries(PAYMENT_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <Field label="Notiz" wide><input name="notes" defaultValue={sale?.notes ?? ""} /></Field>
  </>;
  return <>
    <div className="ms-kpis">
      <div className="ms-kpi"><small>Käufe</small><strong>{formatCents(purchaseCents)}</strong><span>{purchases.length === 1 ? "1 Einkauf" : `${purchases.length} Einkäufe`} für die Musikschule</span></div>
      <div className="ms-kpi"><small>Verkäufe</small><strong>{formatCents(report.salesCents)}</strong><span>{report.sales.length === 1 ? "1 Verkauf" : `${report.sales.length} Verkäufe`}</span></div>
      <div className="ms-kpi"><small>davon Waren</small><strong>{formatCents(report.goodsSalesCents)}</strong><span>zählt zur Kleinunternehmergrenze</span></div>
      <div className="ms-kpi"><small>davon gebrauchte Instrumente</small><strong>{formatCents(report.assetSalesCents)}</strong><span>Abgang in WISO buchen</span></div>
    </div>
    <div className="ms-tax-grid ms-trade-grid top-gap">
      <section className="work-panel">
        <div className="panel-heading"><div><Tag size={18} /><h2>Verkäufe {report.year}</h2></div>
          {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Verkauf erfassen</summary>
            <form action={saveSaleAction} className="popover-panel form-grid"><h3>Verkauf erfassen</h3>{hidden}{saleFields()}
              <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
            </form></details> : null}
        </div>
        <p className="ms-muted">Was du an Schüler oder andere verkaufst. Der Betrag zählt als Einnahme ohne Umsatzsteuer (Kleinunternehmer).</p>
        {report.sales.length ? <ul className="ms-expenses top-gap">{[...report.sales].reverse().map((sale) => <li key={sale.id} className="ms-expense">
          <span className="ms-expense-date">{germanDate(sale.date)}</span>
          <span className="ms-expense-main"><strong>{sale.description}</strong><small>{[sale.kind === "ANLAGE" ? "Gebrauchtes Instrument/Gerät" : "Ware", sale.buyer, PAYMENT_KINDS[sale.paymentMethod as keyof typeof PAYMENT_KINDS]].filter(Boolean).join(" · ")}</small></span>
          <span className="ms-expense-amount">{formatCents(sale.amountCents)}</span>
          <span className="ms-actions">{canManage ? <details className="popover wide"><summary className="button small ghost">Bearbeiten</summary>
            <form action={saveSaleAction} className="popover-panel form-grid"><h3>Verkauf bearbeiten</h3><input type="hidden" name="id" value={sale.id} />{hidden}{saleFields(sale)}
              <div className="form-actions field-wide"><button type="submit" formAction={deleteSaleAction} className="button ghost">Löschen</button><SubmitButton>Speichern</SubmitButton></div>
            </form></details> : null}</span>
        </li>)}</ul> : <div className="panel-empty">Noch keine Verkäufe in {report.year}.</div>}
      </section>
      <section className="work-panel">
        <div className="panel-heading"><div><ShoppingBag size={18} /><h2>Käufe {report.year}</h2></div>
          {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Kauf erfassen</summary>
            <form action={saveExpenseAction} className="popover-panel form-grid"><h3>Kauf mit Beleg</h3>{hidden}
              <Field label="Datum der Zahlung"><input type="date" name="date" required defaultValue={today} /></Field>
              <Field label="Betrag (brutto)"><input name="amount" inputMode="decimal" required placeholder="z. B. 24,90" /></Field>
              <Field label="Was wurde gekauft?" wide><select name="category" defaultValue="WAREN">{PURCHASE_CATEGORIES.map((value) => <option key={value} value={value}>{EXPENSE_CATEGORIES[value]}</option>)}</select></Field>
              <Field label="Beschreibung" wide><input name="description" required placeholder="z. B. 10 Notenhefte zum Weiterverkauf" /></Field>
              <Field label="Lieferant"><input name="vendor" placeholder="z. B. Musikhaus" /></Field>
              <Field label="Bezahlt per"><select name="paymentMethod" defaultValue="TRANSFER">{Object.entries(PAYMENT_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
              <Field label="Beleg (Foto oder PDF)" hint="Auf dem iPhone direkt fotografieren" wide><input type="file" name="receipt" accept="image/*,application/pdf" /></Field>
              <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
            </form></details> : null}
        </div>
        {canManage ? <form action={importEInvoicesAction} className="ms-einvoice">{hidden}
          <label className="ms-dropzone"><Mail size={22} /><span><strong>E-Rechnung importieren</strong><small>E-Mail aus Apple Mail hierher ziehen oder XRechnung/ZUGFeRD (PDF, XML) wählen. Mehrere auf einmal gehen auch.</small></span>
            <input type="file" name="files" multiple required accept=".eml,message/rfc822,application/pdf,.pdf,application/xml,text/xml,.xml" /></label>
          <div className="ms-einvoice-row"><select name="category" defaultValue="WAREN" aria-label="Kategorie für importierte Rechnungen">{PURCHASE_CATEGORIES.map((value) => <option key={value} value={value}>{EXPENSE_CATEGORIES[value]}</option>)}</select><SubmitButton>Importieren</SubmitButton></div>
        </form> : null}
        <p className="ms-muted top-gap">Käufe sind dieselben Einträge wie unter Ausgaben und werden nur einmal gezählt.</p>
        {purchases.length ? <ul className="ms-expenses top-gap">{[...purchases].reverse().map((expense) => <li key={expense.id} className="ms-expense">
          <span className="ms-expense-date">{germanDate(expense.date)}</span>
          <span className="ms-expense-main"><strong>{expense.description}</strong><small>{[EXPENSE_CATEGORIES[expense.category as keyof typeof EXPENSE_CATEGORIES], expense.vendor].filter(Boolean).join(" · ")}</small></span>
          <span className="ms-expense-amount">{formatCents(expense.amountCents)}</span>
          <span className="ms-actions">
            {expense.receipt ? <a className="button small ghost" href={`/api/musikschule/beleg/${expense.id}`} target="_blank" rel="noreferrer"><Paperclip size={14} />Beleg</a> : <span className="pill pill-missing">ohne Beleg</span>}
            {canManage ? <Link className="button small ghost" href={`/steuer?bereich=ausgaben&jahr=${report.year}&bearbeiten=${expense.id}`}>Bearbeiten</Link> : null}
          </span>
        </li>)}</ul> : <div className="panel-empty">Noch keine Käufe in {report.year}.</div>}
      </section>
    </div>
  </>;
}

async function Fahrten({ programId, report, canManage, from, to }: { programId: string; report: Report; canManage: boolean; from?: string; to?: string }) {
  const today = dayKey(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const rangeFrom = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : monthStart;
  const rangeTo = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : addDays(today, -1) < rangeFrom ? rangeFrom : addDays(today, -1);
  const suggestions = canManage ? await suggestTrips(getDb(), programId, rangeFrom, rangeTo) : [];
  const locations = await getDb().msLocation.findMany({ where: { programId, active: true }, orderBy: { name: "asc" } });
  return <>
    <div className="ms-tax-grid ms-trade-grid">
      <section className="work-panel">
        <div className="panel-heading"><div><Calculator size={18} /><h2>Für WISO Steuer {report.year}</h2></div>
          <a className="button small secondary" href={`/api/musikschule/fahrtenbuch/${report.year}`}><Download size={15} />Fahrtenbuch als Datei</a></div>
        <div className="ms-wiso-km"><strong>{report.tripKm.toLocaleString("de-DE")} km</strong><span>= {formatCents(report.tripCents)} bei {formatCents(KM_RATE_CENTS)} je km</span></div>
        <p className="ms-muted">In WISO Steuer in der <strong>Anlage EÜR</strong> bei den Fahrtkosten für Fahrzeuge, die <strong>nicht zum Betriebsvermögen</strong> gehören, die Kilometer eintragen. WISO übernimmt keine Fahrtenbuch-Datei, die Summe reicht. Das Fahrtenbuch hier ist dein Nachweis fürs Finanzamt.</p>
        <table className="ms-euer ms-months"><thead><tr><th>Monat</th><th className="num">Fahrten</th><th className="num">km</th><th className="num">Betrag</th></tr></thead>
          <tbody>{tripsByMonth(report.trips).filter((month) => month.count).map((month) => <tr key={month.month}><td>{new Date(Date.UTC(report.year, month.month - 1, 15)).toLocaleDateString("de-DE", { month: "long" })}</td><td className="num">{month.count}</td><td className="num">{month.km.toLocaleString("de-DE")}</td><td className="num">{formatCents(month.cents)}</td></tr>)}
            <tr className="ms-euer-sum"><td>Summe</td><td className="num">{report.trips.length}</td><td className="num">{report.tripKm.toLocaleString("de-DE")}</td><td className="num">{formatCents(report.tripCents)}</td></tr></tbody></table>
      </section>
      {canManage ? <section className="work-panel">
        <div className="panel-heading"><div><FileUp size={18} /><h2>Fahrten aus Datei übernehmen</h2></div></div>
        <p className="ms-muted">Aus einer Fahrtenbuch-App, aus Excel oder einem anderen Fahrtenbuch als CSV. Erkannt werden Spalten wie Datum, km (oder Kilometerstand Beginn und Ende), Zweck, Von, Nach und Fahrtart. Privatfahrten und Arbeitswege werden ausgelassen, doppelte Fahrten nur einmal übernommen.</p>
        <form action={importTripsAction} className="ms-einvoice"><input type="hidden" name="jahr" value={report.year} />
          <label className="ms-dropzone"><FileUp size={22} /><span><strong>CSV-Datei wählen</strong><small>Semikolon oder Komma, aus Excel „CSV (Trennzeichen-getrennt)“</small></span>
            <input type="file" name="file" required accept=".csv,text/csv,text/plain" /></label>
          <div className="form-actions"><SubmitButton>Datei übernehmen</SubmitButton></div>
        </form>
      </section> : null}
    </div>

    {canManage ? <section className="work-panel top-gap">
      <div className="panel-heading"><div><Route size={18} /><h2>Fahrten aus dem Stundenplan</h2></div></div>
      <form className="ms-inline-range" action="/steuer"><input type="hidden" name="bereich" value="fahrten" /><input type="hidden" name="jahr" value={report.year} />
        <label>von <input type="date" name="von" defaultValue={rangeFrom} /></label><label>bis <input type="date" name="bis" defaultValue={rangeTo} /></label><button className="button small secondary" type="submit">Anzeigen</button></form>
      <p className="ms-muted">Je Tag und Unterrichtsort eine Hin- und Rückfahrt (2 × Entfernung aus den Stammdaten). Fahrten mehrerer Orte an einem Tag bitte nach dem Übernehmen zusammenfassen und die Kilometer anpassen.</p>
      {suggestions.length ? <>
        <ul className="ms-expenses top-gap">{suggestions.map((suggestion) => <li key={`${suggestion.date}-${suggestion.locationId}`} className="ms-expense">
          <span className="ms-expense-date">{suggestion.date.split("-").reverse().join(".")}</span>
          <span className="ms-expense-main"><strong>{suggestion.route}</strong><small>{suggestion.purpose}</small></span>
          <span className="ms-expense-amount">{suggestion.distanceKm.toLocaleString("de-DE")} km</span><span />
        </li>)}</ul>
        <form action={addSuggestedTripsAction} className="form-actions top-gap"><input type="hidden" name="from" value={rangeFrom} /><input type="hidden" name="to" value={rangeTo} /><input type="hidden" name="jahr" value={report.year} />
          <SubmitButton>{suggestions.length} Fahrten übernehmen</SubmitButton></form>
      </> : <div className="panel-empty">Keine neuen Fahrten in diesem Zeitraum. Für Vorschläge braucht der Unterrichtsort eine Entfernung in den Stammdaten.</div>}
    </section> : null}

    <section className="work-panel top-gap">
      <div className="panel-heading"><div><Car size={18} /><h2>Fahrtenbuch {report.year}</h2></div>
        {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Fahrt eintragen</summary>
          <form action={saveTripAction} className="popover-panel form-grid"><h3>Fahrt eintragen</h3><input type="hidden" name="jahr" value={report.year} />
            <Field label="Datum"><input type="date" name="date" required defaultValue={today} /></Field>
            <Field label="Kilometer (gesamt)"><input name="distanceKm" inputMode="decimal" required placeholder="z. B. 18,4" /></Field>
            <Field label="Zweck" wide><input name="purpose" required placeholder="z. B. Unterricht, Einkauf Noten, Fortbildung" /></Field>
            <Field label="Strecke" wide><input name="route" required placeholder="Wohnung – Ziel – Wohnung" /></Field>
            <Field label="Unterrichtsort"><select name="locationId" defaultValue=""><option value="">–</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></Field>
            <Field label="Notiz"><input name="notes" /></Field>
            <div className="form-actions field-wide"><SubmitButton>Eintragen</SubmitButton></div>
          </form></details> : null}
      </div>
      <p className="ms-muted">{report.trips.length} Fahrten · {report.tripKm.toLocaleString("de-DE")} km · {formatCents(report.tripCents)} ({formatCents(KM_RATE_CENTS)} je km)</p>
      {report.trips.length ? <ul className="ms-expenses top-gap">{[...report.trips].reverse().map((trip) => <li key={trip.id} className="ms-expense">
        <span className="ms-expense-date">{germanDate(trip.date)}</span>
        <span className="ms-expense-main"><strong>{trip.route}</strong><small>{trip.purpose}{trip.source === "SCHEDULE" ? " · aus Stundenplan" : trip.source === "IMPORT" ? " · importiert" : ""}</small></span>
        <span className="ms-expense-amount">{trip.distanceKm.toLocaleString("de-DE")} km<small>{formatCents(tripCostCents(trip.distanceKm))}</small></span>
        <span className="ms-actions">{canManage ? <details className="popover wide"><summary className="button small ghost">Bearbeiten</summary>
          <form action={saveTripAction} className="popover-panel form-grid"><h3>Fahrt bearbeiten</h3><input type="hidden" name="id" value={trip.id} /><input type="hidden" name="jahr" value={report.year} /><input type="hidden" name="locationId" value={trip.locationId ?? ""} />
            <Field label="Datum"><input type="date" name="date" required defaultValue={dayKey(trip.date)} /></Field>
            <Field label="Kilometer"><input name="distanceKm" inputMode="decimal" required defaultValue={String(trip.distanceKm).replace(".", ",")} /></Field>
            <Field label="Zweck" wide><input name="purpose" required defaultValue={trip.purpose} /></Field>
            <Field label="Strecke" wide><input name="route" required defaultValue={trip.route} /></Field>
            <Field label="Notiz" wide><input name="notes" defaultValue={trip.notes ?? ""} /></Field>
            <div className="form-actions field-wide"><button type="submit" formAction={deleteTripAction} className="button ghost">Löschen</button><SubmitButton>Speichern</SubmitButton></div>
          </form></details> : null}</span>
      </li>)}</ul> : <div className="panel-empty">Noch keine Fahrten in {report.year}.</div>}
    </section>
  </>;
}
