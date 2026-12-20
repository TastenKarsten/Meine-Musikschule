import Link from "next/link";
import { ArchiveRestore, CheckCircle2, Circle, Download, LockKeyhole } from "lucide-react";
import { redirect } from "next/navigation";
import { rolloverAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { getProgramContext } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";

export const metadata = { title: "Jahreswechsel" };
export const dynamic = "force-dynamic";

export default async function RolloverPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const query = await searchParams;
  const user = await requireUser();
  if (!hasPermission(user, "ROLLOVER")) redirect("/today?error=Rollover%20access%20is%20restricted.");
  const db = getDb();
  const { program, operatingPeriod: period } = await getProgramContext(db);
  const [outstanding, graduating, latestBackup, latestMutation] = await Promise.all([
    db.assignment.count({ where: { operatingPeriodId: period.id, checkedInAt: null } }),
    db.person.count({ where: { programId: program.id, status: "ACTIVE", studentProfile: { is: { grade: { gte: program.graduationGrade } } } } }),
    db.backupRecord.findFirst({ where: { programId: program.id }, orderBy: { createdAt: "desc" } }),
    db.auditLog.findFirst({ where: { programId: program.id, action: { not: "EXPORT" } }, orderBy: { timestamp: "desc" } }),
  ]);
  const backupCurrent = Boolean(latestBackup && (!latestMutation || latestBackup.createdAt >= latestMutation.timestamp));
  const ready = outstanding === 0 && backupCurrent;
  const currentYear = period.startsAt.getFullYear();
  const nextLabel = `${currentYear + 1}-${currentYear + 2}`;
  return <main className="content narrow-content">
    <PageHeader eyebrow="Abschluss des Zeitraums" title={`Close ${period.label}`} description="Der Jahreswechsel ist ein protokollierter Schritt, nachdem Ausleihen und Sicherung geprüft sind." icon={ArchiveRestore} />
    <FlashMessage error={query.error} />
    <div className="rollover-steps">
      <section className={outstanding ? "rollover-step" : "rollover-step complete-step"}><span className="step-state">{outstanding ? <Circle size={22} /> : <CheckCircle2 size={22} />}</span><div><span>Schritt 1</span><h2>Offene Ausleihen abschließen</h2><p>{outstanding} Gegenstände sind noch verliehen. Jede Ausleihe muss vor dem Abschluss zurückgegeben oder abgeschlossen sein.</p>{outstanding ? <Link className="button secondary" href="/checkin">Rücknahmestation öffnen</Link> : <span className="complete-label"><CheckCircle2 size={16} />Alle Ausleihen abgeschlossen</span>}</div></section>
      <section className={backupCurrent ? "rollover-step complete-step" : "rollover-step"}><span className="step-state">{backupCurrent ? <CheckCircle2 size={22} /> : <Circle size={22} />}</span><div><span>Schritt 2</span><h2>Aktuelles Archiv erstellen</h2><p>{latestBackup ? `Letzte Sicherung: ${latestBackup.filename}, erstellt am ${formatDate(latestBackup.createdAt)}.` : "Es wurde noch keine Vollsicherung erstellt."} Jede spätere Änderung macht sie veraltet.</p>{backupCurrent ? <span className="complete-label"><CheckCircle2 size={16} />Letzte Änderungen enthalten</span> : <Link className="button secondary" href="/settings"><Download size={16} />Neues Archiv erstellen</Link>}</div></section>
      <section className={ready ? "rollover-step" : "rollover-step locked"}><span className="step-state">{ready ? <Circle size={22} /> : <LockKeyhole size={22} />}</span><div><span>Schritt 3</span><h2>Prüfen und übernehmen</h2><p>{graduating} aktive Schüler in Klassenstufe {program.graduationGrade} gehen ab und verlassen ihre Gruppen. Alle anderen aktiven Schüler steigen eine Stufe auf. Der aktuelle Zeitraum wird geschlossen und der nächste geöffnet.</p><form action={rolloverAction} className="rollover-form"><Field label="Bezeichnung des nächsten Zeitraums"><input name="nextLabel" defaultValue={nextLabel} required disabled={!ready} /></Field><Field label="Beginn des nächsten Zeitraums"><input name="nextStartsAt" type="date" defaultValue={`${currentYear + 1}-07-01`} required disabled={!ready} /></Field><Field label={`Zur Bestätigung ${period.label} eingeben`} wide><input name="confirmation" autoComplete="off" required disabled={!ready} /></Field><div className="form-actions field-wide"><SubmitButton disabled={!ready}>Zeitraum abschließen und nächsten öffnen</SubmitButton></div></form></div></section>
    </div>
    <p className="privacy-copy">Zeitraum, Personen und Gruppen ändern sich erst, wenn alles erfolgreich ist. Bei einem Fehler wird der gesamte Jahreswechsel zurückgenommen.</p>
  </main>;
}
