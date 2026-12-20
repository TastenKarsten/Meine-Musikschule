import Link from "next/link";
import { Plus, Search, UsersRound } from "lucide-react";
import { createGroupAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { GroupKind } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { titleCase } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";

export const metadata = { title: "Gruppen" };

export default async function GroupsPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; success?: string; error?: string }> }) {
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const kind = params.kind ?? "";
  const db = getDb();
  const [program, user] = await Promise.all([getProgram(db), requireUser()]);
  if (!hasPermission(user, "VIEW_GROUPS")) redirect("/today?error=Group%20access%20is%20not%20available%20for%20this%20account.");
  const groups = await db.group.findMany({
    where: { programId: program.id, ...(kind ? { kind: kind as GroupKind } : {}), ...(q ? { name: { contains: q } } : {}) },
    include: { memberships: { where: { endedAt: null }, select: { id: true } }, assignments: { where: { checkedInAt: null }, select: { id: true } } },
    orderBy: [{ active: "desc" }, { kind: "asc" }, { name: "asc" }],
  });
  const canManage = hasPermission(user, "MANAGE_GROUPS");
  return <main className="content">
    <PageHeader eyebrow="Aufbau der Musikschule" title="Gruppen" description={`${groups.length} groups shown`} icon={UsersRound} actions={canManage ? <details className="popover"><summary className="button primary"><Plus size={17} />Gruppe hinzufügen</summary><form action={createGroupAction} className="popover-panel form-grid"><h3>Neue Gruppe</h3><Field label="Name"><input name="name" required /></Field><Field label="Art"><select name="kind" defaultValue={GroupKind.ENSEMBLE}>{Object.values(GroupKind).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select></Field><Field label="Beschreibung" wide><textarea name="description" rows={3} /></Field><div className="form-actions field-wide"><SubmitButton>Gruppe anlegen</SubmitButton></div></form></details> : undefined} />
    <FlashMessage {...params} />
    <form className="filter-bar" method="get"><label className="search-control"><Search size={17} /><input name="q" defaultValue={q} placeholder="Gruppenname suchen" /></label><select name="kind" defaultValue={kind}><option value="">Alle Arten</option>{Object.values(GroupKind).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><button className="button secondary" type="submit">Filtern</button>{q || kind ? <Link className="text-link" href="/groups">Leeren</Link> : null}</form>
    <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Gruppe</th><th>Art</th><th>Mitglieder</th><th>Verliehen</th><th>Status</th><th aria-label="Offen" /></tr></thead><tbody>{groups.map((group) => <tr key={group.id}><td><Link className="primary-cell" href={`/groups/${group.id}`}><span className="avatar"><UsersRound size={17} /></span><span><strong>{group.name}</strong><small>{group.description ?? "Keine Beschreibung"}</small></span></Link></td><td>{titleCase(group.kind)}</td><td>{group.memberships.length}</td><td>{group.assignments.length}</td><td><StatusPill value={group.active ? "active" : "inactive"} /></td><td><Link className="row-link" href={`/groups/${group.id}`}>Offen</Link></td></tr>)}</tbody></table>{groups.length === 0 ? <div className="empty-state"><UsersRound size={24} /><strong>Keine Gruppen gefunden</strong><span>Filter anpassen oder eine Gruppe anlegen.</span></div> : null}</div>
  </main>;
}
