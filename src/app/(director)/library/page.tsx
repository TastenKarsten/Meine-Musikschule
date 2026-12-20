import Link from "next/link";
import { BookCopy, Clock3, Music2, Plus, Search, Upload } from "lucide-react";
import { redirect } from "next/navigation";
import { createLibraryItemAction } from "@/app/library-actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { LibraryItemStatus } from "@/generated/prisma/client";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatDate, titleCase } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { MUSIKSCHULE_MODULE } from "@/musikschule/config";

export const metadata = { title: "Notenbibliothek" };
export const dynamic = "force-dynamic";

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; category?: string; success?: string; error?: string }> }) {
  const [params, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_LIBRARY")) redirect("/today?error=Music%20library%20access%20is%20not%20available%20for%20this%20account.");
  const db = getDb();
  const program = await getProgram(db);
  const q = params.q?.trim() ?? "";
  const status = params.status ?? "";
  const category = params.category ?? "";
  const canManage = hasPermission(user, "MANAGE_LIBRARY");
  const [items, categoryRows, totals] = await Promise.all([
    db.libraryItem.findMany({
      where: {
        programId: program.id,
        ...(status ? { status: status as LibraryItemStatus } : {}),
        ...(category ? { category } : {}),
        ...(q ? { OR: [{ title: { contains: q } }, { composer: { contains: q } }, { arranger: { contains: q } }, { publisher: { contains: q } }, { catalogNumber: { contains: q } }] } : {}),
      },
      include: {
        loans: { where: { returnedAt: null, status: "CHECKED_OUT" }, orderBy: { checkedOutAt: "desc" }, take: 1 },
        componentNotes: { where: { resolvedAt: null, status: { in: ["MISSING", "DAMAGED"] } }, select: { id: true } },
        _count: { select: { performanceRecords: true, resources: true } },
      },
      orderBy: [{ title: "asc" }, { composer: "asc" }],
    }),
    db.libraryItem.findMany({ where: { programId: program.id, category: { not: null } }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } }),
    db.libraryItem.groupBy({ by: ["status"], where: { programId: program.id }, _count: { _all: true } }),
  ]);
  const count = (value: LibraryItemStatus) => totals.find((row) => row.status === value)?._count._all ?? 0;
  const overdue = items.filter((item) => item.loans[0]?.expectedReturnAt && item.loans[0].expectedReturnAt < new Date()).length;

  return <main className="content">
    <PageHeader eyebrow="Komplette Notensätze" title="Notenbibliothek" description="Katalog, Ausleihen, fehlende Stimmen, Ressourcen und Aufführungen." icon={BookCopy} actions={canManage ? <>{MUSIKSCHULE_MODULE.cuttimeImport ? <Link className="button secondary" href="/library/import"><Upload size={16} />Notenbibliothek aus CutTime importieren</Link> : null}<details className="popover wide"><summary className="button primary"><Plus size={17} />Noten hinzufügen</summary><form action={createLibraryItemAction} className="popover-panel form-grid library-item-form"><h3>Neuer Notensatz</h3><Field label="Titel" wide><input name="title" required autoFocus /></Field><Field label="Komponist"><input name="composer" /></Field><Field label="Bearbeitung"><input name="arranger" /></Field><Field label="Verlag"><input name="publisher" /></Field><Field label="Klassenstufe"><input name="grade" placeholder="2.5" /></Field><Field label="Kategorie"><input name="category" placeholder="Blasorchester" /></Field><Field label="Katalognummer"><input name="catalogNumber" /></Field><Field label="Aufbewahrungsort"><input name="storageLocation" placeholder="Regal B-4" /></Field><Field label="Angeschafft"><input name="acquisitionDate" type="date" /></Field><Field label="Bezugsquelle"><input name="acquisitionSource" /></Field><Field label="Anschaffungskosten"><input name="acquisitionCost" type="number" min="0" step="0.01" /></Field><Field label="Bemerkungen" wide hint="Keine Schülerdaten in Bibliotheksnotizen eingeben."><textarea name="comments" rows={3} /></Field><div className="form-actions field-wide"><SubmitButton>Zur Bibliothek hinzufügen</SubmitButton></div></form></details></> : undefined} />
    <FlashMessage {...params} />
    <section className="metric-strip library-metrics"><div><span>Erfasste Notensätze</span><strong>{totals.reduce((sum, row) => sum + row._count._all, 0)}</strong><small>Komplette Sätze</small></div><div><span>Verfügbar</span><strong>{count(LibraryItemStatus.AVAILABLE)}</strong><small>Bereit zum Verleih</small></div><div><span>Verliehen</span><strong>{count(LibraryItemStatus.ON_LOAN)}</strong><small>{overdue} überfällig in dieser Ansicht</small></div><div><span>Erfordert Aufmerksamkeit</span><strong>{count(LibraryItemStatus.INCOMPLETE) + count(LibraryItemStatus.MISSING)}</strong><small>Unvollständig oder fehlend</small></div></section>
    <form className="filter-bar" method="get"><label className="search-control"><Search size={17} /><input name="q" defaultValue={q} placeholder="Titel, Komponist, Verlag oder Katalognummer suchen" /></label><select name="status" defaultValue={status}><option value="">Alle Status</option>{Object.values(LibraryItemStatus).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><select name="category" defaultValue={category}><option value="">Alle Kategorien</option>{categoryRows.map((row) => row.category ? <option key={row.category} value={row.category}>{row.category}</option> : null)}</select><button className="button secondary" type="submit">Filtern</button>{q || status || category ? <Link className="text-link" href="/library">Leeren</Link> : null}</form>
    <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Titel</th><th>Komponist / Bearbeitung</th><th>Klassenstufe</th><th>Status</th><th>Aktueller Ausleiher</th><th>Ort</th><th>Verlauf</th><th aria-label="Offen" /></tr></thead><tbody>{items.map((item) => { const loan = item.loans[0]; return <tr key={item.id}><td><Link className="primary-cell" href={`/library/${item.id}`}><span className="asset-icon"><Music2 size={17} /></span><span><strong>{item.title}</strong><small>{item.publisher ?? item.catalogNumber ?? "Kein Verlag und keine Katalognummer"}</small></span></Link></td><td>{item.composer ?? "—"}{item.arranger ? <small className="cell-subtitle">arr. {item.arranger}</small> : null}</td><td>{item.grade ?? "—"}</td><td><StatusPill value={item.status} />{item.componentNotes.length ? <small className="cell-subtitle alert-copy">{item.componentNotes.length} component issue{item.componentNotes.length === 1 ? "" : "s"}</small> : null}</td><td>{loan ? <span>{loan.borrowerName}<small className={loan.expectedReturnAt && loan.expectedReturnAt < new Date() ? "cell-subtitle alert-copy" : "cell-subtitle"}><Clock3 size={12} />{loan.expectedReturnAt ? `Due ${formatDate(loan.expectedReturnAt)}` : "Kein Rückgabedatum"}</small></span> : "—"}</td><td>{item.storageLocation ?? "—"}</td><td>{item._count.performanceRecords} performances · {item._count.resources} resources</td><td><Link className="row-link" href={`/library/${item.id}`}>Offen</Link></td></tr>; })}</tbody></table>{items.length === 0 ? <div className="empty-state"><BookCopy size={24} /><strong>Keine Noten gefunden</strong><span>Filter anpassen oder einen Notensatz hinzufügen.</span></div> : null}</div>
  </main>;
}
