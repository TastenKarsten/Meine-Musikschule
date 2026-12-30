import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
import { createPersonAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { PersonClassificationType } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { titleCase } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";

export const metadata = { title: "Personen" };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ q?: string; classification?: string; group?: string; success?: string; error?: string }> }) {
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const classification = params.classification ?? "";
  const groupId = params.group ?? "";
  const db = getDb();
  const [program, user] = await Promise.all([getProgram(db), requireUser()]);
  if (!hasPermission(user, "VIEW_PEOPLE")) redirect("/today?error=People%20access%20is%20not%20available%20for%20this%20account.");
  const canManage = hasPermission(user, "MANAGE_PEOPLE");
  const canViewContactDetails = hasPermission(user, "VIEW_CONTACT_DETAILS");
  const [people, groups] = await Promise.all([
    db.person.findMany({
      where: {
        programId: program.id,
        ...(classification ? { classifications: { some: { classification: classification as PersonClassificationType } } } : {}),
        ...(groupId ? { groupMemberships: { some: { groupId, endedAt: null } } } : {}),
        ...(q ? { OR: [{ firstName: { contains: q } }, { lastName: { contains: q } }, ...(canViewContactDetails ? [{ email: { contains: q } }] : []), { studentProfile: { schoolStudentId: { contains: q } } }] } : {}),
      },
      include: {
        studentProfile: true,
        classifications: true,
        groupMemberships: { where: { endedAt: null }, include: { group: true }, orderBy: { group: { name: "asc" } } },
        assignments: { where: { checkedInAt: null }, select: { id: true } },
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.group.findMany({ where: { programId: program.id, active: true }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
  ]);

  return <main className="content">
    <PageHeader eyebrow="Personenverzeichnis" title="Personen" description={`${people.length} Personen angezeigt`} actions={canManage ? <details className="popover wide"><summary className="button primary"><Plus size={17} />Person hinzufügen</summary><form action={createPersonAction} className="popover-panel form-grid"><h3>Neue Person</h3><Field label="Vorname"><input name="firstName" required /></Field><Field label="Nachname"><input name="lastName" required /></Field><Field label="E-Mail"><input name="email" type="email" /></Field><Field label="Telefon"><input name="phone" type="tel" /></Field><Field label="Zuordnungen" wide><div className="check-grid">{Object.values(PersonClassificationType).map((value) => <label className="check-control compact" key={value}><input name="classifications" type="checkbox" value={value} defaultChecked={value === PersonClassificationType.STUDENT} /><span>{titleCase(value)}</span></label>)}</div></Field><Field label="Klassenstufe"><input name="grade" type="number" min="1" max="12" defaultValue="6" /></Field><Field label="Schülernummer (optional)"><input name="schoolStudentId" /></Field><Field label="Startgruppen" wide><select name="groupIds" multiple size={Math.min(5, Math.max(2, groups.length))}>{groups.map((group) => <option key={group.id} value={group.id}>{group.name} · {titleCase(group.kind)}</option>)}</select></Field><Field label="Notizen" wide hint="Keine Gesundheits-, Disziplinar- oder Familieninformationen."><textarea name="notes" rows={2} /></Field><div className="form-actions field-wide"><SubmitButton>Person hinzufügen</SubmitButton></div></form></details> : undefined} />
    <FlashMessage {...params} />
    <form className="filter-bar" method="get"><label className="search-control"><Search size={17} /><input name="q" defaultValue={q} placeholder={canViewContactDetails ? "Name, E-Mail oder Schülernummer suchen" : "Name oder Schülernummer suchen"} /></label><select name="classification" defaultValue={classification}><option value="">Alle Zuordnungen</option>{Object.values(PersonClassificationType).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><select name="group" defaultValue={groupId}><option value="">Alle Gruppen</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><button className="button secondary" type="submit">Filtern</button>{q || classification || groupId ? <Link className="text-link" href="/roster">Leeren</Link> : null}</form>
    <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Person</th><th>Zuordnung</th><th>Schüler</th><th>Gruppen</th><th>Bestand</th><th>Status</th><th aria-label="Offen" /></tr></thead><tbody>{people.map((person) => <tr key={person.id}><td><Link className="primary-cell" href={`/roster/${person.id}`}><span className="avatar">{person.firstName[0]}{person.lastName[0] ?? ""}</span><span><strong>{person.lastName ? `${person.lastName}, ` : ""}{person.firstName}</strong><small>{canViewContactDetails ? person.email ?? person.studentProfile?.schoolStudentId ?? "Keine Kontaktkennung" : person.studentProfile?.schoolStudentId ?? "Person der Musikschule"}</small></span></Link></td><td><div className="pill-row">{person.classifications.map(({ classification: value }) => <StatusPill key={value} value={value} />)}</div></td><td>{person.studentProfile ? `${person.studentProfile.grade ? `Klasse ${person.studentProfile.grade}` : "Klasse –"} · ${person.studentProfile.schoolStudentId ?? "Keine ID"}` : "—"}</td><td>{person.groupMemberships.map((membership) => membership.group.name).join(", ") || "—"}</td><td>{person.assignments.length}</td><td><StatusPill value={person.status} /></td><td><Link className="row-link" href={`/roster/${person.id}`}>Offen</Link></td></tr>)}</tbody></table>{people.length === 0 ? <div className="empty-state"><Users size={24} /><strong>Keine Personen gefunden</strong><span>Filter anpassen oder eine Person hinzufügen.</span></div> : null}</div>
  </main>;
}
