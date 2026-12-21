"use server";
// Musikschule: Server-Aktionen für Lernstand, Textbausteine, Zeugnisse und KI-Einstellung.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { CRITERIA, type Criterion, type Ratings } from "@/musikschule/bewertung";
import { createReportCard, deleteAssessment, deleteReportCard, deleteTextModule, finalizeReportCard, reviseWithAi, saveAiSettings, saveAssessment, saveTextModule, seedDefaultModules, updateReportCard } from "@/musikschule/bewertung-service";
import { actor, checked, date, optional, run, safeReturn, text } from "@/musikschule/form-helpers";

async function programId() {
  return (await getProgram(getDb())).id;
}

function ratings(formData: FormData): Ratings {
  const result: Ratings = {};
  for (const key of Object.keys(CRITERIA) as Criterion[]) {
    const value = Number(text(formData, `rating_${key}`));
    if (value >= 1 && value <= 5) result[key] = value;
  }
  return result;
}

function studentPath(formData: FormData) {
  return safeReturn(formData, `/bewertung/${encodeURIComponent(text(formData, "studentPersonId"))}`);
}

export async function saveAssessmentAction(formData: FormData) {
  const id = text(formData, "id") || undefined;
  await run(studentPath(formData), id ? "Lernstand gespeichert." : "Lernstand erfasst.", async () => saveAssessment(getDb(), await programId(), {
    studentPersonId: text(formData, "studentPersonId"), subjectId: optional(formData, "subjectId"), date: date(formData, "date"), ratings: ratings(formData),
    repertoire: optional(formData, "repertoire"), strengths: optional(formData, "strengths"), goals: optional(formData, "goals"), notes: optional(formData, "notes"),
  }, await actor("MANAGE_PEOPLE"), id));
}

export async function deleteAssessmentAction(formData: FormData) {
  await run(studentPath(formData), "Lernstand gelöscht.", async () => deleteAssessment(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_PEOPLE")));
}

export async function seedModulesAction() {
  let count = 0;
  await run("/bewertung?ansicht=bausteine", "", async () => { count = await seedDefaultModules(getDb(), await programId(), await actor("MANAGE_PEOPLE")); }, () => count ? `${count} Textbausteine angelegt.` : "Es sind bereits Textbausteine vorhanden.");
}

export async function saveTextModuleAction(formData: FormData) {
  const levelText = text(formData, "level");
  await run("/bewertung?ansicht=bausteine", "Textbaustein gespeichert.", async () => saveTextModule(getDb(), await programId(), {
    id: text(formData, "id") || undefined, section: text(formData, "section"), level: levelText ? Number(levelText) : null, text: text(formData, "text"), active: formData.has("activePresent") ? checked(formData, "active") : undefined,
  }, await actor("MANAGE_PEOPLE")));
}

export async function deleteTextModuleAction(formData: FormData) {
  await run("/bewertung?ansicht=bausteine", "Textbaustein gelöscht.", async () => deleteTextModule(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_PEOPLE")));
}

export async function createReportCardAction(formData: FormData) {
  let id = "";
  const base = studentPath(formData);
  await run(base, "Zeugnisentwurf erstellt.", async () => {
    id = (await createReportCard(getDb(), await programId(), { studentPersonId: text(formData, "studentPersonId"), title: text(formData, "title"), periodLabel: text(formData, "periodLabel") }, await actor("MANAGE_PEOPLE"))).id;
  }, undefined, () => `${base.split("?")[0]}?zeugnis=${id}`);
}

function cardPath(formData: FormData) {
  return `/bewertung/${encodeURIComponent(text(formData, "studentPersonId"))}?zeugnis=${encodeURIComponent(text(formData, "id"))}`;
}

export async function updateReportCardAction(formData: FormData) {
  await run(cardPath(formData), "Zeugnis gespeichert.", async () => updateReportCard(getDb(), await programId(), text(formData, "id"), { title: text(formData, "title"), periodLabel: text(formData, "periodLabel"), text: text(formData, "text") }, await actor("MANAGE_PEOPLE")));
}

export async function reviseReportCardAction(formData: FormData) {
  await run(cardPath(formData), "Die KI hat den Text überarbeitet. Bitte prüfen.", async () => {
    const db = getDb();
    const id = text(formData, "id");
    const username = await actor("MANAGE_PEOPLE");
    const program = await programId();
    // Ungespeicherte Änderungen zuerst sichern, damit die KI den aktuellen Text bekommt.
    if (formData.has("text")) await updateReportCard(db, program, id, { title: text(formData, "title"), periodLabel: text(formData, "periodLabel"), text: text(formData, "text") }, username);
    return reviseWithAi(db, program, id, username);
  });
}

export async function finalizeReportCardAction(formData: FormData) {
  await run(cardPath(formData), "Zeugnis abgeschlossen.", async () => finalizeReportCard(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_PEOPLE")));
}

export async function deleteReportCardAction(formData: FormData) {
  const base = `/bewertung/${encodeURIComponent(text(formData, "studentPersonId"))}`;
  await run(base, "Zeugnisentwurf gelöscht.", async () => deleteReportCard(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_PEOPLE")));
}

export async function saveAiSettingsAction(formData: FormData) {
  await run("/bewertung?ansicht=ki", "KI-Einstellung gespeichert.", async () => saveAiSettings(getDb(), await programId(), { provider: text(formData, "provider"), ollamaUrl: text(formData, "ollamaUrl"), ollamaModel: text(formData, "ollamaModel") }, await actor("MANAGE_SETTINGS")));
}
