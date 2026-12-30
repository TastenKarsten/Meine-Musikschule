// Musikschule: Hilfen für den Schüler-Import aus einer Tabelle (Excel, Numbers, StarMoney, alte Verwaltung).
// Pflicht sind nur Vor- und Nachname. Fehlende Werte werden nicht erfunden: Zeilen ohne Namen werden ausgelassen und gemeldet.

export type StudentImportFields = { firstName: string; lastName: string; fullName?: string; grade?: string; section?: string; schoolStudentId?: string };

/** Ganze Namen aufteilen: „Müller, Anna“ oder „Anna Müller“ (letztes Wort als Nachname). */
export function splitFullName(value: string): { firstName: string; lastName: string } | null {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  const comma = /^([^,]+),\s*(.+)$/.exec(text);
  if (comma) return { lastName: comma[1].trim(), firstName: comma[2].trim() };
  const parts = text.split(" ");
  if (parts.length < 2) return null;
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

/** Klassenstufe aus „3“, „3a“, „3. Klasse“ oder „Klasse 3“. Ohne Zahl (z. B. „Erwachsene“) bleibt sie leer. */
export function parseGrade(value: string | undefined): number | null {
  const match = /(\d{1,2})/.exec(value ?? "");
  if (!match) return null;
  const grade = Number(match[1]);
  return grade >= 0 && grade <= 13 ? grade : null;
}

/** Ergänzt Vor- und Nachname aus einer Spalte „Name“, wenn die einzelnen Spalten leer sind. */
export function completeNames<T extends Partial<StudentImportFields>>(row: T): T {
  if (row.firstName?.trim() && row.lastName?.trim()) return row;
  const split = row.fullName ? splitFullName(row.fullName) : null;
  if (!split) return row;
  return { ...row, firstName: row.firstName?.trim() || split.firstName, lastName: row.lastName?.trim() || split.lastName };
}
