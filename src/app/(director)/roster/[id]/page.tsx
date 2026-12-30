import Link from "next/link";
import { ArrowLeft, ClipboardPlus, KeyRound, Pencil, Plus, UserRound, UsersRound, WalletCards } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { addGroupMembershipAction, addPersonClassificationAction, createPortalAccountAction, endGroupMembershipAction, setPortalAccountEnabledAction, unlinkGuardianStudentAction, updateAgreementAction, updatePersonAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FamilyLinkManager } from "@/components/family-link-manager";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { PersonClassificationType, PersonStatus } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import { assetName, formatDate, formatFinancialAmount, titleCase } from "@/lib/format";
import { hasPermission, requireUser } from "@/lib/auth";
import { PersonMusikschulePanel } from "@/musikschule/components/person-musikschule-panel";
import { PersonLernstand } from "@/musikschule/components/person-lernstand";

export default async function PersonDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ success?: string; error?: string }> }) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_PEOPLE")) redirect("/today?error=People%20access%20is%20not%20available%20for%20this%20account.");
  const db = getDb();
  const person = await db.person.findUnique({
    where: { id },
    include: {
      studentProfile: true,
      classifications: true,
      groupMemberships: { include: { group: true }, orderBy: { startedAt: "desc" } },
      guardianLinks: { include: { student: true } },
      studentGuardianLinks: { include: { guardian: true } },
      portalUser: true,
      assignments: { include: { asset: true, operatingPeriod: true, group: true }, orderBy: { checkedOutAt: "desc" } },
    },
  });
  if (!person) notFound();
  const canManagePeople = hasPermission(user, "MANAGE_PEOPLE");
  const canManageGroups = hasPermission(user, "MANAGE_GROUPS");
  const canAssign = hasPermission(user, "MANAGE_ASSIGNMENTS");
  const canViewContactDetails = hasPermission(user, "VIEW_CONTACT_DETAILS");
  const canViewFamilyLinks = hasPermission(user, "VIEW_FAMILY_LINKS");
  const canViewNotes = hasPermission(user, "VIEW_NOTES");
  const canViewFinancials = hasPermission(user, "VIEW_FINANCIALS");
  const canManagePortal = hasPermission(user, "MANAGE_USERS");
  const [groups, guardianCandidates, studentCandidates] = await Promise.all([
    db.group.findMany({ where: { programId: person.programId, active: true }, orderBy: { name: "asc" } }),
    db.person.findMany({
      where: { programId: person.programId, id: { not: person.id }, status: PersonStatus.ACTIVE },
      include: { classifications: true, guardianLinks: { include: { student: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.person.findMany({
      where: { programId: person.programId, id: { not: person.id }, status: PersonStatus.ACTIVE, studentProfile: { isNot: null } },
      include: { studentProfile: true, studentGuardianLinks: { include: { guardian: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
  ]);
  const isStudent = Boolean(person.studentProfile);
  const financialBalance = isStudent && canViewFinancials
    ? Number((await db.financialEntry.aggregate({ where: { personId: person.id }, _sum: { amount: true } }))._sum.amount ?? 0)
    : null;
  const current = person.assignments.filter((assignment) => !assignment.checkedInAt);
  const history = person.assignments.filter((assignment) => assignment.checkedInAt);
  const activeMemberships = person.groupMemberships.filter((membership) => !membership.endedAt);
  const missingClassifications = Object.values(PersonClassificationType).filter((classification) => !person.classifications.some((record) => record.classification === classification));
  const linkedGuardianIds = new Set(person.studentGuardianLinks.map((link) => link.guardianId));
  const linkedStudentIds = new Set(person.guardianLinks.map((link) => link.studentId));
  const guardianOptions = guardianCandidates.filter((candidate) => !linkedGuardianIds.has(candidate.id)).map((candidate) => ({
    value: candidate.id,
    label: `${candidate.lastName}, ${candidate.firstName}`,
    meta: [
      candidate.email || "Keine E-Mail",
      candidate.phone || "Kein Telefon",
      candidate.classifications.map(({ classification }) => titleCase(classification)).join(", "),
      candidate.guardianLinks.length ? `Verknüpft mit ${candidate.guardianLinks.map((link) => `${link.student.firstName} ${link.student.lastName}`).join(", ")}` : "Keine Schüler verknüpft",
    ].join(" · "),
  }));
  const studentOptions = studentCandidates.filter((candidate) => !linkedStudentIds.has(candidate.id)).map((candidate) => ({
    value: candidate.id,
    label: `${candidate.lastName}, ${candidate.firstName}`,
    meta: [
      `Klassenstufe ${candidate.studentProfile!.grade || "–"}`,
      candidate.studentProfile!.schoolStudentId ? `ID ${candidate.studentProfile!.schoolStudentId}` : "Keine Schülernummer",
      candidate.studentGuardianLinks.length ? `${candidate.studentGuardianLinks.length} Erziehungsberechtigte verknüpft` : "Keine Erziehungsberechtigten verknüpft",
    ].join(" · "),
  }));

  return <main className="content">
    <Link className="back-link" href="/roster"><ArrowLeft size={16} />Personen</Link>
    <PageHeader eyebrow={person.classifications.map(({ classification }) => titleCase(classification)).join(" · ")} title={`${person.firstName} ${person.lastName}`} icon={UserRound} actions={canManagePeople ? <details className="popover wide"><summary className="button secondary"><Pencil size={16} />Person bearbeiten</summary><form action={updatePersonAction} className="popover-panel form-grid"><input type="hidden" name="id" value={person.id} /><input type="hidden" name="isStudent" value={String(isStudent)} /><h3>Person bearbeiten</h3><Field label="Vorname"><input name="firstName" defaultValue={person.firstName} required /></Field><Field label="Nachname"><input name="lastName" defaultValue={person.lastName} required /></Field><Field label="E-Mail"><input name="email" type="email" defaultValue={person.email ?? ""} /></Field><Field label="Telefon"><input name="phone" type="tel" defaultValue={person.phone ?? ""} /></Field>{isStudent ? <><Field label="Klassenstufe"><input name="grade" type="number" min="0" max="13" defaultValue={person.studentProfile!.grade} required /></Field><Field label="Schülernummer (optional)"><input name="schoolStudentId" defaultValue={person.studentProfile!.schoolStudentId ?? ""} /></Field></> : null}<Field label="Status"><select name="status" defaultValue={person.status}>{Object.values(PersonStatus).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select></Field><Field label="Notizen" wide hint="Keine Gesundheits-, Disziplinar- oder Familieninformationen."><textarea name="notes" defaultValue={person.notes ?? ""} rows={3} /></Field><div className="form-actions field-wide"><SubmitButton>Änderungen speichern</SubmitButton></div></form></details> : undefined} />
    <FlashMessage {...query} />
    <div className="detail-grid">
      <section className="detail-main">
        {isStudent && canViewFinancials ? <div className="account-callout"><div><span className="asset-icon"><WalletCards size={17} /></span><span><small>Schülerkonto</small><strong className={financialBalance! > 0.004 ? "balance-due" : financialBalance! < -0.004 ? "balance-credit" : "balance-settled"}>{formatFinancialAmount(financialBalance)}</strong></span></div><Link className="button secondary" href={`/financials/${person.id}`}>Kontoauszug öffnen</Link></div> : null}
        {/* Musikschule: Anschrift, Einwilligungen und Rechnungsempfänger */}
        <PersonMusikschulePanel personId={person.id} isStudent={isStudent} canViewContact={canViewContactDetails} canManagePeople={canManagePeople} canViewFinancials={canViewFinancials} canManageFinancials={hasPermission(user, "MANAGE_FINANCIALS")} />
        {isStudent && hasPermission(user, "VIEW_NOTES") ? <PersonLernstand personId={person.id} /> : null}
        <div className="section-heading top-gap"><div><h2>Aktueller Bestand</h2><p>{current.length} Gegenstände verliehen</p></div>{canAssign ? <Link className="button primary" href={`/checkout?person=${person.id}`}><ClipboardPlus size={16} />Gegenstand verleihen</Link> : null}</div>
        {current.length ? <div className="item-stack">{current.map((assignment) => <article className="inventory-item" key={assignment.id}><Link href={`/assets/${assignment.assetId}`} className="inventory-identity"><span className="asset-icon">{assignment.asset.category[0]}</span><span><strong>{assignment.asset.schoolAssetTag}</strong><small>{assetName(assignment.asset)}{assignment.group ? ` · ${assignment.group.name}` : ""}</small></span></Link><div className="inventory-facts"><span>Out {formatDate(assignment.checkedOutAt)}</span><span>Due {formatDate(assignment.expectedReturnAt)}</span></div><div className="inventory-actions"><Link className="button small ghost" href={`/agreements/${assignment.id}`}>Leihvertrag drucken</Link>{assignment.agreementOnFile ? <StatusPill value="agreement filed" /> : canAssign ? <form action={updateAgreementAction}><input type="hidden" name="assignmentId" value={assignment.id} /><input type="hidden" name="returnTo" value={`/roster/${person.id}`} /><button className="button small secondary" type="submit">Leihvertrag als vorliegend markieren</button></form> : <StatusPill value="agreement missing" />}{canAssign ? <Link className="button small ghost" href={`/checkin?assignment=${assignment.id}`}>Zurücknehmen</Link> : null}</div></article>)}</div> : <div className="panel-empty bordered">Zurzeit nichts verliehen.</div>}

        <div className="section-heading top-gap"><div><h2>Zuordnungen</h2><p>Eine Person kann mehrere Rollen in der Musikschule haben</p></div></div>
        <div className="pill-row">{person.classifications.map(({ classification }) => <StatusPill key={classification} value={classification} />)}</div>
        {canManagePeople && missingClassifications.length ? <form action={addPersonClassificationAction} className="inline-form top-gap"><input type="hidden" name="personId" value={person.id} /><select name="classification" required defaultValue=""><option value="" disabled>Zuordnung hinzufügen</option>{missingClassifications.map((classification) => <option key={classification} value={classification}>{titleCase(classification)}</option>)}</select><input name="grade" type="number" min="1" max="12" placeholder="Klassenstufe (bei Schülern)" /><input name="schoolStudentId" placeholder="Optionale Schülernummer" /><button className="button secondary" type="submit"><Plus size={16} />Hinzufügen</button></form> : null}

        <div className="section-heading top-gap"><div><h2>Gruppen</h2><p>{activeMemberships.length} aktive Mitgliedschaften</p></div></div>
        <div className="item-stack">{activeMemberships.map((membership) => <article className="membership-row" key={membership.id}><Link href={`/groups/${membership.groupId}`}><strong>{membership.group.name}</strong><small>{titleCase(membership.group.kind)}{membership.roleLabel ? ` · ${membership.roleLabel}` : ""}</small></Link>{canManageGroups ? <form action={endGroupMembershipAction}><input type="hidden" name="id" value={membership.id} /><input type="hidden" name="returnTo" value={`/roster/${person.id}`} /><button className="button small ghost" type="submit">Mitgliedschaft beenden</button></form> : null}</article>)}</div>
        {canManageGroups ? <form action={addGroupMembershipAction} className="inline-form top-gap"><input type="hidden" name="personId" value={person.id} /><input type="hidden" name="returnTo" value={`/roster/${person.id}`} /><select name="groupId" required defaultValue=""><option value="" disabled>Zur Gruppe hinzufügen</option>{groups.filter((group) => !activeMemberships.some((membership) => membership.groupId === group.id)).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><input name="roleLabel" placeholder="Optionale Rolle" /><button className="button secondary" type="submit"><UsersRound size={16} />Hinzufügen</button></form> : null}

        {canViewFamilyLinks && (isStudent || person.classifications.some(({ classification }) => classification === PersonClassificationType.GUARDIAN)) ? <><div className="section-heading top-gap"><div><h2>Familienverknüpfungen</h2><p>Eltern-Kind-Beziehungen</p></div></div><div className="item-stack">{person.studentGuardianLinks.map((link) => <article className="membership-row" key={link.id}><Link href={`/roster/${link.guardianId}`}><strong>{link.guardian.firstName} {link.guardian.lastName}</strong><small>{link.relationshipLabel ?? "Erziehungsberechtigte"}{link.primaryContact ? " · primary" : ""}</small></Link><div className="inventory-actions"><StatusPill value={link.receivesCommunication ? "communication" : "no communication"} />{canManagePeople ? <form action={unlinkGuardianStudentAction}><input type="hidden" name="id" value={link.id} /><input type="hidden" name="returnTo" value={`/roster/${person.id}`} /><button className="button small ghost" type="submit">Entfernen</button></form> : null}</div></article>)}{person.guardianLinks.map((link) => <article className="membership-row" key={link.id}><Link href={`/roster/${link.studentId}`}><strong>{link.student.firstName} {link.student.lastName}</strong><small>{link.relationshipLabel ?? "Schüler"}</small></Link>{canManagePeople ? <form action={unlinkGuardianStudentAction}><input type="hidden" name="id" value={link.id} /><input type="hidden" name="returnTo" value={`/roster/${person.id}`} /><button className="button small ghost" type="submit">Entfernen</button></form> : null}</article>)}</div>{canManagePeople ? <FamilyLinkManager personId={person.id} kind={isStudent ? "student" : "guardian"} options={isStudent ? guardianOptions : studentOptions} returnTo={`/roster/${person.id}`} /> : null}</> : null}

        <div className="section-heading top-gap"><div><h2>Ausleihverlauf</h2><p>Dauerhafter Nachweis über Ausgabe und Rückgabe</p></div></div>
        <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Inventar</th><th>Gruppe</th><th>Zeitraum</th><th>Ausgeliehen</th><th>Zurückgenommen</th><th>Ergebnis</th></tr></thead><tbody>{history.map((assignment) => <tr key={assignment.id}><td><Link className="row-link" href={`/assets/${assignment.assetId}`}>{assignment.asset.schoolAssetTag}</Link><small className="cell-subtitle">{assetName(assignment.asset)}</small></td><td>{assignment.group?.name ?? "—"}</td><td>{assignment.operatingPeriod.label}</td><td>{formatDate(assignment.checkedOutAt)}</td><td>{formatDate(assignment.checkedInAt)}</td><td><StatusPill value={assignment.resolution ?? "closed"} /></td></tr>)}</tbody></table>{history.length === 0 ? <div className="panel-empty">Keine früheren Ausleihen.</div> : null}</div>
      </section>
      <aside className="detail-aside">
        <h3>Personendaten</h3>
        <dl className="fact-list"><div><dt>Status</dt><dd><StatusPill value={person.status} /></dd></div>{canViewContactDetails ? <><div><dt>E-Mail</dt><dd>{person.email ?? "Nicht gesetzt"}</dd></div><div><dt>Telefon</dt><dd>{person.phone ?? "Nicht gesetzt"}</dd></div></> : null}{isStudent ? <><div><dt>Schülernummer</dt><dd>{person.studentProfile!.schoolStudentId ?? "Nicht gesetzt"}</dd></div><div><dt>Klassenstufe</dt><dd>{person.studentProfile!.grade || "keine Angabe"}</dd></div></> : null}</dl>
        {canManagePortal && (isStudent || person.classifications.some(({ classification }) => classification === PersonClassificationType.GUARDIAN)) ? <section className="portal-access-control">
          <div><KeyRound size={17} /><span><strong>Portalzugang</strong><small>{person.portalUser ? person.portalUser.emailNormalized : "Nicht eingeschaltet"}</small></span>{person.portalUser ? <StatusPill value={person.portalUser.status} /> : null}</div>
          {person.portalUser ? <form action={setPortalAccountEnabledAction}><input type="hidden" name="personId" value={person.id} /><input type="hidden" name="portalUserId" value={person.portalUser.id} /><input type="hidden" name="enabled" value={String(person.portalUser.status === "DISABLED")} /><button className="button small secondary" type="submit">{person.portalUser.status === "DISABLED" ? "Zugang freigeben" : "Zugang sperren"}</button></form> : <form action={createPortalAccountAction}><input type="hidden" name="personId" value={person.id} /><button className="button small secondary" type="submit">Portalzugang freigeben</button></form>}
          <p>Personen setzen ihr Passwort selbst per E-Mail. Mitarbeiter sehen nie ein Passwort.</p>
        </section> : null}
        {canViewNotes && person.notes ? <div className="notes-block"><span>Interne Notizen</span><p>{person.notes}</p></div> : null}
        {canViewNotes ? <p className="privacy-copy">Keine Gesundheits-, Disziplinar- oder Familieninformationen. Notizen erscheinen in Exporten.</p> : null}
      </aside>
    </div>
  </main>;
}
