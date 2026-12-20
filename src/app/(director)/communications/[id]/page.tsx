import Link from "next/link";
import { ArrowLeft, Ban, Clock3, Mail, Paperclip, Pencil, RotateCcw, Send, UsersRound } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { cancelAnnouncementAction, confirmOverdueAnnouncementAction, sendAnnouncementAction } from "@/app/actions";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-pill";
import { SubmitButton } from "@/components/submit-button";
import { AnnouncementRecipientStatus, AnnouncementStatus, CommunicationJobStatus } from "@/generated/prisma/client";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { getProgram } from "@/lib/program-context";

export const metadata = { title: "Rundmail prüfen" };
export const dynamic = "force-dynamic";

function reasons(value: string) {
  try { return JSON.parse(value) as string[]; } catch { return []; }
}

export default async function AnnouncementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ success?: string; error?: string }> }) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_COMMUNICATIONS")) redirect("/today");
  const db = getDb();
  const program = await getProgram(db);
  const announcement = await db.announcement.findFirst({
    where: { id, programId: program.id },
    include: {
      emailConnection: true,
      audienceTargets: { include: { group: true, person: true } },
      recipients: { include: { attempts: { orderBy: { attemptedAt: "desc" }, take: 1 } }, orderBy: [{ status: "asc" }, { displayNameSnapshot: "asc" }] },
      attachments: { orderBy: { fileName: "asc" } },
      jobs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!announcement) notFound();
  const canManage = hasPermission(user, "MANAGE_COMMUNICATIONS");
  const latestJob = announcement.jobs[0];
  const counts = new Map<AnnouncementRecipientStatus, number>();
  for (const recipient of announcement.recipients) counts.set(recipient.status, (counts.get(recipient.status) || 0) + 1);
  const eligible = announcement.recipients.filter((recipient) => recipient.permissionResult === AnnouncementRecipientStatus.ELIGIBLE).length;
  const failed = counts.get(AnnouncementRecipientStatus.FAILED) || 0;
  const sent = counts.get(AnnouncementRecipientStatus.SENT) || 0;
  const finalStatus = latestJob?.status === CommunicationJobStatus.OVERDUE ? "OVERDUE" : announcement.status;
  const maySend = canManage && (announcement.status === AnnouncementStatus.READY || announcement.status === AnnouncementStatus.FAILED || announcement.status === AnnouncementStatus.PARTIAL || latestJob?.status === CommunicationJobStatus.FAILED);
  const mayCancel = canManage && announcement.status !== AnnouncementStatus.SENT && announcement.status !== AnnouncementStatus.SENDING && announcement.status !== AnnouncementStatus.CANCELED;
  const mayEdit = canManage && sent === 0 && (announcement.status === AnnouncementStatus.READY || announcement.status === AnnouncementStatus.SCHEDULED);

  return <main className="content">
    <Link className="back-link" href="/communications"><ArrowLeft size={15} />Kommunikation</Link>
    <PageHeader eyebrow={`Created ${formatDate(announcement.createdAt)} · ${announcement.createdBy}`} title={announcement.subject} description={`From ${announcement.emailConnection?.fromAddress || "unconfigured shared mailbox"}`} icon={Mail} actions={<>{mayEdit ? <Link className="button secondary" href={`/communications/${announcement.id}/edit`}><Pencil size={15} />Bearbeiten</Link> : null}<StatusPill value={finalStatus} /></>} />
    <FlashMessage {...query} />
    {latestJob?.status === CommunicationJobStatus.OVERDUE ? <section className="connection-banner overdue-banner"><Clock3 size={20} /><div><strong>Geplanter Versand verpasst, während die Mobile Musikschule geschlossen war</strong><span>{latestJob.lastError}</span></div>{canManage ? <form action={confirmOverdueAnnouncementAction}><input type="hidden" name="announcementId" value={announcement.id} /><SubmitButton>Bestätigen und senden</SubmitButton></form> : null}</section> : null}
    <section className="metric-strip compact-metrics communication-metrics"><div><span>Empfangsbereit</span><strong>{eligible}</strong><small>Bereinigte Empfänger</small></div><div><span>Angenommen</span><strong>{sent}</strong><small>Vom Server angenommen</small></div><div><span>Fehlgeschlagen</span><strong>{failed}</strong><small>Erneut versuchbare Empfänger</small></div></section>
    <div className="announcement-layout">
      <div className="announcement-main">
        <section className="work-panel message-preview"><div className="panel-heading"><div><Mail size={18} /><h2>Nachricht</h2></div></div><div className="message-subject">{announcement.subject}</div><div className="message-body">{announcement.body}</div>{announcement.attachments.length ? <div className="attachment-list"><strong><Paperclip size={14} />Anhänge</strong>{announcement.attachments.map((attachment) => <span key={attachment.id}>{attachment.fileName}<small>{(attachment.byteSize / 1024).toFixed(1)} KB · {attachment.mimeType}</small></span>)}</div> : null}</section>
        <section className="work-panel top-gap"><div className="panel-heading"><div><UsersRound size={18} /><h2>Empfängerliste</h2></div><span className="muted-copy">{announcement.recipients.length} destinations</span></div><div className="data-table-wrap top-gap"><table className="data-table recipient-table"><thead><tr><th>Empfänger</th><th>Enthalten wegen</th><th>Berechtigung</th><th>Versand</th><th>Versuche</th></tr></thead><tbody>{announcement.recipients.map((recipient) => <tr key={recipient.id}><td><strong>{recipient.displayNameSnapshot}</strong><small className="cell-subtitle">{recipient.emailSnapshot || "Keine E-Mail-Adresse"}</small></td><td><div className="reason-list">{reasons(recipient.inclusionReasonsJson).map((reason) => <span key={reason}>{reason}</span>)}</div></td><td><StatusPill value={recipient.permissionResult} /></td><td><StatusPill value={recipient.status} />{recipient.lastError ? <small className="delivery-error">{recipient.lastError}</small> : null}</td><td>{recipient.attemptCount}{recipient.lastAttemptAt ? <small className="cell-subtitle">{formatDate(recipient.lastAttemptAt)}</small> : null}</td></tr>)}</tbody></table></div></section>
      </div>
      <aside className="detail-aside announcement-aside"><h3>Freigabe</h3><dl className="fact-list"><div><dt>Status</dt><dd><StatusPill value={finalStatus} /></dd></div><div><dt>Geplant</dt><dd>{announcement.scheduledAt ? formatDate(announcement.scheduledAt) : "No"}</dd></div><div><dt>Empfängerliste festgelegt</dt><dd>{announcement.audienceResolvedAt ? formatDate(announcement.audienceResolvedAt) : "No"}</dd></div><div><dt>Gesendet</dt><dd>{announcement.sentAt ? formatDate(announcement.sentAt) : "No"}</dd></div></dl><div className="release-actions">{maySend ? <form action={sendAnnouncementAction}><input type="hidden" name="announcementId" value={announcement.id} /><SubmitButton>{failed ? <><RotateCcw size={16} />{failed} fehlgeschlagene erneut senden</> : <><Send size={16} />An {eligible} senden</>}</SubmitButton></form> : null}{mayCancel ? <form action={cancelAnnouncementAction}><input type="hidden" name="announcementId" value={announcement.id} /><SubmitButton className="button secondary"><Ban size={16} />Rundmail abbrechen</SubmitButton></form> : null}</div><p className="privacy-copy">„Angenommen“ heißt: Der Mailserver hat die Nachricht übernommen, nicht dass sie im Postfach angekommen ist. Adressen und Inhalte stehen nicht im Änderungsprotokoll.</p></aside>
    </div>
  </main>;
}
