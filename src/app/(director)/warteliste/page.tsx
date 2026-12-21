// Musikschule: Warteliste mit Rückrufterminen und Notizen.
import Link from "next/link";
import { redirect } from "next/navigation";
import { ListOrdered, Phone, Plus } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { dayKey } from "@/musikschule/unterricht";
import { addWaitlistNoteAction, createWaitlistEntryAction, deleteWaitlistEntryAction, updateWaitlistEntryAction } from "@/musikschule/warteliste-actions";
import { WAITLIST_STATUS } from "@/musikschule/warteliste-service";

export const metadata = { title: "Warteliste" };

type Entry = { id: string; name: string; contactName: string | null; phone: string | null; email: string | null; subjectId: string | null; preferredTimes: string | null; callbackAt: Date | null; status: string; notes: string | null; createdAt: Date };

/** Wert für datetime-local in Berliner Ortszeit. */
function localInput(date: Date | null) {
  if (!date) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function callbackText(date: Date) {
  return new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(date) + " Uhr";
}

export default async function WartelistePage({ searchParams }: { searchParams: Promise<{ ansicht?: string; bearbeiten?: string; success?: string; error?: string }> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_PEOPLE")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Warteliste.");
  const canManage = hasPermission(user, "MANAGE_PEOPLE");
  const db = getDb();
  const program = await getProgram(db);
  const archive = query.ansicht === "erledigt";
  const [entries, subjects] = await Promise.all([
    db.msWaitlistEntry.findMany({ where: { programId: program.id, status: archive ? { in: ["ENROLLED", "DECLINED"] } : { notIn: ["ENROLLED", "DECLINED"] } }, include: { subject: true }, orderBy: [{ createdAt: "asc" }] }),
    db.msSubject.findMany({ where: { programId: program.id, active: true }, orderBy: { name: "asc" } }),
  ]);
  const now = new Date();
  const today = dayKey(now);
  // Fällige Rückrufe zuerst (nach Termin), dann ohne Termin in Reihenfolge der Anmeldung.
  const sorted = [...entries].sort((a, b) => (a.callbackAt?.getTime() ?? Infinity) - (b.callbackAt?.getTime() ?? Infinity) || a.createdAt.getTime() - b.createdAt.getTime());
  const due = entries.filter((entry) => entry.callbackAt && dayKey(entry.callbackAt) <= today).length;
  const editing = query.bearbeiten ? entries.find((entry) => entry.id === query.bearbeiten) : undefined;

  return <main className="content">
    <PageHeader eyebrow="Musikschule" title="Warteliste" description="Interessenten, Rückruftermine und Notizen zu Gesprächen." icon={ListOrdered} />
    <FlashMessage success={query.success} error={query.error} />
    <nav className="ms-tabs" aria-label="Ansicht">
      <Link className={archive ? "button small secondary" : "button small primary"} href="/warteliste">Offen ({archive ? "…" : entries.length})</Link>
      <Link className={archive ? "button small primary" : "button small secondary"} href="/warteliste?ansicht=erledigt">Aufgenommen oder abgesagt</Link>
    </nav>

    <section className="work-panel top-gap">
      <div className="panel-heading"><div><ListOrdered size={18} /><h2>{archive ? "Erledigt" : "Wartende"}</h2></div>
        {canManage && !archive ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Neu</summary>
          <form action={createWaitlistEntryAction} className="popover-panel form-grid"><h3>Neu auf die Warteliste</h3><EntryFields subjects={subjects} /><div className="form-actions field-wide"><SubmitButton>Eintragen</SubmitButton></div></form>
        </details> : null}
      </div>
      {!archive && due ? <p className="ms-due"><Phone size={15} /> {due === 1 ? "1 Rückruf ist" : `${due} Rückrufe sind`} heute fällig oder überfällig.</p> : null}

      {editing && canManage ? <form action={updateWaitlistEntryAction} className="form-grid work-panel top-gap">
        <h3 className="field-wide">„{editing.name}“ bearbeiten</h3><input type="hidden" name="id" value={editing.id} />
        <EntryFields entry={editing} subjects={subjects} />
        <div className="form-actions field-wide"><Link className="button secondary" href="/warteliste">Schließen</Link><SubmitButton>Speichern</SubmitButton></div>
      </form> : null}

      {sorted.length ? <ul className="ms-waitlist top-gap">{sorted.map((entry, index) => {
        const overdue = entry.callbackAt && entry.callbackAt < now;
        const dueToday = entry.callbackAt && dayKey(entry.callbackAt) === today;
        return <li key={entry.id} className="ms-wait-card">
          <div className="ms-wait-head">
            <span className="ms-wait-rank">{archive ? "" : index + 1}</span>
            <div className="ms-wait-title">
              <strong>{entry.name}</strong>
              <small>{[entry.subject?.name, entry.contactName ? `Kontakt: ${entry.contactName}` : null, `seit ${dayKey(entry.createdAt).split("-").reverse().join(".")}`].filter(Boolean).join(" · ")}</small>
            </div>
            <span className={entry.status === "WAITING" ? "pill" : entry.status === "DECLINED" ? "pill pill-inactive" : "pill pill-active"}>{WAITLIST_STATUS[entry.status as keyof typeof WAITLIST_STATUS] ?? entry.status}</span>
          </div>
          <div className="ms-wait-body">
            {entry.callbackAt ? <p className={overdue || dueToday ? "ms-callback ms-callback-due" : "ms-callback"}><Phone size={14} /> Rückruf {callbackText(entry.callbackAt)}{overdue && !dueToday ? " (überfällig)" : ""}</p> : null}
            <p className="ms-contact">{entry.phone ? <a href={`tel:${entry.phone.replace(/[^\d+]/g, "")}`}>{entry.phone}</a> : null}{entry.phone && entry.email ? " · " : null}{entry.email ? <a href={`mailto:${entry.email}`}>{entry.email}</a> : null}</p>
            {entry.preferredTimes ? <p className="ms-muted">Wunschzeiten: {entry.preferredTimes}</p> : null}
            {entry.notes ? <pre className="ms-notes">{entry.notes}</pre> : null}
          </div>
          {canManage ? <div className="ms-wait-actions">
            <details><summary className="button small secondary">Notiz / Rückruf</summary>
              <form action={addWaitlistNoteAction} className="form-grid top-gap"><input type="hidden" name="id" value={entry.id} />
                <Field label="Notiz zum Gespräch" wide><textarea name="note" rows={2} placeholder="z. B. Mutter angerufen, möchte Dienstagnachmittag" /></Field>
                <Field label="Nächster Rückruf"><input type="datetime-local" name="callbackAt" defaultValue={localInput(entry.callbackAt)} step={300} /></Field>
                <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
              </form>
            </details>
            <Link className="button small ghost" href={`/warteliste?bearbeiten=${entry.id}${archive ? "&ansicht=erledigt" : ""}`}>Bearbeiten</Link>
            {archive ? <form action={deleteWaitlistEntryAction}><input type="hidden" name="id" value={entry.id} /><SubmitButton className="button small ghost">Löschen</SubmitButton></form> : null}
          </div> : null}
        </li>;
      })}</ul> : <div className="panel-empty">{archive ? "Noch nichts erledigt." : "Niemand auf der Warteliste."}</div>}
    </section>
  </main>;
}

function EntryFields({ entry, subjects }: { entry?: Entry; subjects: Array<{ id: string; name: string }> }) {
  return <>
    <Field label="Name des Schülers / der Schülerin" wide><input name="name" required defaultValue={entry?.name} /></Field>
    <Field label="Ansprechperson" hint="z. B. Elternteil"><input name="contactName" defaultValue={entry?.contactName ?? ""} /></Field>
    <Field label="Fach"><select name="subjectId" defaultValue={entry?.subjectId ?? ""}><option value="">–</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
    <Field label="Telefon"><input name="phone" type="tel" defaultValue={entry?.phone ?? ""} /></Field>
    <Field label="E-Mail"><input name="email" type="email" defaultValue={entry?.email ?? ""} /></Field>
    <Field label="Wunschzeiten" wide><input name="preferredTimes" defaultValue={entry?.preferredTimes ?? ""} placeholder="z. B. Di oder Do ab 15 Uhr" /></Field>
    <Field label="Rückruftermin"><input type="datetime-local" name="callbackAt" defaultValue={localInput(entry?.callbackAt ?? null)} step={300} /></Field>
    <Field label="Status"><select name="status" defaultValue={entry?.status ?? "WAITING"}>{Object.entries(WAITLIST_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <Field label="Notizen" wide><textarea name="notes" rows={3} defaultValue={entry?.notes ?? ""} /></Field>
  </>;
}
