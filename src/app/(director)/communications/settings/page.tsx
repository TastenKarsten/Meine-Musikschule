import Link from "next/link";
import { ArrowLeft, MailCheck, Server, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { saveEmailConnectionAction, testEmailConnectionAction } from "@/app/actions";
import { EmailCredentialControl } from "@/components/email-credential-control";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { getProgram } from "@/lib/program-context";

export const metadata = { title: "E-Mail-Einstellungen" };
export const dynamic = "force-dynamic";

export default async function EmailSettingsPage({ searchParams }: { searchParams: Promise<{ success?: string; error?: string }> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "MANAGE_COMMUNICATIONS")) redirect("/communications");
  const db = getDb();
  const program = await getProgram(db);
  const connection = await db.emailConnection.findUnique({ where: { programId: program.id } });

  return <main className="content narrow-content">
    <Link className="back-link" href="/communications"><ArrowLeft size={15} />Kommunikation</Link>
    <PageHeader title="Sammelpostfach" description="Eine geprüfte Absenderadresse für Rundmails der Musikschule." icon={Server} actions={connection ? <StatusPill value={connection.status} /> : undefined} />
    <FlashMessage {...query} />
    <section className="settings-section"><div className="section-heading"><div><h2>SMTP-Verbindung</h2><p>Anmeldung über Google und Microsoft (OAuth) folgt später.</p></div></div><form action={saveEmailConnectionAction} className="form-grid"><Field label="Absendername"><input name="fromName" required defaultValue={connection?.fromName || program.name} /></Field><Field label="Absenderadresse"><input name="fromAddress" type="email" required defaultValue={connection?.fromAddress || ""} /></Field><Field label="Antwortadresse"><input name="replyTo" type="email" defaultValue={connection?.replyTo || ""} /></Field><Field label="SMTP-Benutzername"><input name="authUsername" defaultValue={connection?.authUsername || ""} /></Field><Field label="SMTP-Server"><input name="smtpHost" required defaultValue={connection?.smtpHost || ""} placeholder="smtp.beispiel.de" /></Field><Field label="SMTP-Port"><input name="smtpPort" type="number" min={1} max={65535} required defaultValue={connection?.smtpPort || 587} /></Field><label className="check-control field-wide"><input name="smtpSecure" type="checkbox" defaultChecked={connection?.smtpSecure || false} /><span><strong>Direktes TLS</strong><small>Für Port 465. Port 587 nutzt normalerweise STARTTLS.</small></span></label><div className="form-actions field-wide"><SubmitButton>Verbindung speichern</SubmitButton></div></form></section>
    <section className="settings-section"><div className="section-heading"><div><h2>SMTP-Passwort</h2><p>Das Passwort wird nie in Daten oder Sicherungen der Mobilen Musikschule geschrieben.</p></div><ShieldCheck size={19} /></div><EmailCredentialControl environmentCredential={Boolean(process.env.BANDOS_SMTP_PASSWORD)} /></section>
    <section className="settings-section verify-section"><div><MailCheck size={20} /><span><strong>Verbindung prüfen</strong><small>{connection?.lastVerifiedAt ? `Last verified ${formatDate(connection.lastVerifiedAt)}` : "Nicht geprüft"}{connection?.lastError ? ` · ${connection.lastError}` : ""}</small></span></div><form action={testEmailConnectionAction}><SubmitButton className="button secondary" disabled={!connection}>Verbindung prüfen</SubmitButton></form></section>
  </main>;
}
