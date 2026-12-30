// Musikschule: Tests für den Schüler-Import. Alle Namen sind erfunden.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/lib/db";
import { importStudents } from "@/lib/inventory-service";
import { completeNames, parseGrade, splitFullName } from "@/musikschule/schueler-import";

const db = createPrismaClient(process.env.DATABASE_URL);
afterAll(async () => { await db.$disconnect(); });
const PROGRAMM = "ms-test-schuelerimport";

beforeAll(async () => {
  await db.program.upsert({ where: { id: PROGRAMM }, create: { id: PROGRAMM, name: "Test-Musikschule Import" }, update: {} });
});

describe("Musikschule: Schüler-Import lesen", () => {
  it("teilt ganze Namen und liest Klassenstufen", () => {
    expect(splitFullName("Beispiel, Mia")).toEqual({ firstName: "Mia", lastName: "Beispiel" });
    expect(splitFullName("Anna Lena  Muster")).toEqual({ firstName: "Anna Lena", lastName: "Muster" });
    expect(splitFullName("Mia")).toBeNull();
    expect(parseGrade("3a")).toBe(3);
    expect(parseGrade("Klasse 7")).toBe(7);
    expect(parseGrade("Erwachsene")).toBeNull();
    expect(parseGrade("")).toBeNull();
    expect(completeNames({ firstName: "", lastName: "", fullName: "Testmann, Tom" })).toMatchObject({ firstName: "Tom", lastName: "Testmann" });
    expect(completeNames({ firstName: "Eva", lastName: "", fullName: "" })).toMatchObject({ firstName: "Eva", lastName: "" });
  });
});

describe("Musikschule: Schüler übernehmen", () => {
  it("legt Schüler ohne Klassenstufe und Gruppe an und aktualisiert sie später", async () => {
    const first = await importStudents(db, PROGRAMM, [
      { firstName: "Mia", lastName: "Importtest", grade: null, section: null },
      { firstName: "Tom", lastName: "Importtest", grade: 4, section: "Klavier" },
    ], "test-director");
    expect(first).toEqual({ created: 2, updated: 0 });
    const mia = await db.person.findFirstOrThrow({ where: { programId: PROGRAMM, firstName: "Mia" }, include: { studentProfile: true, groupMemberships: true } });
    expect(mia.studentProfile?.grade).toBe(0);
    expect(mia.groupMemberships).toHaveLength(0);
    const again = await importStudents(db, PROGRAMM, [{ firstName: "Mia", lastName: "Importtest", grade: 2, section: null }, { firstName: "Tom", lastName: "Importtest", grade: null, section: null }], "test-director");
    expect(again).toEqual({ created: 0, updated: 2 });
    const tom = await db.person.findFirstOrThrow({ where: { programId: PROGRAMM, firstName: "Tom" }, include: { studentProfile: true } });
    // Eine leere Klassenstufe überschreibt keine vorhandene.
    expect(tom.studentProfile?.grade).toBe(4);
    await expect(importStudents(db, PROGRAMM, [{ firstName: "", lastName: "X", grade: null, section: null }], "test-director")).rejects.toThrow(/Vor- und Nachname/);
  });
});
