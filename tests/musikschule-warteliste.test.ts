// Musikschule: Tests für die Warteliste. Alle Daten sind erfunden.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { addWaitlistNote, createWaitlistEntry, deleteWaitlistEntry, updateWaitlistEntry } from "@/musikschule/warteliste-service";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const TEST_PROGRAMM = "ms-test-warteliste";
const ACTOR = "test-director";
beforeAll(async () => { await db.program.upsert({ where: { id: TEST_PROGRAMM }, create: { id: TEST_PROGRAMM, name: "Test-Musikschule" }, update: {} }); });

describe("Musikschule: Berliner Ortszeit", () => {
  it("liest Eingaben aus datetime-local unabhängig von der Server-Zeitzone", async () => {
    const { berlinDateTime } = await import("@/musikschule/unterricht");
    expect(berlinDateTime("2026-12-21T17:00").toISOString()).toBe("2026-12-21T16:00:00.000Z");
    expect(berlinDateTime("2027-07-01T09:30").toISOString()).toBe("2027-07-01T07:30:00.000Z");
    expect(berlinDateTime("2027-03-28T03:30").toISOString()).toBe("2027-03-28T01:30:00.000Z");
  });
});

describe("Musikschule: Warteliste", () => {
  it("legt Interessenten an, ergänzt Notizen und Rückruf und protokolliert alles", async () => {
    await expect(createWaitlistEntry(db, TEST_PROGRAMM, { name: " " }, ACTOR)).rejects.toThrow(/Namen/);
    await expect(createWaitlistEntry(db, TEST_PROGRAMM, { name: "Lotta Beispiel", email: "kein-mail" }, ACTOR)).rejects.toThrow(/E-Mail/);
    const eintrag = await createWaitlistEntry(db, TEST_PROGRAMM, { name: "Lotta Beispiel", contactName: "Eva Beispiel", phone: "0361 000000", preferredTimes: "Di ab 15 Uhr", callbackAt: new Date("2032-05-04T16:30:00+02:00") }, ACTOR);
    expect(eintrag.status).toBe("WAITING");

    const mitNotiz = await addWaitlistNote(db, eintrag.id, "Angerufen, meldet sich nach den Ferien", new Date("2032-05-20T10:00:00+02:00"), ACTOR);
    expect(mitNotiz.status).toBe("CONTACTED");
    expect(mitNotiz.notes).toMatch(/: Angerufen, meldet sich nach den Ferien$/);
    expect(mitNotiz.callbackAt?.toISOString()).toBe("2032-05-20T08:00:00.000Z");
    const zweite = await addWaitlistNote(db, eintrag.id, "Probestunde vereinbart", undefined, ACTOR);
    expect(zweite.notes?.split("\n")).toHaveLength(2);
    expect(zweite.callbackAt?.toISOString()).toBe("2032-05-20T08:00:00.000Z");

    const aufgenommen = await updateWaitlistEntry(db, eintrag.id, { name: "Lotta Beispiel", status: "ENROLLED", notes: zweite.notes }, ACTOR);
    expect(aufgenommen.status).toBe("ENROLLED");
    await expect(updateWaitlistEntry(db, eintrag.id, { name: "Lotta Beispiel", status: "UNBEKANNT" }, ACTOR)).rejects.toThrow(/Status/);
    await deleteWaitlistEntry(db, eintrag.id, ACTOR);
    expect(await db.auditLog.count({ where: { entityType: "MsWaitlistEntry", entityId: eintrag.id } })).toBe(5);
  });
});
