// Musikschule: Schülerbewertung – Übersicht, Textbausteine und KI-Einstellung.
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookText, ChevronRight, NotebookPen, Cpu, Plus, Users } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { CRITERIA, LEVELS, SECTIONS, parseRatings } from "@/musikschule/bewertung";
import { deleteTextModuleAction, saveAiSettingsAction, saveTextModuleAction, seedModulesAction } from "@/musikschule/bewertung-actions";
import { AI_PROVIDERS, aiSettings } from "@/musikschule/bewertung-service";
import { germanDate } from "@/musikschule/abrechnung-anzeige";
import { RatingDots } from "@/musikschule/components/rating-dots";

export const metadata = { title: "Bewertung" };

type Ansicht = "schueler" | "bausteine" | "ki";

export default async function BewertungPage({ searchParams }: { searchParams: Promise<{ ansicht?: string; suche?: string; abschnitt?: string; success?: string; error?: string }> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_NOTES")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Bewertungen.");
  const canManage = hasPermission(user, "MANAGE_PEOPLE");
  const canSettings = hasPermission(user, "MANAGE_SETTINGS");
  const ansicht: Ansicht = query.ansicht === "bausteine" || query.ansicht === "ki" ? query.ansicht : "schueler";
  const program = await getProgram(getDb());
  const tabs = [
    { key: "schueler", label: "Schüler", icon: Users },
    { key: "bausteine", label: "Textbausteine", icon: BookText },
    { key: "ki", label: "KI", icon: Cpu },
  ] as const;
  return <main className="content">
    <PageHeader eyebrow="Musikschule" title="Bewertung" description="Lernfortschritt und Wissensstand festhalten, Zeugnisse aus Textbausteinen schreiben." icon={NotebookPen} />
    <FlashMessage success={query.success} error={query.error} />
    <nav className="ms-tabs" aria-label="Bereiche der Bewertung">{tabs.map((tab) => <Link key={tab.key} className={tab.key === ansicht ? "button small primary" : "button small secondary"} href={`/bewertung?ansicht=${tab.key}`}><tab.icon size={15} />{tab.label}</Link>)}</nav>
    <div className="top-gap">
      {ansicht === "schueler" ? await Schueler({ programId: program.id, search: query.suche ?? "" }) : null}
      {ansicht === "bausteine" ? await Bausteine({ programId: program.id, canManage, section: query.abschnitt }) : null}
      {ansicht === "ki" ? await Ki({ programId: program.id, canSettings }) : null}
    </div>
  </main>;
}

async function Schueler({ programId, search }: { programId: string; search: string }) {
  const db = getDb();
  const term = search.trim();
  const students = await db.person.findMany({
    where: { programId, status: "ACTIVE", studentProfile: { isNot: null }, ...(term ? { OR: [{ firstName: { contains: term } }, { lastName: { contains: term } }] } : {}) },
    include: {
      msAssessments: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 1 },
      msReportCards: { select: { status: true } },
      msContracts: { where: { status: "ACTIVE" }, include: { subject: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 500,
  });
  return <section className="work-panel">
    <div className="panel-heading"><div><Users size={18} /><h2>Schülerinnen und Schüler</h2></div>
      <form className="ms-search" action="/bewertung"><input type="search" name="suche" defaultValue={term} placeholder="Name suchen" aria-label="Name suchen" /></form>
    </div>
    {students.length ? <ul className="ms-assess-list">{students.map((student) => {
      const latest = student.msAssessments[0];
      const ratings = latest ? parseRatings(latest.ratingsJson) : {};
      const values = Object.values(ratings);
      const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
      const subjects = [...new Set(student.msContracts.map((contract) => contract.subject?.name).filter(Boolean))].join(", ");
      const drafts = student.msReportCards.filter((card) => card.status === "DRAFT").length;
      return <li key={student.id}><Link href={`/bewertung/${student.id}`} className="ms-assess-row">
        <span className="ms-avatar" aria-hidden>{student.firstName.charAt(0)}{student.lastName.charAt(0)}</span>
        <span className="ms-assess-name"><strong>{student.firstName} {student.lastName}</strong><small>{[subjects || null, latest ? `Lernstand vom ${germanDate(latest.date)}` : "Noch kein Lernstand", drafts ? `${drafts} Zeugnisentwurf${drafts > 1 ? "e" : ""}` : null].filter(Boolean).join(" · ")}</small></span>
        {average !== null ? <span className="ms-assess-level"><RatingDots value={Math.round(average)} /><small>{LEVELS[Math.round(average)]}</small></span> : <span className="pill">offen</span>}
        <ChevronRight size={18} className="ms-chevron" />
      </Link></li>;
    })}</ul> : <div className="panel-empty">{term ? "Niemand gefunden." : "Noch keine Schüler angelegt."}</div>}
  </section>;
}

async function Bausteine({ programId, canManage, section }: { programId: string; canManage: boolean; section?: string }) {
  const db = getDb();
  const modules = await db.msTextModule.findMany({ where: { programId }, orderBy: [{ section: "asc" }, { level: "asc" }, { createdAt: "asc" }] });
  const order = Object.keys(SECTIONS);
  const active = section && order.includes(section) ? section : null;
  const grouped = order.map((key) => ({ key, label: SECTIONS[key as keyof typeof SECTIONS], items: modules.filter((module) => module.section === key) })).filter((group) => !active || group.key === active);
  return <section className="work-panel">
    <div className="panel-heading"><div><BookText size={18} /><h2>Textbausteine</h2></div>
      {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Neuer Baustein</summary>
        <form action={saveTextModuleAction} className="popover-panel form-grid"><h3>Neuer Textbaustein</h3><ModuleFields /><div className="form-actions field-wide"><SubmitButton>Anlegen</SubmitButton></div></form>
      </details> : null}
    </div>
    <p className="ms-muted">Platzhalter: {"{Vorname}"}, {"{Name}"}, {"{Fach}"}, {"{Zeitraum}"}, {"{Repertoire}"}, {"{Ziele}"}. Für jedes Kriterium wird der Baustein der bewerteten Stufe verwendet. Bitte ohne Pronomen formulieren, dann passt der Text für alle.</p>
    {!modules.length ? <div className="panel-empty">Noch keine Textbausteine. {canManage ? <form action={seedModulesAction} className="inline-form top-gap"><SubmitButton>Grundausstattung anlegen ({Object.keys(CRITERIA).length * 5 + 4} Bausteine)</SubmitButton></form> : null}</div> : <>
      <nav className="ms-chips top-gap" aria-label="Abschnitt"><Link className={!active ? "pill pill-active" : "pill"} href="/bewertung?ansicht=bausteine">Alle</Link>{order.map((key) => <Link key={key} className={active === key ? "pill pill-active" : "pill"} href={`/bewertung?ansicht=bausteine&abschnitt=${key}`}>{SECTIONS[key as keyof typeof SECTIONS]}</Link>)}</nav>
      {grouped.filter((group) => group.items.length).map((group) => <div key={group.key} className="ms-module-group">
        <h3>{group.label}</h3>
        <ul className="ms-modules">{group.items.map((module) => <li key={module.id} className={module.active ? "ms-module" : "ms-module ms-module-off"}>
          {module.level ? <span className="ms-module-level" title={LEVELS[module.level]}>{module.level}</span> : <span className="ms-module-level ms-module-any">·</span>}
          <p>{module.text}</p>
          {canManage ? <details className="popover wide ms-module-edit"><summary className="button small ghost">Bearbeiten</summary>
            <form action={saveTextModuleAction} className="popover-panel form-grid"><h3>Textbaustein bearbeiten</h3><input type="hidden" name="id" value={module.id} /><ModuleFields module={module} />
              <input type="hidden" name="activePresent" value="1" />
              <label className="check-control compact field-wide"><input type="checkbox" name="active" defaultChecked={module.active} /><span>Aktiv (wird für neue Zeugnisse verwendet)</span></label>
              <div className="form-actions field-wide"><button type="submit" formAction={deleteTextModuleAction} className="button ghost">Löschen</button><SubmitButton>Speichern</SubmitButton></div>
            </form></details> : null}
        </li>)}</ul>
      </div>)}
    </>}
  </section>;
}

function ModuleFields({ module }: { module?: { section: string; level: number | null; text: string } }) {
  return <>
    <Field label="Abschnitt"><select name="section" defaultValue={module?.section ?? "TECHNIK"}>{Object.entries(SECTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <Field label="Stufe" hint="Nur bei Kriterien"><select name="level" defaultValue={module?.level ?? ""}><option value="">–</option>{Object.entries(LEVELS).map(([value, label]) => <option key={value} value={value}>{value} · {label}</option>)}</select></Field>
    <Field label="Text" wide><textarea name="text" rows={3} required defaultValue={module?.text ?? ""} placeholder="{Vorname} spielt rhythmisch sicher und hält das Tempo gut." /></Field>
  </>;
}

async function Ki({ programId, canSettings }: { programId: string; canSettings: boolean }) {
  const settings = await aiSettings(getDb(), programId);
  return <section className="work-panel">
    <div className="panel-heading"><div><Cpu size={18} /><h2>KI für Zeugnistexte</h2></div></div>
    <div className="ms-ai-info">
      <p>Die KI formuliert einen Zeugnisentwurf auf Wunsch flüssiger. Sie läuft <strong>lokal auf dem Mac</strong> mit der kostenlosen App Ollama. Kein Text verlässt den Mac oder das Heimnetz. Vor der Übergabe wird der Name durch [SCHÜLER] ersetzt und danach wieder eingesetzt. Bewertungen und Notizen werden nicht übergeben, nur der Entwurfstext.</p>
      <ol>
        <li>Ollama von ollama.com laden und starten.</li>
        <li>Im Terminal einmalig: <code>ollama pull {settings.ollamaModel}</code> (ca. 8 GB, braucht einen Mac mit mindestens 16 GB Arbeitsspeicher; auf kleineren Macs <code>gemma3:4b</code>).</li>
        <li>Hier „Lokale KI“ wählen und speichern.</li>
      </ol>
      <p className="ms-muted">Die KI macht Vorschläge. Den Text bitte immer lesen und anpassen, bevor das Zeugnis abgeschlossen wird.</p>
    </div>
    {canSettings ? <form action={saveAiSettingsAction} className="form-grid top-gap">
      <Field label="KI verwenden"><select name="provider" defaultValue={settings.provider}>{Object.entries(AI_PROVIDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Modell"><input name="ollamaModel" defaultValue={settings.ollamaModel} /></Field>
      <Field label="Ollama-Adresse" hint="Nur Adressen im eigenen Netz" wide><input name="ollamaUrl" defaultValue={settings.ollamaUrl} inputMode="url" /></Field>
      <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
    </form> : <p className="ms-muted top-gap">Aktuell: {AI_PROVIDERS[settings.provider as keyof typeof AI_PROVIDERS] ?? settings.provider}</p>}
  </section>;
}
