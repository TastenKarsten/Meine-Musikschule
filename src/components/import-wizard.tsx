"use client";

import { FileCheck2, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { decodeCsv, fromHeaderRow, parseCsv } from "@/musikschule/csv";
import { completeNames } from "@/musikschule/schueler-import";
import { isStarMoneyAddressBook } from "@/musikschule/abrechnung-felder";
import Link from "next/link";

type ImportField = { key: string; label: string; required?: boolean; aliases?: string[] };

type UniqueField = { key: string; label: string };

// Musikschule: Umlaute bleiben beim Vergleich der Überschriften erhalten („Schülernummer“).
const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Tabellen-Import mit Zuordnung und Probelauf. Musikschule: liest CSV aus Excel (auch Mac), Numbers und StarMoney,
 * übernimmt die vollständigen Zeilen und zeigt je unvollständiger Zeile, welcher Pflichtwert fehlt.
 * `nameFromField`: Spalte mit dem ganzen Namen, aus der Vor- und Nachname ergänzt werden.
 */
export function ImportWizard({ kind, fields, action, uniqueField, nameFromField }: { kind: string; fields: ImportField[]; action: (formData: FormData) => void | Promise<void>; uniqueField?: UniqueField; nameFromField?: string }) {
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [firstLine, setFirstLine] = useState(2);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [parseError, setParseError] = useState("");
  const [starMoney, setStarMoney] = useState(false);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setIsReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const isMapped = (key: string) => mapping[key] !== null && mapping[key] !== undefined;
  const nameColumn = nameFromField && isMapped(nameFromField);
  // Vor- und Nachname sind auch erfüllt, wenn eine Spalte mit dem ganzen Namen zugeordnet ist.
  const requiredByMapping = (field: ImportField) => field.required && !(nameColumn && (field.key === "firstName" || field.key === "lastName"));
  const mappedRows = useMemo(() => rows.map((row) => {
    const values: Record<string, string> = Object.fromEntries(fields.map((field) => [field.key, mapping[field.key] === null || mapping[field.key] === undefined ? "" : (row[mapping[field.key]!] ?? "").trim()]));
    return nameFromField ? completeNames(values as Record<string, string> & { firstName: string; lastName: string }) : values;
  }), [fields, mapping, rows, nameFromField]);
  const missingFields = fields.filter((field) => requiredByMapping(field) && !isMapped(field.key));
  const rowProblems = useMemo(() => mappedRows.map((row, index) => ({ line: firstLine + index, missing: fields.filter((field) => field.required && !row[field.key]?.trim()).map((field) => field.label) })).filter((entry) => entry.missing.length), [mappedRows, fields, firstLine]);
  const completeRows = useMemo(() => mappedRows.filter((row) => fields.every((field) => !field.required || row[field.key]?.trim())), [mappedRows, fields]);
  const duplicateValues = useMemo(() => {
    if (!uniqueField) return [];
    const occurrences = new Map<string, { value: string; rowNumbers: number[] }>();
    mappedRows.forEach((row, index) => {
      const value = row[uniqueField.key]?.trim();
      if (!value) return;
      const key = value.toLowerCase();
      const occurrence = occurrences.get(key) ?? { value, rowNumbers: [] };
      occurrence.rowNumbers.push(firstLine + index);
      occurrences.set(key, occurrence);
    });
    return [...occurrences.values()].filter((occurrence) => occurrence.rowNumbers.length > 1);
  }, [mappedRows, uniqueField, firstLine]);
  const ready = completeRows.length > 0 && missingFields.length === 0 && duplicateValues.length === 0;
  const shownFields = fields.filter((field) => isMapped(field.key) || (nameColumn && (field.key === "firstName" || field.key === "lastName")));

  async function loadFile(file: File) {
    setParseError("");
    try {
      const all = parseCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
      const candidates = fields.map((field) => [field.key, ...(field.aliases ?? [])].map(normalize));
      // Kopfzeile: die erste der ersten 10 Zeilen, in der eine bekannte Spalte steht.
      const table = fromHeaderRow(all, (cells) => cells.some((cell) => candidates.some((names) => names.includes(normalize(cell)))));
      if (table.length < 2) {
        setParseError("Die CSV-Datei braucht eine Kopfzeile und mindestens eine Datenzeile.");
        return;
      }
      const nextHeaders = table[0];
      // Musikschule: Das StarMoney-Adressbuch enthält Zahler, keine Schüler. Es gehört in die Abrechnung.
      if (kind === "students" && isStarMoneyAddressBook(all[0] ?? [])) {
        setFileName(file.name);
        setHeaders([]);
        setRows([]);
        setStarMoney(true);
        return;
      }
      setStarMoney(false);
      const normalized = nextHeaders.map(normalize);
      const nextMapping: Record<string, number | null> = {};
      const used = new Set<number>();
      for (const [fieldIndex, field] of fields.entries()) {
        const index = normalized.findIndex((header, i) => !used.has(i) && candidates[fieldIndex].includes(header));
        nextMapping[field.key] = index >= 0 ? index : null;
        if (index >= 0) used.add(index);
      }
      setFileName(file.name);
      setHeaders(nextHeaders);
      setRows(table.slice(1));
      setFirstLine(all.length - table.length + 2);
      setMapping(nextMapping);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "Die Datei konnte nicht gelesen werden.");
    }
  }

  const label = kind === "students" ? "Schüler" : "Inventar";
  return <div className="import-wizard">
    <section className="import-step"><div className="import-step-title"><span>1</span><div><h2>{label}-Liste als CSV wählen</h2><p>Die Datei wird lokal in diesem Browser gelesen. Aus Excel oder Numbers als CSV exportieren.</p></div></div><label className={`file-drop${isReady ? "" : " disabled"}`}><input aria-label={`${label}-Liste als CSV wählen`} type="file" accept=".csv,.txt,text/csv,text/plain" disabled={!isReady} onChange={(event) => { const file = event.target.files?.[0]; if (file) void loadFile(file); }} /><Upload size={22} /><strong>{fileName || (isReady ? "CSV-Datei wählen" : "Import wird vorbereitet")}</strong><small>{fileName ? `${rows.length} Zeilen gefunden` : isReady ? "Zum Auswählen klicken" : "Gleich verfügbar"}</small></label>{parseError ? <p className="inline-error">{parseError}</p> : null}{starMoney ? <div className="import-problems"><p><TriangleAlert size={16} /><strong>Das ist das Adressbuch aus StarMoney.</strong> Es enthält Zahler mit Konto und Mandat, keine Schüler. Bitte unter Abrechnung importieren, dort werden Konto- und Mandatszeilen zusammengeführt.</p><p className="top-gap"><Link className="button small primary" href="/abrechnung?bereich=import">Zur Abrechnung</Link></p></div> : null}</section>
    {headers.length ? <section className="import-step"><div className="import-step-title"><span>2</span><div><h2>Spalten zuordnen</h2><p>Festlegen, welche Spalte der Quelldatei welches Feld füllt. Mit * markierte Felder sind Pflicht.</p></div></div><div className="mapping-grid">{fields.map((field) => <label className="field" key={field.key}><span>{field.label}{requiredByMapping(field) ? " *" : ""}</span><select value={mapping[field.key] ?? ""} onChange={(event) => setMapping((current) => ({ ...current, [field.key]: event.target.value === "" ? null : Number(event.target.value) }))}><option value="">Nicht importieren</option>{headers.map((header, index) => <option key={`${header}-${index}`} value={index}>{header || `Spalte ${index + 1}`}</option>)}</select></label>)}</div>{missingFields.length ? <p className="inline-error">Bitte zuordnen: {missingFields.map((field) => field.label).join(", ")}.</p> : null}</section> : null}
    {headers.length ? <section className="import-step">
      <div className="import-step-title"><span>3</span><div><h2>Probelauf (Vorschau)</h2><p>Es ändert sich nichts, bis du die geprüften Zeilen übernimmst.</p></div></div>
      {duplicateValues.length ? <p className="inline-error">{uniqueField!.label} muss eindeutig sein. Doppelte Werte: {duplicateValues.slice(0, 5).map((occurrence) => `${occurrence.value} (Zeilen ${occurrence.rowNumbers.join(", ")})`).join("; ")}{duplicateValues.length > 5 ? `; und ${duplicateValues.length - 5} weitere` : ""}. Vor dem Import ein eindeutiges Merkmal zuordnen.</p> : missingFields.length ? null : <div className="import-ready"><FileCheck2 size={18} /><strong>{completeRows.length} von {mappedRows.length} Zeilen bereit zur Übernahme</strong></div>}
      {!missingFields.length && rowProblems.length ? <div className="import-problems"><p><TriangleAlert size={16} /><strong>{rowProblems.length === 1 ? "1 Zeile wird" : `${rowProblems.length} Zeilen werden`} ausgelassen, weil Pflichtwerte fehlen.</strong> Du kannst sie in der Datei ergänzen und später noch einmal importieren.</p><ul>{rowProblems.slice(0, 10).map((entry) => <li key={entry.line}>Zeile {entry.line}: {entry.missing.join(", ")} fehlt</li>)}</ul>{rowProblems.length > 10 ? <p className="preview-note">und {rowProblems.length - 10} weitere Zeilen</p> : null}</div> : null}
      <div className="data-table-wrap import-preview"><table className="data-table"><thead><tr>{shownFields.map((field) => <th key={field.key}>{field.label}</th>)}</tr></thead><tbody>{mappedRows.slice(0, 5).map((row, index) => <tr key={index}>{shownFields.map((field) => <td key={field.key}>{row[field.key] || "—"}</td>)}</tr>)}</tbody></table></div>
      {mappedRows.length > 5 ? <p className="preview-note">Vorschau: 5 von {mappedRows.length} Zeilen.</p> : null}
      <form action={action} className="import-commit"><input type="hidden" name="rowsJson" value={JSON.stringify(completeRows)} /><div><FileSpreadsheet size={20} /><span><strong>{completeRows.length} Zeilen übernehmen</strong><small>Vorhandene Einträge werden aktualisiert, neue angelegt.</small></span></div><SubmitButton className="button primary" disabled={!ready}>Übernehmen</SubmitButton></form>
      {!ready ? <p className="inline-error">Vor der Übernahme die Zuordnung prüfen.</p> : null}
    </section> : null}
  </div>;
}
