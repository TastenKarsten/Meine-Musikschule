// Musikschule: Benutzernamen sind frei wählbar (Leerzeichen, Umlaute). Alle Daten sind erfunden.
import { describe, expect, it } from "vitest";
import { normalizeUsername } from "@/lib/auth";

describe("Musikschule: Benutzername", () => {
  it("fasst Leerzeichen zusammen und vereinheitlicht Umlaute", () => {
    expect(normalizeUsername("  Karla   Müller ")).toBe("Karla Müller");
    // „ü“ als Zeichen plus Trema (z. B. aus macOS-Dateinamen) wird zur gewohnten Form.
    expect(normalizeUsername("Mu\u0308ller")).toBe("Müller");
  });
});
