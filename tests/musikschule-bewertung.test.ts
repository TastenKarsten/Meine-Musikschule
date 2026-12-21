// Musikschule: Tests für Lernstand, Textbausteine, Zeugnisse und KI-Anbindung. Alle Daten sind erfunden.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { DEFAULT_MODULES, composeReport, parseRatings, progress, pseudonymize } from "@/musikschule/bewertung";
import { askOllama, createReportCard, deleteReportCard, finalizeReportCard, isLocalUrl, reviseWithAi, saveAiSettings, saveAssessment, saveTextModule, seedDefaultModules, updateReportCard } from "@/musikschule/bewertung-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const TEST_PROGRAMM = "ms-test-bewertung";
const ACTOR = "test-director";
let schuelerId = "";

beforeAll(async () => {
  await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} });
  schuelerId = randomUUID();
  await db.person.create({ data: { id: schuelerId, programId: TEST_PROGRAMM, firstName: "Fenja", lastName: "Probelauf", studentProfile: { create: { programId: TEST_PROGRAMM, grade: 4 } } } });
});

describe("Musikschule: Bewertungslogik", () => {
  it("liest nur gültige Stufen und berechnet den Fortschritt", () => {
    expect(parseRatings('{"TECHNIK":3,"RHYTHMUS":7,"NOTEN":"2","FOO":1}')).toEqual({ TECHNIK: 3, NOTEN: 2 });
    expect(parseRatings("kaputt")).toEqual({});
    expect(progress({ TECHNIK: 2, NOTEN: 3 }, { TECHNIK: 3, NOTEN: 3, GEHOER: 4 })).toEqual({ TECHNIK: 1, NOTEN: 0 });
    expect(progress(null, { TECHNIK: 3 })).toEqual({});
  });

  it("setzt Zeugnistexte aus Bausteinen der passenden Stufe zusammen", () => {
    const text = composeReport(DEFAULT_MODULES, { TECHNIK: 4, UEBEN: 2 }, { firstName: "Fenja", lastName: "Probelauf", subject: "Klavier", period: "Schuljahr 2031/32", repertoire: "Sonatine in C", goals: null });
    expect(text).toContain("Fenja hat im Zeitraum Schuljahr 2031/32 regelmäßig am Unterricht im Fach Klavier teilgenommen.");
    expect(text).toContain("ausgeprägte Spieltechnik");
    expect(text).toContain("könnte aber noch regelmäßiger");
    expect(text).toContain("Sonatine in C");
    expect(text).not.toContain("nehmen wir uns vor");
    expect(text).not.toMatch(/\{[A-Za-z]+\}/);
  });

  it("ersetzt Namen vor der KI und stellt sie wieder her", () => {
    const masked = pseudonymize("Fenja Probelauf übt gern. Fenja spielt sicher. Fenjas Klang ist schön. Familie Probelauf grüßt.", "Fenja", "Probelauf");
    expect(pseudonymize("Özlem spielt.", "Özlem", "Ünal").text).toBe("[SCHÜLER] spielt.");
    expect(masked.text).not.toContain("Fenja");
    expect(masked.text).not.toContain("Probelauf");
    expect(masked.restore("[SCHÜLER]s Klang.")).toBe("Fenjas Klang.");
  });

  it("erlaubt für die KI nur Adressen im eigenen Netz", () => {
    expect(isLocalUrl("http://127.0.0.1:11434")).toBe(true);
    expect(isLocalUrl("http://192.168.178.20:11434")).toBe(true);
    expect(isLocalUrl("http://mein-mac.local:11434")).toBe(true);
    expect(isLocalUrl("https://api.example.com")).toBe(false);
    expect(isLocalUrl("file:///etc/passwd")).toBe(false);
  });
});

describe("Musikschule: Lernstand und Zeugnis", () => {
  it("erfasst Lernstände, erstellt ein Zeugnis und schließt es ab", async () => {
    await expect(saveAssessment(db, TEST_PROGRAMM, { studentPersonId: schuelerId, date: new Date("2031-11-10T12:00:00"), ratings: {} }, ACTOR)).rejects.toThrow(/Kriterium/);
    await expect(createReportCard(db, TEST_PROGRAMM, { studentPersonId: schuelerId, title: "Zeugnis", periodLabel: "Halbjahr" }, ACTOR)).rejects.toThrow(/Lernstand/);
    await saveAssessment(db, TEST_PROGRAMM, { studentPersonId: schuelerId, date: new Date("2031-11-10T12:00:00"), ratings: { TECHNIK: 2, RHYTHMUS: 3 } }, ACTOR);
    await saveAssessment(db, TEST_PROGRAMM, { studentPersonId: schuelerId, date: new Date("2032-06-20T12:00:00"), ratings: { TECHNIK: 3, RHYTHMUS: 3, MITARBEIT: 5 }, repertoire: "Für Elise (vereinfacht)", goals: "Tonleitern bis zwei Vorzeichen" }, ACTOR);

    expect(await seedDefaultModules(db, TEST_PROGRAMM, ACTOR)).toBe(DEFAULT_MODULES.length);
    expect(await seedDefaultModules(db, TEST_PROGRAMM, ACTOR)).toBe(0);
    await expect(saveTextModule(db, TEST_PROGRAMM, { section: "TECHNIK", level: null, text: "x" }, ACTOR)).rejects.toThrow(/Stufe/);

    const card = await createReportCard(db, TEST_PROGRAMM, { studentPersonId: schuelerId, title: "Zeugnis", periodLabel: "Schuljahr 2031/32" }, ACTOR);
    expect(card.status).toBe("DRAFT");
    expect(card.text).toContain("Spieltechnisch ist Fenja sicher unterwegs");
    expect(card.text).toContain("herausragend engagiert");
    expect(card.text).toContain("Tonleitern bis zwei Vorzeichen");

    const edited = await updateReportCard(db, TEST_PROGRAMM, card.id, { title: "Zeugnis", periodLabel: "Schuljahr 2031/32", text: `${card.text}\n\nEin Zusatz.` }, ACTOR);
    expect(edited.text.endsWith("Ein Zusatz.")).toBe(true);
    await finalizeReportCard(db, TEST_PROGRAMM, card.id, ACTOR);
    await expect(updateReportCard(db, TEST_PROGRAMM, card.id, { title: "x", periodLabel: "y", text: "z" }, ACTOR)).rejects.toThrow(/abgeschlossen/);
    await expect(deleteReportCard(db, TEST_PROGRAMM, card.id, ACTOR)).rejects.toThrow(/abgeschlossen/);
    expect(await db.auditLog.count({ where: { entityType: "MsReportCard", entityId: card.id } })).toBe(3);
  });

  it("überarbeitet mit lokaler KI nur pseudonymisiert und nur wenn eingeschaltet", async () => {
    const card = await createReportCard(db, TEST_PROGRAMM, { studentPersonId: schuelerId, title: "Zeugnis", periodLabel: "Halbjahr" }, ACTOR);
    const fakeFetch = async () => new Response("{}", { status: 200 });
    await expect(reviseWithAi(db, TEST_PROGRAMM, card.id, ACTOR, fakeFetch)).rejects.toThrow(/Keine KI/);
    await expect(saveAiSettings(db, TEST_PROGRAMM, { provider: "OLLAMA", ollamaUrl: "https://ki.example.com", ollamaModel: "gemma3:12b" }, ACTOR)).rejects.toThrow(/eigenen Netz/);
    await expect(saveAiSettings(db, TEST_PROGRAMM, { provider: "BEZAHLT", ollamaUrl: "", ollamaModel: "" }, ACTOR)).rejects.toThrow(/KI-Einstellung/);
    await saveAiSettings(db, TEST_PROGRAMM, { provider: "OLLAMA", ollamaUrl: "http://127.0.0.1:11434/", ollamaModel: "gemma3:12b" }, ACTOR);

    let sent = "";
    let url = "";
    const ollama = (async (input: string | URL | Request, init?: RequestInit) => {
      url = String(input);
      sent = String(init?.body);
      return new Response(JSON.stringify({ message: { role: "assistant", content: "[SCHÜLER] hat sich toll entwickelt." } }), { status: 200 });
    }) as typeof fetch;
    const revised = await reviseWithAi(db, TEST_PROGRAMM, card.id, ACTOR, ollama);
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    expect(sent).not.toContain("Fenja");
    expect(sent).not.toContain("Probelauf");
    expect(sent).toContain("[SCHÜLER]");
    expect(revised.text).toBe("Fenja hat sich toll entwickelt.");
    expect(revised.aiAssisted).toBe(true);

    await expect(askOllama("http://127.0.0.1:11434", "fehlt:1b", "x", (async () => new Response("", { status: 404 })) as typeof fetch)).rejects.toThrow(/ollama pull fehlt:1b/);
    await expect(askOllama("http://127.0.0.1:11434", "m", "x", (async () => { throw new Error("ECONNREFUSED"); }) as typeof fetch)).rejects.toThrow(/nicht erreichbar/);
  });
});
