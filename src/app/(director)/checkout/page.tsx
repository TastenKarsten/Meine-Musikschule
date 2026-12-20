import { ClipboardPlus } from "lucide-react";
import { redirect } from "next/navigation";
import { checkoutAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { SearchSelect } from "@/components/search-select";
import { AssetCondition, AssetStatus } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import { assetName, titleCase } from "@/lib/format";
import { getProgram } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";

export const metadata = { title: "Verleih" };

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ person?: string; asset?: string; success?: string; error?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  if (!hasPermission(user, "MANAGE_ASSIGNMENTS")) redirect("/today?error=Checkout%20access%20is%20restricted.");
  const program = await getProgram(getDb());
  const [people, groups, assets] = await Promise.all([
    getDb().person.findMany({ where: { programId: program.id, status: "ACTIVE" }, include: { studentProfile: true, classifications: true, groupMemberships: { where: { endedAt: null }, include: { group: true } } }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    getDb().group.findMany({ where: { programId: program.id, active: true }, orderBy: { name: "asc" } }),
    getDb().asset.findMany({ where: { programId: program.id, status: AssetStatus.AVAILABLE }, orderBy: [{ category: "asc" }, { schoolAssetTag: "asc" }] }),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const personOptions = people.map((person) => ({ value: person.id, label: `${person.lastName ? `${person.lastName}, ` : ""}${person.firstName}`, meta: person.studentProfile ? `Grade ${person.studentProfile.grade} · ${person.groupMemberships.map((membership) => membership.group.name).join(", ")} · ${person.studentProfile.schoolStudentId ?? "Keine Schülernummer"}` : `${person.classifications.map(({ classification }) => titleCase(classification)).join(", ")} · ${person.groupMemberships.map((membership) => membership.group.name).join(", ") || "Keine Gruppen"}`, groupIds: person.groupMemberships.map((membership) => membership.groupId) }));
  const assetOptions = assets.map((asset) => ({ value: asset.id, label: `${asset.schoolAssetTag ?? "Ohne Nummer"} · ${assetName(asset)}`, meta: `${titleCase(asset.category)} · ${titleCase(asset.condition)} · ${asset.location ?? "Kein Ort"}`, scanCodes: [asset.schoolAssetTag, asset.serialNumber].filter((code): code is string => Boolean(code)) }));
  return <main className="content station-content"><PageHeader eyebrow="Ausleihstation" title="Gegenstand verleihen" description="Verantwortung und Zustand in einem Schritt erfassen." icon={ClipboardPlus} /><FlashMessage {...params} /><form action={checkoutAction} className="station-form"><section><span className="step-number">1</span><div><h2>Person wählen</h2><p>Aktive Schüler, Mitarbeiter, Förderer oder externe Kontakte suchen</p><SearchSelect name="personId" label="Person" placeholder="Personenverzeichnis durchsuchen" options={personOptions} defaultValue={params.person} relatedSelect={{ name: "groupId", label: "Gruppenbezug", options: groups.map((group) => ({ value: group.id, label: group.name })) }} /></div></section><section><span className="step-number">2</span><div><h2>Verfügbaren Gegenstand wählen</h2><p>Nach Nummer, Beschreibung, Kategorie, Zustand oder Ort suchen</p><SearchSelect name="assetId" label="Inventar" placeholder="Verfügbares Inventar suchen" options={assetOptions} defaultValue={params.asset} scanLabel="Verfügbaren Gegenstand scannen" /></div></section><section><span className="step-number">3</span><div><h2>Zustand und Daten erfassen</h2><div className="form-grid"><Field label="Zustand bei Ausgabe"><select name="conditionOut" defaultValue={AssetCondition.GOOD}>{Object.values(AssetCondition).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select></Field><Field label="Ausgabedatum"><input name="checkedOutAt" type="date" defaultValue={today} required /></Field><Field label="Rückgabe bis"><input name="expectedReturnAt" type="date" /></Field><Field label="Notiz zur Ausleihe"><input name="notes" placeholder="Optional" /></Field></div><label className="check-control"><input name="agreementOnFile" type="checkbox" /><span><strong>Leihvertrag liegt vor</strong><small>Kann später in den Personendaten geändert werden.</small></span></label></div></section><div className="station-submit"><SubmitButton>Verleih abschließen</SubmitButton><span>Der Status ändert sich auf „Verliehen“.</span></div></form></main>;
}
