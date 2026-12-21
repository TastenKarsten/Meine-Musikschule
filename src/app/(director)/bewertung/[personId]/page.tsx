// Musikschule: Lernstand, Verlauf und Zeugnisse einer Schülerin bzw. eines Schülers.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Award, NotebookPen, History, Plus, Printer, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { CRITERIA, LEVELS, parseRatings, progress, type Criterion, type Ratings } from "@/musikschule/bewertung";
import { createReportCardAction, deleteAssessmentAction, deleteReportCardAction, finalizeReportCardAction, reviseReportCardAction, saveAssessmentAction, updateReportCardAction } from "@/musikschule/bewertung-actions";
import { aiSettings } from "@/musikschule/bewertung-service";
import { germanDate } from "@/musikschule/abrechnung-anzeige";
import { RatingDots } from "@/musikschule/components/rating-dots";
import { dayKey } from "@/musikschule/unterricht";

export const metadata = { title: "Lernstand" };

const KEYS = Object.keys(CRITERIA) as Criterion[];

function schoolYear(now = new Date()) {
  const [year, month] = dayKey(now).split("-").map(Number);
  const start = month >= 8 ? year : year - 1;
  return `Schuljahr ${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}

type Query = { lernstand?: string; zeugnis?: string; success?: string; error?: string };

export default async function LernstandPage({ params, searchParams }: { params: Promise<{ personId: string }>; searchParams: Promise<Query> }) {
  const [{ personId }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_NOTES")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Bewertungen.");
  const canManage = hasPermission(user, "MANAGE_PEOPLE");
  const db = getDb();
  const program = await getProgram(db);
  const person = await db.person.findUnique({
    where: { id: personId },
    include: {
      studentProfile: true,
      msAssessments: { include: { subject: true }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] },
      msReportCards: { orderBy: { createdAt: "desc" } },
      msContracts: { where: { status: "ACTIVE" }, include: { subject: true } },
    },
  });
  if (!person || person.programId !== program.id || !person.studentProfile) notFound();
  const [subjects, settings] = await Promise.all([
    db.msSubject.findMany({ where: { programId: program.id, active: true }, orderBy: { name: "asc" } }),
    aiSettings(db, program.id),
  ]);
  const assessments = person.msAssessments.map((entry) => ({ ...entry, ratings: parseRatings(entry.ratingsJson) }));
  const latest = assessments[0];
  const previous = assessments[1];
  const delta = latest ? progress(previous?.ratings ?? null, latest.ratings) : {};
  const editing = query.lernstand ? assessments.find((entry) => entry.id === query.lernstand) : undefined;
  const card = query.zeugnis ? person.msReportCards.find((entry) => entry.id === query.zeugnis) : undefined;
  const defaultSubject = person.msContracts.find((contract) => contract.subjectId)?.subjectId ?? "";
  const history = [...assessments].slice(0, 6).reverse();
  const name = `${person.firstName} ${person.lastName}`;
  const base = `/bewertung/${person.id}`;

  return <main className="content">
    <Link href="/bewertung" className="ms-back"><ArrowLeft size={15} />Alle Schüler</Link>
    <PageHeader eyebrow="Bewertung" title={name} description={[...new Set(person.msContracts.map((contract) => contract.subject?.name).filter(Boolean))].join(", ") || "Lernstand und Zeugnisse"} icon={NotebookPen}
      actions={<Link className="button secondary small" href={`/roster/${person.id}`}>Personenakte</Link>} />
    <FlashMessage success={query.success} error={query.error} />

    {card ? <ReportEditor card={card} studentPersonId={person.id} canManage={canManage} aiEnabled={settings.provider === "OLLAMA"} /> : null}

    <div className="ms-assess-grid">
      <section className="work-panel">
        <div className="panel-heading"><div><NotebookPen size={18} /><h2>Wissensstand</h2></div>
          {latest ? <span className="ms-muted ms-nomargin">Stand {germanDate(latest.date)}{latest.subject ? ` · ${latest.subject.name}` : ""}</span> : null}
        </div>
        {latest ? <>
          <ul className="ms-criteria">{KEYS.map((key) => {
            const value = latest.ratings[key];
            const change = delta[key];
            return <li key={key}>
              <span className="ms-criterion-label">{CRITERIA[key]}</span>
              <RatingDots value={value} />
              <span className="ms-criterion-level">{value ? LEVELS[value] : "–"}</span>
              <span className={change ? (change > 0 ? "ms-delta up" : "ms-delta down") : "ms-delta"}>{change ? <>{change > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}{change > 0 ? `+${change}` : change}</> : null}</span>
            </li>;
          })}</ul>
          <dl className="ms-facts">
            {latest.strengths ? <div><dt>Stärken</dt><dd>{latest.strengths}</dd></div> : null}
            {latest.repertoire ? <div><dt>Repertoire</dt><dd>{latest.repertoire}</dd></div> : null}
            {latest.goals ? <div><dt>Nächste Ziele</dt><dd>{latest.goals}</dd></div> : null}
            {latest.notes ? <div><dt>Interne Notiz</dt><dd>{latest.notes}</dd></div> : null}
          </dl>
        </> : <div className="panel-empty">Noch kein Lernstand erfasst.</div>}
      </section>

      {canManage ? <section className="work-panel" id="erfassen">
        <div className="panel-heading"><div><Plus size={18} /><h2>{editing ? `Lernstand vom ${germanDate(editing.date)} bearbeiten` : "Lernstand erfassen"}</h2></div></div>
        <AssessmentForm key={editing?.id ?? "neu"} studentPersonId={person.id} subjects={subjects} entry={editing} prefill={editing ? undefined : latest?.ratings} defaultSubject={defaultSubject} />
        {editing ? <p className="top-gap"><Link href={base} className="button small ghost">Abbrechen</Link></p> : null}
      </section> : null}
    </div>

    {history.length > 1 ? <section className="work-panel top-gap">
      <div className="panel-heading"><div><History size={18} /><h2>Lernfortschritt</h2></div></div>
      <div className="ms-progress-scroll"><table className="ms-progress">
        <thead><tr><th>Kriterium</th>{history.map((entry) => <th key={entry.id}>{germanDate(entry.date).slice(0, 6)}<br /><small>{entry.date.getFullYear()}</small></th>)}</tr></thead>
        <tbody>{KEYS.map((key) => <tr key={key}><th>{CRITERIA[key]}</th>{history.map((entry) => { const value = entry.ratings[key]; return <td key={entry.id}><span className={value ? `ms-heat ms-heat-${value}` : "ms-heat"}>{value ?? "–"}</span></td>; })}</tr>)}</tbody>
      </table></div>
    </section> : null}

    <section className="work-panel top-gap">
      <div className="panel-heading"><div><Award size={18} /><h2>Zeugnisse</h2></div>
        {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Neues Zeugnis</summary>
          <form action={createReportCardAction} className="popover-panel form-grid"><h3>Zeugnis aus Textbausteinen</h3>
            <input type="hidden" name="studentPersonId" value={person.id} />
            <Field label="Titel"><input name="title" defaultValue="Zeugnis" /></Field>
            <Field label="Zeitraum"><input name="periodLabel" defaultValue={schoolYear()} required /></Field>
            <p className="ms-muted field-wide">Der Entwurf wird aus dem neuesten Lernstand und den aktiven Textbausteinen zusammengesetzt. Danach kannst du ihn frei bearbeiten{settings.provider === "OLLAMA" ? " oder von der lokalen KI überarbeiten lassen" : ""}.</p>
            <div className="form-actions field-wide"><SubmitButton>Entwurf erstellen</SubmitButton></div>
          </form></details> : null}
      </div>
      {person.msReportCards.length ? <ul className="ms-cards">{person.msReportCards.map((entry) => <li key={entry.id}>
        <Link href={`${base}?zeugnis=${entry.id}`} className={entry.id === card?.id ? "ms-card-row current" : "ms-card-row"}>
          <strong>{entry.title}</strong><span>{entry.periodLabel}</span>
          <span className={entry.status === "FINAL" ? "pill pill-active" : "pill"}>{entry.status === "FINAL" ? `abgeschlossen ${germanDate(entry.finalizedAt)}` : "Entwurf"}</span>
          {entry.aiAssisted ? <span className="pill" title="Mit lokaler KI überarbeitet"><Sparkles size={11} />KI</span> : null}
        </Link>
      </li>)}</ul> : <div className="panel-empty">Noch kein Zeugnis.</div>}
    </section>

    {assessments.length ? <section className="work-panel top-gap">
      <div className="panel-heading"><div><History size={18} /><h2>Alle Lernstände</h2></div></div>
      <ul className="ms-cards">{assessments.map((entry) => {
        const values = Object.values(entry.ratings);
        return <li key={entry.id} className="ms-card-row">
          <strong>{germanDate(entry.date)}</strong><span>{[entry.subject?.name, `${values.length} Kriterien bewertet`].filter(Boolean).join(" · ")}</span>
          {canManage ? <span className="ms-actions"><Link className="button small ghost" href={`${base}?lernstand=${entry.id}#erfassen`}>Bearbeiten</Link>
            <form action={deleteAssessmentAction}><input type="hidden" name="id" value={entry.id} /><input type="hidden" name="studentPersonId" value={person.id} /><SubmitButton className="button small ghost">Löschen</SubmitButton></form></span> : null}
        </li>;
      })}</ul>
    </section> : null}
  </main>;
}

function AssessmentForm({ studentPersonId, subjects, entry, prefill, defaultSubject }: {
  studentPersonId: string; subjects: Array<{ id: string; name: string }>; defaultSubject: string; prefill?: Ratings;
  entry?: { id: string; date: Date; subjectId: string | null; ratings: Ratings; repertoire: string | null; strengths: string | null; goals: string | null; notes: string | null };
}) {
  const ratings = entry?.ratings ?? prefill ?? {};
  return <form action={saveAssessmentAction} className="form-grid">
    <input type="hidden" name="studentPersonId" value={studentPersonId} />
    {entry ? <input type="hidden" name="id" value={entry.id} /> : null}
    <Field label="Datum"><input type="date" name="date" required defaultValue={dayKey(entry?.date ?? new Date())} /></Field>
    <Field label="Fach"><select name="subjectId" defaultValue={entry?.subjectId ?? defaultSubject}><option value="">–</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
    <fieldset className="ms-fieldset field-wide">
      <legend className="ms-legend">Stufen: 1 {LEVELS[1]} · 3 {LEVELS[3]} · 5 {LEVELS[5]}</legend>
      {KEYS.map((key) => <div key={key} className="ms-scale-row">
        <span>{CRITERIA[key]}</span>
        <div className="ms-scale" role="radiogroup" aria-label={CRITERIA[key]}>
          {[1, 2, 3, 4, 5].map((step) => <label key={step} title={LEVELS[step]}><input type="radio" name={`rating_${key}`} value={step} defaultChecked={ratings[key] === step} /><span>{step}</span></label>)}
          <label title="nicht bewerten"><input type="radio" name={`rating_${key}`} value="" defaultChecked={ratings[key] === undefined} /><span>–</span></label>
        </div>
      </div>)}
    </fieldset>
    <Field label="Stärken" wide><textarea name="strengths" rows={2} defaultValue={entry?.strengths ?? ""} placeholder="z. B. schöner Klang, gutes Gedächtnis" /></Field>
    <Field label="Repertoire" wide><textarea name="repertoire" rows={2} defaultValue={entry?.repertoire ?? ""} placeholder="Stücke, Etüden, Tonleitern" /></Field>
    <Field label="Nächste Ziele" wide><textarea name="goals" rows={2} defaultValue={entry?.goals ?? ""} placeholder="z. B. Dur-Tonleitern bis vier Vorzeichen" /></Field>
    <Field label="Interne Notiz" hint="Erscheint nicht im Zeugnis" wide><textarea name="notes" rows={2} defaultValue={entry?.notes ?? ""} /></Field>
    <div className="form-actions field-wide"><SubmitButton>{entry ? "Speichern" : "Lernstand speichern"}</SubmitButton></div>
  </form>;
}

function ReportEditor({ card, studentPersonId, canManage, aiEnabled }: { card: { id: string; title: string; periodLabel: string; text: string; status: string; aiAssisted: boolean; finalizedAt: Date | null }; studentPersonId: string; canManage: boolean; aiEnabled: boolean }) {
  const final = card.status === "FINAL";
  const words = card.text.split(/\s+/).filter(Boolean).length;
  return <section className="work-panel ms-report-editor">
    <div className="panel-heading"><div><Award size={18} /><h2>{card.title} · {card.periodLabel}</h2></div>
      <span className="ms-actions"><Link className="button small secondary" href={`/druck/zeugnis/${card.id}`} target="_blank"><Printer size={15} />Drucken</Link><Link className="button small ghost" href={`/bewertung/${studentPersonId}`}>Schließen</Link></span>
    </div>
    {final || !canManage ? <div className="ms-report-text">{card.text.split("\n\n").map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div> : <form action={updateReportCardAction} className="form-grid">
      <input type="hidden" name="id" value={card.id} /><input type="hidden" name="studentPersonId" value={studentPersonId} />
      <Field label="Titel"><input name="title" defaultValue={card.title} /></Field>
      <Field label="Zeitraum"><input name="periodLabel" defaultValue={card.periodLabel} /></Field>
      <Field label={`Zeugnistext (${words} Wörter)`} wide><textarea name="text" rows={12} defaultValue={card.text} className="ms-report-textarea" /></Field>
      <div className="form-actions field-wide ms-report-actions">
        <button type="submit" formAction={deleteReportCardAction} className="button ghost">Entwurf löschen</button>
        {aiEnabled ? <button type="submit" formAction={reviseReportCardAction} className="button secondary"><Sparkles size={15} />Mit lokaler KI überarbeiten</button> : <Link className="button ghost" href="/bewertung?ansicht=ki">KI einrichten</Link>}
        <SubmitButton>Speichern</SubmitButton>
      </div>
    </form>}
    {!final && canManage ? <form action={finalizeReportCardAction} className="ms-finalize"><input type="hidden" name="id" value={card.id} /><input type="hidden" name="studentPersonId" value={studentPersonId} />
      <p className="ms-muted ms-nomargin">Erst speichern, dann abschließen. Danach ist der Text nicht mehr änderbar.</p><SubmitButton className="button small secondary">Zeugnis abschließen</SubmitButton></form> : null}
    {card.aiAssisted ? <p className="ms-muted"><Sparkles size={12} /> Mit lokaler KI überarbeitet.</p> : null}
  </section>;
}
