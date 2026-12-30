"use client";
// Musikschule: Import des StarMoney-Adressbuchs in zwei Schritten (Vorschau, dann Übernahme).
import { useActionState } from "react";
import { FlashMessage } from "@/components/flash-message";
import { IMPORT_FIELDS, type ImportField } from "@/musikschule/abrechnung-felder";
import { importStarMoneyAction, type ImportState } from "@/musikschule/abrechnung-actions";

export function ImportStarMoney() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importStarMoneyAction, { step: "start" });
  const rows = state.rows ?? [];
  const valid = rows.filter((row) => !row.problems.length);
  const merged = rows.filter((row) => row.lines.length > 1).length;
  const unclear = rows.filter((row) => row.problems.some((problem) => problem.startsWith("Unklar"))).length;
  // Unklare und fehlerhafte Einträge zuerst, damit sie nicht übersehen werden.
  const sorted = [...rows].sort((a, b) => Number(!a.problems.length) - Number(!b.problems.length) || a.line - b.line);

  return <div className="top-gap">
    <FlashMessage error={state.error} success={state.step === "done" ? state.message : undefined} />

    {state.step !== "preview" ? <form action={action} className="inline-form">
      <input type="file" name="file" accept=".csv,.txt,text/csv" required aria-label="CSV-Datei" />
      <button className="button small primary" disabled={pending}>{pending ? "Wird gelesen …" : "Vorschau anzeigen"}</button>
    </form> : null}

    {state.step === "preview" && state.headers ? <form action={action} className="top-gap">
      <input type="hidden" name="csv" value={state.csv ?? ""} />
      <h3>Spalten zuordnen</h3>
      <div className="form-grid">
        {(Object.keys(IMPORT_FIELDS) as ImportField[]).map((field) => <label key={field} className="field"><span>{IMPORT_FIELDS[field]}</span>
          <select name={`map_${field}`} defaultValue={state.mapping?.[field] ?? ""}>
            <option value="">– nicht übernehmen –</option>
            {state.headers!.map((header, index) => <option key={index} value={index}>{header || `Spalte ${index + 1}`}</option>)}
          </select>
        </label>)}
      </div>
      <div className="form-actions top-gap">
        <button className="button small secondary" disabled={pending}>Vorschau aktualisieren</button>
        <button className="button small primary" name="confirm" value="1" disabled={pending || !valid.length}>{pending ? "Wird übernommen …" : `${valid.length} Einträge übernehmen`}</button>
      </div>
      {rows.length ? <p className="ms-muted top-gap">{state.sourceRows ?? rows.length} Zeilen gelesen, daraus {rows.length} Einträge{merged ? `; ${merged} davon aus mehreren Zeilen zusammengeführt (Konto und Mandat stehen in StarMoney in getrennten Zeilen)` : ""}. {valid.length} können übernommen werden{unclear ? `, ${unclear === 1 ? "1 ist unklar und wird" : `${unclear} sind unklar und werden`} nicht übernommen` : ""}. Schon vorhandene Zahler werden übersprungen.</p> : null}
      {rows.length ? <div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Zeile</th><th>Name</th><th>Anschrift</th><th>IBAN</th><th>Mandat</th><th>Hinweis</th></tr></thead><tbody>
        {sorted.slice(0, 250).map((row) => <tr key={row.line} className={row.problems.length ? "ms-row-problem" : undefined}>
          <td>{row.lines.join(", ")}</td>
          <td>{row.name || "–"}</td>
          <td>{[row.street, [row.postalCode, row.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"}</td>
          <td>{row.iban ? `${row.iban.slice(0, 4)} … ${row.iban.slice(-4)}` : "–"}</td>
          <td>{row.mandateReference ? `${row.mandateReference}${row.mandateSignedAt ? ` vom ${row.mandateSignedAt.split("-").reverse().join(".")}` : ""}` : "–"}</td>
          <td>{row.problems.length ? row.problems.join(", ") : row.iban && row.mandateReference && row.mandateSignedAt ? "Lastschrift" : row.mandateReference && !row.iban ? "Überweisung (Mandat ohne IBAN)" : "Überweisung"}{row.notes.length ? <small className="ms-muted"> · {row.notes.join("; ")}</small> : null}</td>
        </tr>)}
      </tbody></table></div> : null}
      {rows.length > 250 ? <p className="ms-muted">Es werden die ersten 250 von {rows.length} Einträgen angezeigt; übernommen werden alle gültigen.</p> : null}
    </form> : null}
  </div>;
}
