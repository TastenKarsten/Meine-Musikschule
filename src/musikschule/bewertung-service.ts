// Musikschule: Bewertungen, Textbausteine, Zeugnisse und die optionale KI-Überarbeitung. Jede Änderung wird protokolliert.
import { randomUUID } from "node:crypto";
import type { createPrismaClient } from "@/lib/db";
import { AI_INSTRUCTION, CRITERIA, DEFAULT_MODULES, SECTIONS, composeReport, parseRatings, pseudonymize, type Criterion, type Ratings } from "@/musikschule/bewertung";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

export const AI_PROVIDERS = {
  NONE: "Keine KI (nur Textbausteine)",
  OLLAMA: "Lokale KI auf dem Mac (Ollama)",
} as const;
export type AiProvider = keyof typeof AI_PROVIDERS;

function clean(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function audit(tx: Pick<DatabaseClient, "auditLog">, programId: string, actor: string, action: string, entityType: string, entityId: string, changeSummary: string) {
  return tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action, entityType, entityId, changeSummary } });
}

async function student(db: DatabaseClient, programId: string, personId: string) {
  const person = await db.person.findUnique({ where: { id: personId }, include: { studentProfile: true } });
  if (!person || person.programId !== programId || !person.studentProfile) throw new Error("Schüler oder Schülerin aus dieser Musikschule wählen.");
  return person;
}

// ---------- Bewertungen ----------

export type AssessmentInput = {
  studentPersonId: string;
  subjectId?: string | null;
  date: Date | null;
  ratings: Ratings;
  repertoire?: string | null;
  strengths?: string | null;
  goals?: string | null;
  notes?: string | null;
};

export async function saveAssessment(db: DatabaseClient, programId: string, input: AssessmentInput, actor: string, id?: string) {
  await student(db, programId, input.studentPersonId);
  if (!input.date || Number.isNaN(input.date.getTime())) throw new Error("Datum der Bewertung angeben.");
  const ratings = parseRatings(JSON.stringify(input.ratings));
  if (!Object.keys(ratings).length) throw new Error("Mindestens ein Kriterium bewerten.");
  const subjectId = clean(input.subjectId);
  if (subjectId) {
    const subject = await db.msSubject.findUnique({ where: { id: subjectId } });
    if (!subject || subject.programId !== programId) throw new Error("Fach aus dieser Musikschule wählen.");
  }
  const data = { subjectId, date: input.date, ratingsJson: JSON.stringify(ratings), repertoire: clean(input.repertoire), strengths: clean(input.strengths), goals: clean(input.goals), notes: clean(input.notes) };
  return db.$transaction(async (tx) => {
    if (id) {
      const existing = await tx.msAssessment.findUnique({ where: { id } });
      if (!existing || existing.programId !== programId || existing.studentPersonId !== input.studentPersonId) throw new Error("Bewertung nicht gefunden.");
      const updated = await tx.msAssessment.update({ where: { id }, data });
      await audit(tx, programId, actor, "UPDATE", "MsAssessment", id, "Lernstand geändert");
      return updated;
    }
    const created = await tx.msAssessment.create({ data: { id: randomUUID(), programId, studentPersonId: input.studentPersonId, createdBy: actor, ...data } });
    await audit(tx, programId, actor, "CREATE", "MsAssessment", created.id, "Lernstand erfasst");
    return created;
  });
}

export async function deleteAssessment(db: DatabaseClient, programId: string, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msAssessment.findUnique({ where: { id } });
    if (!existing || existing.programId !== programId) throw new Error("Bewertung nicht gefunden.");
    await tx.msAssessment.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", "MsAssessment", id, "Lernstand gelöscht");
  });
}

// ---------- Textbausteine ----------

/** Legt die Grundausstattung an, wenn noch keine Bausteine vorhanden sind. */
export async function seedDefaultModules(db: DatabaseClient, programId: string, actor: string) {
  const count = await db.msTextModule.count({ where: { programId } });
  if (count) return 0;
  await db.$transaction(async (tx) => {
    await tx.msTextModule.createMany({ data: DEFAULT_MODULES.map((module) => ({ id: randomUUID(), programId, ...module })) });
    await audit(tx, programId, actor, "CREATE", "MsTextModule", programId, `${DEFAULT_MODULES.length} Textbausteine angelegt`);
  });
  return DEFAULT_MODULES.length;
}

function moduleData(section: string, level: number | null, text: string) {
  if (!Object.prototype.hasOwnProperty.call(SECTIONS, section)) throw new Error("Gültigen Abschnitt wählen.");
  const isCriterion = Object.prototype.hasOwnProperty.call(CRITERIA, section);
  if (isCriterion && (level === null || !Number.isInteger(level) || level < 1 || level > 5)) throw new Error("Für Kriterien eine Stufe von 1 bis 5 wählen.");
  const value = text.trim();
  if (!value) throw new Error("Text des Bausteins eingeben.");
  return { section, level: isCriterion ? level : null, text: value };
}

export async function saveTextModule(db: DatabaseClient, programId: string, input: { id?: string; section: string; level: number | null; text: string; active?: boolean }, actor: string) {
  const data = moduleData(input.section, input.level, input.text);
  return db.$transaction(async (tx) => {
    if (input.id) {
      const existing = await tx.msTextModule.findUnique({ where: { id: input.id } });
      if (!existing || existing.programId !== programId) throw new Error("Textbaustein nicht gefunden.");
      const updated = await tx.msTextModule.update({ where: { id: input.id }, data: { ...data, active: input.active ?? existing.active } });
      await audit(tx, programId, actor, "UPDATE", "MsTextModule", input.id, "Textbaustein geändert");
      return updated;
    }
    const created = await tx.msTextModule.create({ data: { id: randomUUID(), programId, ...data } });
    await audit(tx, programId, actor, "CREATE", "MsTextModule", created.id, "Textbaustein angelegt");
    return created;
  });
}

export async function deleteTextModule(db: DatabaseClient, programId: string, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msTextModule.findUnique({ where: { id } });
    if (!existing || existing.programId !== programId) throw new Error("Textbaustein nicht gefunden.");
    await tx.msTextModule.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", "MsTextModule", id, "Textbaustein gelöscht");
  });
}

// ---------- Zeugnisse ----------

/** Erstellt einen Zeugnisentwurf aus der neuesten Bewertung und den aktiven Textbausteinen. */
export async function createReportCard(db: DatabaseClient, programId: string, input: { studentPersonId: string; title: string; periodLabel: string }, actor: string) {
  const person = await student(db, programId, input.studentPersonId);
  const title = input.title.trim() || "Zeugnis";
  const periodLabel = input.periodLabel.trim();
  if (!periodLabel) throw new Error("Zeitraum angeben, z. B. Schuljahr 2026/27.");
  const latest = await db.msAssessment.findFirst({ where: { studentPersonId: person.id }, include: { subject: true }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  if (!latest) throw new Error("Zuerst einen Lernstand erfassen.");
  await seedDefaultModules(db, programId, actor);
  const modules = await db.msTextModule.findMany({ where: { programId, active: true }, orderBy: { createdAt: "asc" } });
  const contract = latest.subject ? null : await db.msContract.findFirst({ where: { studentPersonId: person.id, status: "ACTIVE" }, include: { subject: true } });
  const subject = latest.subject?.name ?? contract?.subject?.name ?? "Instrumentalunterricht";
  const text = composeReport(modules, parseRatings(latest.ratingsJson), { firstName: person.firstName, lastName: person.lastName, subject, period: periodLabel, repertoire: latest.repertoire, goals: latest.goals });
  return db.$transaction(async (tx) => {
    const card = await tx.msReportCard.create({ data: { id: randomUUID(), programId, studentPersonId: person.id, title, periodLabel, text, createdBy: actor } });
    await audit(tx, programId, actor, "CREATE", "MsReportCard", card.id, "Zeugnisentwurf erstellt");
    return card;
  });
}

async function draft(db: DatabaseClient, programId: string, id: string) {
  const card = await db.msReportCard.findUnique({ where: { id } });
  if (!card || card.programId !== programId) throw new Error("Zeugnis nicht gefunden.");
  if (card.status !== "DRAFT") throw new Error("Ein abgeschlossenes Zeugnis kann nicht mehr geändert werden.");
  return card;
}

export async function updateReportCard(db: DatabaseClient, programId: string, id: string, input: { title: string; periodLabel: string; text: string }, actor: string, aiAssisted?: boolean) {
  const card = await draft(db, programId, id);
  const text = input.text.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("Der Zeugnistext ist leer.");
  return db.$transaction(async (tx) => {
    const updated = await tx.msReportCard.update({ where: { id }, data: { title: input.title.trim() || card.title, periodLabel: input.periodLabel.trim() || card.periodLabel, text, aiAssisted: aiAssisted ?? card.aiAssisted } });
    await audit(tx, programId, actor, "UPDATE", "MsReportCard", id, aiAssisted ? "Zeugnistext mit KI überarbeitet" : "Zeugnistext bearbeitet");
    return updated;
  });
}

export async function finalizeReportCard(db: DatabaseClient, programId: string, id: string, actor: string) {
  await draft(db, programId, id);
  return db.$transaction(async (tx) => {
    const updated = await tx.msReportCard.update({ where: { id }, data: { status: "FINAL", finalizedAt: new Date() } });
    await audit(tx, programId, actor, "FINALIZE", "MsReportCard", id, "Zeugnis abgeschlossen");
    return updated;
  });
}

export async function deleteReportCard(db: DatabaseClient, programId: string, id: string, actor: string) {
  await draft(db, programId, id);
  return db.$transaction(async (tx) => {
    await tx.msReportCard.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", "MsReportCard", id, "Zeugnisentwurf gelöscht");
  });
}

// ---------- KI ----------

export async function aiSettings(db: DatabaseClient, programId: string) {
  return (await db.msAiSettings.findUnique({ where: { programId } })) ?? { programId, provider: "NONE", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "gemma3:12b", updatedAt: new Date(0) };
}

/** Nur lokale Adressen sind erlaubt: Schülertexte verlassen den Mac bzw. das Heimnetz nicht. */
export function isLocalUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".local") || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  } catch {
    return false;
  }
}

export async function saveAiSettings(db: DatabaseClient, programId: string, input: { provider: string; ollamaUrl: string; ollamaModel: string }, actor: string) {
  if (!Object.prototype.hasOwnProperty.call(AI_PROVIDERS, input.provider)) throw new Error("Gültige KI-Einstellung wählen.");
  const ollamaUrl = input.ollamaUrl.trim().replace(/\/+$/, "") || "http://127.0.0.1:11434";
  if (!isLocalUrl(ollamaUrl)) throw new Error("Die Ollama-Adresse muss im eigenen Netz liegen, z. B. http://127.0.0.1:11434.");
  const ollamaModel = input.ollamaModel.trim() || "gemma3:12b";
  return db.$transaction(async (tx) => {
    const settings = await tx.msAiSettings.upsert({ where: { programId }, create: { programId, provider: input.provider, ollamaUrl, ollamaModel }, update: { provider: input.provider, ollamaUrl, ollamaModel } });
    await audit(tx, programId, actor, "UPDATE", "MsAiSettings", programId, `KI-Einstellung: ${AI_PROVIDERS[input.provider as AiProvider]}`);
    return settings;
  });
}

type Fetch = typeof fetch;

/** Fragt die lokale Ollama-Instanz. Der Text ist zu diesem Zeitpunkt bereits pseudonymisiert. */
export async function askOllama(url: string, model: string, text: string, fetchImpl: Fetch = fetch) {
  let response: Response;
  try {
    response = await fetchImpl(`${url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages: [{ role: "system", content: AI_INSTRUCTION }, { role: "user", content: text }], options: { temperature: 0.4 } }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new Error("Ollama ist nicht erreichbar. Läuft die Ollama-App auf dem Mac?");
  }
  if (response.status === 404) throw new Error(`Das Modell „${model}“ ist nicht installiert. Im Terminal: ollama pull ${model}`);
  if (!response.ok) throw new Error(`Ollama hat mit Fehler ${response.status} geantwortet.`);
  const body = (await response.json()) as { message?: { content?: string } };
  const answer = body.message?.content?.trim();
  if (!answer) throw new Error("Die KI hat keinen Text geliefert.");
  return answer;
}

/** Lässt den Entwurf von der KI überarbeiten. Namen werden vorher ersetzt und danach wiederhergestellt. */
export async function reviseWithAi(db: DatabaseClient, programId: string, id: string, actor: string, fetchImpl: Fetch = fetch) {
  const card = await draft(db, programId, id);
  const settings = await aiSettings(db, programId);
  if (settings.provider !== "OLLAMA") throw new Error("Keine KI eingerichtet. Unter „KI“ die lokale KI einschalten.");
  if (!isLocalUrl(settings.ollamaUrl)) throw new Error("Die Ollama-Adresse muss im eigenen Netz liegen.");
  const person = await db.person.findUniqueOrThrow({ where: { id: card.studentPersonId } });
  const masked = pseudonymize(card.text, person.firstName, person.lastName);
  const answer = await askOllama(settings.ollamaUrl, settings.ollamaModel, masked.text, fetchImpl);
  return updateReportCard(db, programId, id, { title: card.title, periodLabel: card.periodLabel, text: masked.restore(answer) }, actor, true);
}

export function ratingEntries(ratings: Ratings) {
  return (Object.keys(CRITERIA) as Criterion[]).map((key) => ({ key, label: CRITERIA[key], value: ratings[key] }));
}
