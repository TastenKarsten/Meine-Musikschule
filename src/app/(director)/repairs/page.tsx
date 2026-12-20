import Link from "next/link";
import { Clock3, Plus, Wrench } from "lucide-react";
import { closeRepairAction, createRepairAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { AssetStatus, RepairStatus } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { assetName, daysSince, formatDate, formatMoney } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";

export const metadata = { title: "Reparaturen" };

export default async function RepairsPage({ searchParams }: { searchParams: Promise<{ asset?: string; success?: string; error?: string }> }) {
  const params = await searchParams;
  const db = getDb();
  const [program, user] = await Promise.all([getProgram(db), requireUser()]);
  if (!hasPermission(user, "VIEW_REPAIRS")) redirect("/today?error=Repair%20access%20is%20not%20available%20for%20this%20account.");
  const canManage = hasPermission(user, "MANAGE_REPAIRS");
  const [openRepairs, closedRepairs, eligibleAssets] = await Promise.all([
    db.repair.findMany({ where: { asset: { programId: program.id }, status: { in: [RepairStatus.OPEN, RepairStatus.AT_VENDOR] } }, include: { asset: true }, orderBy: { openedAt: "asc" } }),
    db.repair.findMany({ where: { asset: { programId: program.id }, status: RepairStatus.CLOSED }, include: { asset: true }, orderBy: { closedAt: "desc" }, take: 20 }),
    db.asset.findMany({ where: { programId: program.id, status: { notIn: [AssetStatus.RETIRED, AssetStatus.MISSING, AssetStatus.ASSIGNED] } }, orderBy: { schoolAssetTag: "asc" } }),
  ]);
  const totalOpenCost = openRepairs.reduce((sum, repair) => sum + Number(repair.cost ?? 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  return <main className="content">
    <PageHeader eyebrow="Inventarverwaltung" title="Reparaturen" description={`${openRepairs.length} repairs need attention`} icon={Wrench} actions={canManage ? <details className="popover wide" open={Boolean(params.asset)}><summary className="button primary"><Plus size={17} />Reparatur hinzufügen</summary><form action={createRepairAction} className="popover-panel form-grid"><h3>Neue Reparatur</h3><Field label="Inventar" wide><select name="assetId" defaultValue={params.asset ?? ""} required><option value="" disabled>Gegenstand wählen</option>{eligibleAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.schoolAssetTag} · {assetName(asset)}</option>)}</select></Field><Field label="Geöffnet am"><input name="openedAt" type="date" defaultValue={today} required /></Field><Field label="Status"><select name="status" defaultValue={RepairStatus.OPEN}><option value={RepairStatus.OPEN}>Offen</option><option value={RepairStatus.AT_VENDOR}>Beim Händler</option></select></Field><Field label="Händler"><input name="vendor" /></Field><Field label="Geschätzte Kosten"><input name="cost" type="number" min="0" step="0.01" /></Field><Field label="Beschreibung" wide><textarea name="description" rows={3} required /></Field><div className="form-actions field-wide"><SubmitButton>Zur Reparatur geben</SubmitButton></div></form></details> : undefined} />
    <FlashMessage {...params} />
    <section className="metric-strip compact-metrics"><div><span>Offene Reparaturen</span><strong>{openRepairs.length}</strong><small>offene Aufträge</small></div><div><span>Bekannte offene Kosten</span><strong>{formatMoney(totalOpenCost)}</strong><small>ohne offene Schätzungen</small></div><div><span>Lange offene Reparaturen</span><strong>{openRepairs.filter((repair) => daysSince(repair.openedAt) > 30).length}</strong><small>länger als 30 Tage offen</small></div></section>
    <section className="work-section"><div className="section-heading"><div><h2>Offene Aufgaben</h2><p>Älteste Reparaturen zuerst</p></div></div><div className="repair-grid">{openRepairs.map((repair) => <article className="repair-card" key={repair.id}><div className="repair-top"><div><Link href={`/assets/${repair.assetId}`}>{repair.asset.schoolAssetTag}</Link><strong>{assetName(repair.asset)}</strong></div><StatusPill value={repair.status} /></div><p>{repair.description}</p><dl><div><dt>Geöffnet</dt><dd>{formatDate(repair.openedAt)}</dd></div><div><dt>Alter</dt><dd className={daysSince(repair.openedAt) > 30 ? "danger-text" : ""}>{daysSince(repair.openedAt)} days</dd></div><div><dt>Händler</dt><dd>{repair.vendor ?? "Nicht verliehen"}</dd></div><div><dt>Kosten</dt><dd>{repair.cost ? formatMoney(repair.cost) : "Ausstehend"}</dd></div></dl>{canManage ? <details><summary className="button secondary full">Reparatur abschließen</summary><form action={closeRepairAction} className="inline-form"><input type="hidden" name="id" value={repair.id} /><Field label="Rückgabedatum"><input name="closedAt" type="date" defaultValue={today} required /></Field><Field label="Ausführender Händler"><input name="vendor" defaultValue={repair.vendor ?? ""} /></Field><Field label="Endgültige Kosten"><input name="cost" type="number" min="0" step="0.01" defaultValue={repair.cost?.toString() ?? ""} /></Field><SubmitButton>Abschließen und wieder freigeben</SubmitButton></form></details> : null}</article>)}</div>{openRepairs.length === 0 ? <div className="empty-state"><Clock3 size={24} /><strong>Keine offenen Reparaturen</strong><span>Keine Gegenstände warten auf Reparatur.</span></div> : null}</section>
    <section className="work-section"><div className="section-heading"><div><h2>Kürzlich abgeschlossen</h2><p>Letzte 20 abgeschlossene Reparaturen</p></div></div><div className="data-table-wrap"><table className="data-table"><thead><tr><th>Inventar</th><th>Beschreibung</th><th>Händler</th><th>Geöffnet</th><th>Abgeschlossen</th><th>Kosten</th></tr></thead><tbody>{closedRepairs.map((repair) => <tr key={repair.id}><td><Link className="row-link" href={`/assets/${repair.assetId}`}>{repair.asset.schoolAssetTag}</Link><small className="cell-subtitle">{assetName(repair.asset)}</small></td><td>{repair.description}</td><td>{repair.vendor ?? "—"}</td><td>{formatDate(repair.openedAt)}</td><td>{formatDate(repair.closedAt)}</td><td>{formatMoney(repair.cost)}</td></tr>)}</tbody></table></div></section>
  </main>;
}
