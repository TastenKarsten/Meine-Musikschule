import { DatabaseBackup, Download, History, Settings, UserCog } from "lucide-react";
import { createStaffAccountAction, updateProgramSettingsAction, updateStaffRoleAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { DEFAULT_AGREEMENT_TEMPLATE } from "@/lib/agreement";
import { DesktopRestore } from "@/components/desktop-restore";
import { getDb } from "@/lib/db";
import { formatDate, titleCase } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { PersonClassificationType, StaffRole } from "@/generated/prisma/client";
import { hasPermission, requireUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export const metadata = { title: "Einstellungen" };
export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ success?: string; error?: string }> }) {
  const query = await searchParams;
  const db = getDb();
  const [program, user] = await Promise.all([getProgram(db), requireUser()]);
  if (!hasPermission(user, "MANAGE_SETTINGS") && !hasPermission(user, "MANAGE_USERS")) redirect("/today?error=Settings%20access%20is%20restricted.");
  const canManageUsers = hasPermission(user, "MANAGE_USERS");
  const [periods, audit, backups, staffUsers, availableStaff] = await Promise.all([
    db.operatingPeriod.findMany({ where: { programId: program.id }, orderBy: { startsAt: "desc" } }),
    db.auditLog.findMany({ where: { programId: program.id }, orderBy: { timestamp: "desc" }, take: 50 }),
    db.backupRecord.findMany({ where: { programId: program.id }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.staffUser.findMany({ where: { programId: program.id }, include: { person: true }, orderBy: { username: "asc" } }),
    db.person.findMany({ where: { programId: program.id, classifications: { some: { classification: PersonClassificationType.STAFF } }, staffUsers: { none: {} } }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
  ]);
  return <main className="content">
    <PageHeader eyebrow="Verwaltung" title="Einstellungen & Protokoll" description="Name der Musikschule, Datenhoheit und letzte Änderungen." icon={Settings} />
    <FlashMessage {...query} />
    <div className="settings-layout">
      <section className="settings-section">
        <div className="section-heading"><div><h2>Musikschule</h2><p>Diese Installation verwaltet eine Musikschule.</p></div></div>
        <form action={updateProgramSettingsAction} className="settings-form">
          <Field label="Name der Musikschule"><input name="name" defaultValue={program.name} required /></Field>
          <Field label="Abschlussklasse"><input name="graduationGrade" type="number" min="1" max="12" defaultValue={program.graduationGrade} required /></Field>
          <Field label="Text des Leihvertrags" wide><textarea name="agreementTemplate" rows={9} defaultValue={program.agreementTemplate || DEFAULT_AGREEMENT_TEMPLATE} required /></Field>
          <div className="form-actions field-wide"><SubmitButton>Einstellungen speichern</SubmitButton></div>
        </form>
      </section>
      {canManageUsers ? <section className="settings-section full-section">
        <div className="section-heading"><div><h2>Mitarbeiterzugang</h2><p>Lokale Konten sind mit Personen verknüpft und durch die Rolle beschränkt.</p></div><UserCog size={19} /></div>
        <div className="access-grid">{staffUsers.map((staff) => <form action={updateStaffRoleAction} className="access-row" key={staff.id}><input type="hidden" name="userId" value={staff.id} /><div><strong>{staff.person.firstName} {staff.person.lastName}</strong><span>{staff.username}</span></div><select name="role" defaultValue={staff.role}>{Object.values(StaffRole).map((role) => <option key={role} value={role}>{titleCase(role)}</option>)}</select><button className="button small secondary" type="submit">Rolle ändern</button></form>)}</div>
        {availableStaff.length ? <form action={createStaffAccountAction} className="settings-form top-gap"><Field label="Mitarbeiter"><select name="personId" required defaultValue=""><option value="" disabled>Mitarbeiter wählen</option>{availableStaff.map((person) => <option key={person.id} value={person.id}>{person.lastName}, {person.firstName}</option>)}</select></Field><Field label="Benutzername" hint="z. B. Vor- und Nachname"><input name="username" minLength={2} maxLength={60} required /></Field><Field label="Vorläufiges Passwort"><input name="password" type="password" minLength={12} required autoComplete="new-password" /></Field><Field label="Rolle"><select name="role" defaultValue={StaffRole.READ_ONLY}>{Object.values(StaffRole).map((role) => <option key={role} value={role}>{titleCase(role)}</option>)}</select></Field><div className="form-actions field-wide"><SubmitButton>Mitarbeiterkonto anlegen</SubmitButton></div></form> : <p className="panel-empty">Alle Mitarbeiter haben schon ein Konto. Zuerst unter Personen eine weitere Person als Personal anlegen.</p>}
      </section> : null}
      <section className="settings-section">
        <div className="section-heading"><div><h2>Vollsicherung</h2><p>SQLite-Datenbank plus jede Tabelle als CSV mit Inhaltsverzeichnis.</p></div></div>
        <div className="backup-action"><span className="large-icon"><DatabaseBackup size={24} /></span><div><strong>Verschlüsseltes Archiv herunterladen</strong><span>Die Passphrase wird nie gespeichert. Ohne sie lässt sich die Sicherung nicht wiederherstellen.</span></div></div>
        <form className="backup-form" action="/api/backup" method="post"><Field label="Passphrase der Sicherung"><input name="passphrase" type="password" minLength={12} autoComplete="new-password" required /></Field><button className="button primary" type="submit"><Download size={16} />Verschlüsselte Sicherung</button></form>
        <details className="advanced-backup"><summary>Erweitert: lesbarer ZIP-Export</summary><p>Enthält unverschlüsselte Schülerdaten. Nur auf verschlüsseltem Speicher ablegen.</p><a className="button secondary" href="/api/backup"><Download size={16} />Lesbares ZIP</a></details>
        <DesktopRestore />
        <div className="backup-history">{backups.map((backup) => <div key={backup.id}><span>{backup.filename}</span><small>{formatDate(backup.createdAt)} · {backup.sha256.slice(0, 12)}…</small></div>)}</div>
      </section>
      <section className="settings-section">
        <div className="section-heading"><div><h2>Zeiträume</h2><p>Ältere Einträge behalten ihren ursprünglichen Zeitraum.</p></div></div>
        <div className="period-list">{periods.map((period) => <div key={period.id}><div><strong>{period.label}</strong><span>{formatDate(period.startsAt)} to {formatDate(period.endsAt)}</span></div><StatusPill value={period.status} /></div>)}</div>
      </section>
      <section className="settings-section"><div className="section-heading"><div><h2>Betriebszustand</h2><p>Lokale Installation prüfen.</p></div></div><dl className="settings-list"><div><dt>Datenbank</dt><dd>Lokale SQLite-Datei</dd></div><div><dt>Netzwerkzugriffe zur Laufzeit</dt><dd>Nichts eingeschaltet</dd></div><div><dt>Externe Telemetrie</dt><dd>Deaktiviert</dd></div></dl></section>
      <section className="settings-section full-section"><div className="section-heading"><div><h2>Änderungsprotokoll</h2><p>Die letzten 50 Einträge (nur anfügbar).</p></div><History size={19} /></div><div className="audit-list">{audit.map((entry) => <div key={entry.id}><span className="audit-action">{entry.action}</span><div><strong>{entry.changeSummary}</strong><span>{entry.entityType} · {entry.entityId}</span></div><div className="audit-meta"><strong>{entry.actor}</strong><span>{formatDate(entry.timestamp)}</span></div></div>)}</div></section>
    </div>
  </main>;
}
