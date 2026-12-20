import { ClipboardCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { checkinAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { SearchSelect } from "@/components/search-select";
import { AssetCondition } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import { assetName, titleCase } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";

export const metadata = { title: "Rücknahme" };

export default async function CheckinPage({ searchParams }: { searchParams: Promise<{ assignment?: string; success?: string; error?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  if (!hasPermission(user, "MANAGE_ASSIGNMENTS")) redirect("/today?error=Check-in%20access%20is%20restricted.");
  const program = await getProgram(getDb());
  const assignments = await getDb().assignment.findMany({ where: { asset: { programId: program.id }, checkedInAt: null }, include: { asset: true, person: true, group: true }, orderBy: { asset: { schoolAssetTag: "asc" } } });
  const today = new Date().toISOString().slice(0, 10);
  const assignmentOptions = assignments.map((assignment) => ({ value: assignment.id, label: `${assignment.asset.schoolAssetTag ?? "Ohne Nummer"} · ${assetName(assignment.asset)}`, meta: `${assignment.person.lastName}, ${assignment.person.firstName}${assignment.group ? ` · ${assignment.group.name}` : ""}`, scanCodes: [assignment.asset.schoolAssetTag, assignment.asset.serialNumber].filter((code): code is string => Boolean(code)) }));
  return <main className="content station-content"><PageHeader eyebrow="Rücknahmestation" title="Gegenstand zurücknehmen" description="Ausleihe abschließen und Schaden vermerken, ohne doppelte Eingabe." icon={ClipboardCheck} /><FlashMessage {...params} /><form action={checkinAction} className="station-form"><section><span className="step-number">1</span><div><h2>Verliehenen Gegenstand wählen</h2><p>Nach Inventarnummer, Beschreibung, Person oder Gruppe suchen</p><SearchSelect name="assignmentId" label="Aktuelle Ausleihe" placeholder="Laufende Ausleihen suchen" options={assignmentOptions} defaultValue={params.assignment} scanLabel="Verliehenen Gegenstand scannen" /></div></section><section><span className="step-number">2</span><div><h2>Prüfen und abschließen</h2><div className="form-grid"><Field label="Zustand bei Rückgabe"><select name="conditionIn" defaultValue={AssetCondition.GOOD}>{Object.values(AssetCondition).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select></Field><Field label="Rückgabedatum"><input name="checkedInAt" type="date" defaultValue={today} required /></Field><Field label="Notiz zur Rückgabe" wide><textarea name="notes" rows={3} placeholder="Optionale Notiz zu Zustand oder Rückgabe" /></Field></div><label className="check-control danger-check"><input name="openRepair" type="checkbox" /><span><strong>Reparatur für Schaden öffnen</strong><small>Der Gegenstand geht im selben Schritt direkt in die Reparatur.</small></span></label><Field label="Beschreibung der Reparatur"><input name="repairDescription" placeholder="Nur nötig, wenn eine Reparatur geöffnet wird" /></Field></div></section><div className="station-submit"><SubmitButton>Rücknahme abschließen</SubmitButton><span>Der Ausleihverlauf bleibt dauerhaft erhalten.</span></div></form></main>;
}
