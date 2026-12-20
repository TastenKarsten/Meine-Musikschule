import Link from "next/link";
import { CircleDollarSign, Plus, Search, Upload, UsersRound, WalletCards } from "lucide-react";
import { redirect } from "next/navigation";
import { postGroupAssessmentAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { getDb } from "@/lib/db";
import { assessmentBatches, financialSummary, studentBalances } from "@/lib/financial-reports";
import { formatDate, formatFinancialAmount } from "@/lib/format";
import { getProgramContext } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";
import { MUSIKSCHULE_MODULE } from "@/musikschule/config";

export const metadata = { title: "Finanzen" };
export const dynamic = "force-dynamic";

export default async function FinancialsPage({ searchParams }: { searchParams: Promise<{ q?: string; group?: string; standing?: string; success?: string; error?: string }> }) {
  const [params, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_FINANCIALS")) redirect("/today?error=Financial%20access%20is%20not%20available%20for%20this%20account.");
  const db = getDb();
  const { program, operatingPeriod } = await getProgramContext(db);
  const groupId = params.group ?? "";
  const q = params.q?.trim().toLowerCase() ?? "";
  const standing = params.standing ?? "";
  const canManage = hasPermission(user, "MANAGE_FINANCIALS");
  const [summaryRows, balanceRows, groups, recentEntries, batches] = await Promise.all([
    financialSummary(db, program.id, operatingPeriod.id),
    studentBalances(db, program.id, groupId),
    db.group.findMany({
      where: { programId: program.id, active: true },
      include: { memberships: { where: { endedAt: null, person: { studentProfile: { isNot: null } } }, select: { id: true } } },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
    }),
    db.financialEntry.findMany({
      where: { programId: program.id },
      include: { person: true, group: true, reversedBy: { select: { id: true } } },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      take: 10,
    }),
    assessmentBatches(db, program.id),
  ]);
  const summary = summaryRows[0];
  const balances = balanceRows.filter((row) => {
    const matchesSearch = !q || row.personName.toLowerCase().includes(q) || row.schoolStudentId?.toLowerCase().includes(q);
    const balance = Number(row.balance);
    const matchesStanding = !standing || (standing === "due" && balance > 0.004) || (standing === "credit" && balance < -0.004) || (standing === "settled" && Math.abs(balance) <= 0.004);
    return matchesSearch && matchesStanding;
  });
  const today = new Date().toISOString().slice(0, 10);

  return <main className="content">
    <PageHeader eyebrow={`Aktueller Zeitraum · ${operatingPeriod.label}`} title="Finanzen" description="Schülerkonten, Zahlungen, Gutschriften, Kontoauszüge und Gruppenforderungen." icon={WalletCards} actions={canManage ? <>{MUSIKSCHULE_MODULE.cuttimeImport ? <Link className="button secondary" href="/financials/import-cuttime-balances"><Upload size={16} />Salden aus CutTime importieren</Link> : null}<details className="popover wide"><summary className="button primary"><UsersRound size={16} />Gruppe belasten</summary><form action={postGroupAssessmentAction} className="popover-panel form-grid"><h3>Gruppenforderung buchen</h3><Field label="Gruppe" wide><select name="groupId" required defaultValue=""><option value="" disabled>Gruppe wählen</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name} · {group.memberships.length} students</option>)}</select></Field><Field label="Beschreibung" wide><input name="description" required placeholder="Gebühr Konzertkleidung" /></Field><Field label="Betrag je Schüler"><input name="amount" type="number" min="0.01" step="0.01" required /></Field><Field label="Buchungsdatum"><input name="occurredAt" type="date" defaultValue={today} required /></Field><Field label="Fälligkeitsdatum"><input name="dueDate" type="date" /></Field><div className="form-actions field-wide"><SubmitButton>Forderung buchen</SubmitButton></div><p className="privacy-copy field-wide">Damit wird für jeden aktiven Schüler der Gruppe eine eigene, dauerhafte Forderung gebucht.</p></form></details></> : undefined} />
    <FlashMessage {...params} />
    <section className="metric-strip financial-metrics"><div><span>Offen</span><strong>{formatFinancialAmount(summary.outstandingTotal)}</strong><small>{summary.positiveBalanceCount} Konten mit offenem Saldo</small></div><div><span>Guthaben</span><strong>{formatFinancialAmount(summary.creditBalanceTotal)}</strong><small>Verfügbares Guthaben</small></div><div><span>Aktuelle Forderungen</span><strong>{formatFinancialAmount(summary.currentCharges)}</strong><small>{operatingPeriod.label}</small></div><div><span>Zahlungen + Gutschriften</span><strong>{formatFinancialAmount(summary.currentPaymentsAndCredits)}</strong><small>{operatingPeriod.label}</small></div></section>
    <form className="filter-bar" method="get"><label className="search-control"><Search size={17} /><input name="q" defaultValue={params.q ?? ""} placeholder="Schüler oder Nummer suchen" /></label><select name="group" defaultValue={groupId}><option value="">Alle Gruppen</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><select name="standing" defaultValue={standing}><option value="">Alle Salden</option><option value="due">Offener Saldo</option><option value="settled">Ausgeglichen</option><option value="credit">Guthaben</option></select><button className="button secondary" type="submit">Filtern</button>{q || groupId || standing ? <Link className="text-link" href="/financials">Leeren</Link> : null}</form>
    <div className="dashboard-grid financial-grid">
      <section className="work-panel span-2"><div className="panel-heading"><div><CircleDollarSign size={18} /><h2>Schülerkonten</h2></div><span className="muted-copy">{balances.length} shown</span></div><div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Schüler</th><th>Klassenstufe</th><th>Gruppen</th><th>Aktivität</th><th className="amount-cell">Saldo</th><th aria-label="Offen" /></tr></thead><tbody>{balances.map((row) => <tr key={row.personId}><td><Link className="primary-cell" href={`/financials/${row.personId}`}><span className="avatar">{row.personName.split(", ").map((part) => part[0]).join("")}</span><span><strong>{row.personName}</strong><small>{row.schoolStudentId ?? "Keine Schülernummer"}</small></span></Link></td><td>{row.grade}</td><td>{row.groups || "—"}</td><td>{row.entryCount ? `${row.entryCount} entries · ${formatDate(row.lastActivityAt)}` : "Keine Einträge"}</td><td className={`amount-cell balance-${Number(row.balance) > 0.004 ? "due" : Number(row.balance) < -0.004 ? "credit" : "settled"}`}>{formatFinancialAmount(row.balance)}</td><td><Link className="row-link" href={`/financials/${row.personId}`}>Kontoauszug</Link></td></tr>)}</tbody></table>{balances.length === 0 ? <div className="panel-empty">Keine Schülerkonten passen zu diesen Filtern.</div> : null}</div></section>
      <section className="work-panel"><div className="panel-heading"><div><Plus size={18} /><h2>Letzte Aktivität</h2></div></div><div className="financial-activity-list">{recentEntries.map((entry) => <Link href={`/financials/${entry.personId}`} key={entry.id}><span><strong>{entry.description}</strong><small>{entry.person.lastName}, {entry.person.firstName}{entry.group ? ` · ${entry.group.name}` : ""}</small></span><span className={Number(entry.amount) > 0 ? "ledger-debit" : "ledger-credit"}>{formatFinancialAmount(entry.amount)}</span></Link>)}{recentEntries.length === 0 ? <div className="panel-empty">Noch keine Buchungen.</div> : null}</div></section>
      <section className="work-panel span-2"><div className="panel-heading"><div><UsersRound size={18} /><h2>Verlauf der Sammelforderungen</h2></div></div><div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Gebucht</th><th>Gruppe</th><th>Beschreibung</th><th>Schüler</th><th className="amount-cell">Je Schüler</th><th className="amount-cell">Summe</th></tr></thead><tbody>{batches.slice(0, 12).map((batch) => <tr key={batch.batchId}><td>{formatDate(batch.occurredAt)}</td><td><Link className="row-link" href={`/groups/${batch.groupId}`}>{batch.groupName}</Link></td><td>{batch.description}{batch.reversedCount ? <small className="cell-subtitle">{batch.reversedCount} reversed</small> : null}</td><td>{batch.studentCount}</td><td className="amount-cell">{formatFinancialAmount(batch.amountPerStudent)}</td><td className="amount-cell">{formatFinancialAmount(batch.totalAssessed)}</td></tr>)}</tbody></table>{batches.length === 0 ? <div className="panel-empty">Keine Gruppenforderungen gebucht.</div> : null}</div></section>
    </div>
  </main>;
}
