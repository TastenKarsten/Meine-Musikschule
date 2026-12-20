import Link from "next/link";
import { AlertTriangle, Clock3, Mail, MailCheck, Plus, Send, Settings2, UsersRound } from "lucide-react";
import { redirect } from "next/navigation";
import { saveEmailTemplateAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { AnnouncementRecipientStatus, AnnouncementStatus, CommunicationJobStatus, EmailConnectionStatus } from "@/generated/prisma/client";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { getProgramContext } from "@/lib/program-context";

export const metadata = { title: "E-Mail-Kommunikation" };
export const dynamic = "force-dynamic";

export default async function CommunicationsPage({ searchParams }: { searchParams: Promise<{ success?: string; error?: string }> }) {
  const [params, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_COMMUNICATIONS")) redirect("/today?error=Communication%20access%20is%20not%20available%20for%20this%20account.");
  const db = getDb();
  const { program, operatingPeriod } = await getProgramContext(db);
  const canManage = hasPermission(user, "MANAGE_COMMUNICATIONS");
  const [connection, announcements, templates, scheduled, failures, sentThirtyDays, contactIssues] = await Promise.all([
    db.emailConnection.findUnique({ where: { programId: program.id } }),
    db.announcement.findMany({ where: { programId: program.id }, include: { _count: { select: { recipients: true, attachments: true } }, recipients: { select: { status: true } }, jobs: { orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.emailTemplate.findMany({ where: { programId: program.id }, orderBy: { name: "asc" } }),
    db.announcement.count({ where: { programId: program.id, status: AnnouncementStatus.SCHEDULED } }),
    db.announcementRecipient.count({ where: { announcement: { programId: program.id }, status: AnnouncementRecipientStatus.FAILED } }),
    db.announcement.count({ where: { programId: program.id, status: { in: [AnnouncementStatus.SENT, AnnouncementStatus.PARTIAL] }, sentAt: { gte: operatingPeriod.startsAt } } }),
    db.emailContactState.count({ where: { programId: program.id, status: { not: "ENABLED" } } }),
  ]);
  const overdue = announcements.filter((announcement) => announcement.jobs[0]?.status === CommunicationJobStatus.OVERDUE).length;

  return <main className="content">
    <PageHeader eyebrow={`Aktueller Zeitraum · ${operatingPeriod.label}`} title="E-Mail-Kommunikation" description="Rundmails mit festgelegten Empfängern und Zustellverlauf je Empfänger." icon={Mail} actions={<>{canManage ? <Link className="button primary" href="/communications/new"><Plus size={16} />Verfassen</Link> : null}<Link className="icon-button" href="/communications/settings" aria-label="E-Mail-Einstellungen" title="E-Mail-Einstellungen"><Settings2 size={17} /></Link></>} />
    <FlashMessage {...params} />
    {connection?.status !== EmailConnectionStatus.VERIFIED ? <section className="connection-banner"><AlertTriangle size={20} /><div><strong>Postfach nicht geprüft</strong><span>Vor dem Freigeben einer Rundmail den Absender einrichten.</span></div>{canManage ? <Link className="button secondary" href="/communications/settings">Einrichten</Link> : null}</section> : null}
    <section className="metric-strip"><div><span>Geplant</span><strong>{scheduled}</strong><small>{overdue ? `${overdue} warten auf Bestätigung` : "Nichts in der Warteschlange"}</small></div><div><span>In diesem Zeitraum gesendet</span><strong>{sentThirtyDays}</strong><small>Rundmails</small></div><div><span>Zustellfehler</span><strong>{failures}</strong><small>Erneut versuchbare Empfänger</small></div><div><span>Gesperrte Kontakte</span><strong>{contactIssues}</strong><small><Link className="text-link" href="/communications/contacts">Kontakte prüfen</Link></small></div></section>
    <div className="dashboard-grid communications-grid">
      <section className="work-panel span-2"><div className="panel-heading"><div><Send size={18} /><h2>Verlauf der Rundmails</h2></div><span className="muted-copy">{announcements.length} recent</span></div><div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Angelegt</th><th>Betreff</th><th>Status</th><th>Empfänger</th><th>Versand</th><th aria-label="Offen" /></tr></thead><tbody>{announcements.map((announcement) => { const sent = announcement.recipients.filter((recipient) => recipient.status === AnnouncementRecipientStatus.SENT).length; const failed = announcement.recipients.filter((recipient) => recipient.status === AnnouncementRecipientStatus.FAILED).length; return <tr key={announcement.id}><td>{formatDate(announcement.createdAt)}</td><td><Link className="primary-cell compact-primary" href={`/communications/${announcement.id}`}><span className="avatar"><Mail size={15} /></span><span><strong>{announcement.subject}</strong><small>{announcement.createdBy}{announcement._count.attachments ? ` · ${announcement._count.attachments} attachments` : ""}</small></span></Link></td><td><StatusPill value={announcement.jobs[0]?.status === CommunicationJobStatus.OVERDUE ? "OVERDUE" : announcement.status} /></td><td>{announcement._count.recipients} destinations</td><td>{sent ? `${sent} sent` : "Nicht gesendet"}{failed ? ` · ${failed} failed` : ""}</td><td><Link className="row-link" href={`/communications/${announcement.id}`}>Offen</Link></td></tr>; })}</tbody></table>{announcements.length === 0 ? <div className="panel-empty">Noch keine Rundmails.</div> : null}</div></section>
      <section className="work-panel"><div className="panel-heading"><div><MailCheck size={18} /><h2>Postfach</h2></div></div><dl className="fact-list top-gap"><div><dt>Status</dt><dd><StatusPill value={connection?.status || "DISCONNECTED"} /></dd></div><div><dt>Von</dt><dd>{connection?.fromAddress || "Nicht eingerichtet"}</dd></div><div><dt>Antwort an</dt><dd>{connection?.replyTo || connection?.fromAddress || "—"}</dd></div><div><dt>Geprüft</dt><dd>{connection?.lastVerifiedAt ? formatDate(connection.lastVerifiedAt) : "Nie"}</dd></div></dl></section>
      <section className="work-panel span-2"><div className="panel-heading"><div><UsersRound size={18} /><h2>Vorlagen</h2></div>{canManage ? <details className="popover"><summary className="button secondary"><Plus size={15} />Neue Vorlage</summary><form action={saveEmailTemplateAction} className="popover-panel form-grid"><h3>Neue E-Mail-Vorlage</h3><Field label="Name" wide><input name="name" required /></Field><Field label="Betreff" wide><input name="subject" required maxLength={200} /></Field><Field label="Nachricht" wide><textarea name="body" rows={7} required /></Field><div className="form-actions field-wide"><SubmitButton>Vorlage speichern</SubmitButton></div></form></details> : null}</div><div className="template-list">{templates.map((template) => <Link href={`/communications/new?template=${template.id}`} key={template.id}><span><strong>{template.name}</strong><small>{template.subject}</small></span><Mail size={15} /></Link>)}{templates.length === 0 ? <div className="panel-empty">Keine Vorlagen gespeichert.</div> : null}</div></section>
      <section className="work-panel"><div className="panel-heading"><div><Clock3 size={18} /><h2>Warteschlange</h2></div></div><div className="queue-summary"><strong>{scheduled}</strong><span>geplante Rundmails</span><strong>{overdue}</strong><span>ausstehende Bestätigungen</span><strong>{failures}</strong><span>fehlgeschlagene Empfänger</span></div></section>
    </div>
  </main>;
}
