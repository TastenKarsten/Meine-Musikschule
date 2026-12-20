"use client";

import { Link2, UserPlus } from "lucide-react";
import { useState } from "react";
import { createGuardianAndLinkStudentAction, linkGuardianStudentAction } from "@/app/actions";
import { SearchSelect, type SearchOption } from "@/components/search-select";
import { SubmitButton } from "@/components/submit-button";

type FamilyLinkManagerProps = {
  personId: string;
  kind: "student" | "guardian";
  options: SearchOption[];
  returnTo: string;
};

function RelationshipFields() {
  return <>
    <label className="field"><span>Beziehung</span><input name="relationshipLabel" placeholder="Mutter, Vater, Großeltern …" /></label>
    <div className="family-link-checks">
      <label className="check-control compact"><input name="primaryContact" type="checkbox" /><span>Hauptkontakt</span></label>
      <label className="check-control compact"><input name="receivesCommunication" type="checkbox" defaultChecked /><span>Erhält E-Mails</span></label>
    </div>
  </>;
}

export function FamilyLinkManager({ personId, kind, options, returnTo }: FamilyLinkManagerProps) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [selectedId, setSelectedId] = useState("");
  const isStudent = kind === "student";

  return <section className="family-link-manager">
    <header>
      <div>
        <strong>{isStudent ? "Erziehungsberechtigte hinzufügen" : "Weiteren Schüler verknüpfen"}</strong>
        <span>{isStudent ? "Im Verzeichnis suchen oder hier neu anlegen. Eine Schülernummer ist nicht nötig." : "Nach Name, Klassenstufe oder Schülernummer suchen."}</span>
      </div>
      {isStudent ? <div aria-label="Art der Verknüpfung" className="segmented-control" role="group">
        <button aria-pressed={mode === "existing"} type="button" onClick={() => setMode("existing")}><Link2 size={15} />Vorhanden</button>
        <button aria-pressed={mode === "new"} type="button" onClick={() => setMode("new")}><UserPlus size={15} />Neue Erziehungsberechtigte</button>
      </div> : null}
    </header>

    {mode === "existing" ? <form action={linkGuardianStudentAction} className="family-link-form">
      <input type="hidden" name="returnTo" value={returnTo} />
      {isStudent ? <input type="hidden" name="studentId" value={personId} /> : <input type="hidden" name="guardianId" value={personId} />}
      <SearchSelect
        name={isStudent ? "guardianId" : "studentId"}
        label={isStudent ? "Erziehungsberechtigte" : "Schüler"}
        placeholder={isStudent ? "Name, E-Mail, Telefon oder verknüpften Schüler suchen" : "Name, Klassenstufe oder Schülernummer suchen"}
        options={options}
        onSelectionChange={setSelectedId}
      />
      <RelationshipFields />
      <SubmitButton disabled={!selectedId}><Link2 size={16} />Beziehung speichern</SubmitButton>
    </form> : <form action={createGuardianAndLinkStudentAction} className="family-link-form">
      <input type="hidden" name="studentId" value={personId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className="family-link-person-fields">
        <label className="field"><span>Vorname</span><input name="firstName" autoComplete="given-name" required /></label>
        <label className="field"><span>Nachname</span><input name="lastName" autoComplete="family-name" required /></label>
        <label className="field"><span>E-Mail</span><input name="email" type="email" autoComplete="email" /></label>
        <label className="field"><span>Telefon</span><input name="phone" type="tel" autoComplete="tel" /></label>
      </div>
      <RelationshipFields />
      <SubmitButton><UserPlus size={16} />Erziehungsberechtigte anlegen und verknüpfen</SubmitButton>
    </form>}
  </section>;
}
