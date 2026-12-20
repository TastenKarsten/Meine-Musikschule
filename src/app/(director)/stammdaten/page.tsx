// Musikschule: Stammdaten – Rechnungsempfänger, Unterrichtsorte und Fächer.
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, MapPin, Plus, ReceiptText, SquareLibrary } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { createBillingPartyAction, createLocationAction, createSubjectAction, setSubjectActiveAction, updateBillingPartyAction, updateLocationAction } from "@/musikschule/actions";
import { BillingPartyFields } from "@/musikschule/components/billing-party-fields";
import { LOCATION_KINDS, maskIban } from "@/musikschule/validierung";

export const metadata = { title: "Stammdaten" };

type Bereich = "empfaenger" | "orte" | "faecher";

export default async function StammdatenPage({ searchParams }: { searchParams: Promise<{ bereich?: string; bearbeiten?: string; success?: string; error?: string }> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  const canViewBilling = hasPermission(user, "VIEW_FINANCIALS");
  const canManageBilling = hasPermission(user, "MANAGE_FINANCIALS");
  const canManageSettings = hasPermission(user, "MANAGE_SETTINGS");
  if (!canViewBilling && !hasPermission(user, "VIEW_PEOPLE")) redirect("/today?error=Kein%20Zugriff%20auf%20die%20Stammdaten.");
  const bereich: Bereich = query.bereich === "orte" || query.bereich === "faecher" ? query.bereich : canViewBilling ? "empfaenger" : "orte";
  const db = getDb();
  const program = await getProgram(db);

  const tabs: Array<{ key: Bereich; label: string; icon: typeof MapPin; visible: boolean }> = [
    { key: "empfaenger", label: "Rechnungsempfänger", icon: ReceiptText, visible: canViewBilling },
    { key: "orte", label: "Unterrichtsorte", icon: MapPin, visible: true },
    { key: "faecher", label: "Fächer", icon: BookOpen, visible: true },
  ];

  return <main className="content">
    <PageHeader eyebrow="Verwaltung" title="Stammdaten" description="Rechnungsempfänger, Unterrichtsorte und Fächer deiner Musikschule." icon={SquareLibrary} />
    <FlashMessage success={query.success} error={query.error} />
    <nav className="ms-tabs" aria-label="Bereiche der Stammdaten">{tabs.filter((tab) => tab.visible).map((tab) => <Link key={tab.key} className={tab.key === bereich ? "button small primary" : "button small secondary"} href={`/stammdaten?bereich=${tab.key}`}><tab.icon size={15} />{tab.label}</Link>)}</nav>
    <div className="top-gap">
      {bereich === "empfaenger" && canViewBilling ? await BillingParties({ programId: program.id, canManage: canManageBilling, editId: query.bearbeiten }) : null}
      {bereich === "orte" ? await Locations({ programId: program.id, canManage: canManageSettings, editId: query.bearbeiten }) : null}
      {bereich === "faecher" ? await Subjects({ programId: program.id, canManage: canManageSettings }) : null}
    </div>
  </main>;
}

async function BillingParties({ programId, canManage, editId }: { programId: string; canManage: boolean; editId?: string }) {
  const parties = await getDb().msBillingParty.findMany({
    where: { programId },
    include: { students: { include: { student: true } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  const editing = editId ? parties.find((party) => party.id === editId) : undefined;
  return <section className="work-panel">
    <div className="panel-heading"><div><ReceiptText size={18} /><h2>Rechnungsempfänger</h2></div>
      {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Neu</summary>
        <form action={createBillingPartyAction} className="popover-panel form-grid"><h3>Neuer Rechnungsempfänger</h3><input type="hidden" name="returnTo" value="/stammdaten" /><BillingPartyFields /><div className="form-actions field-wide"><SubmitButton>Anlegen</SubmitButton></div></form>
      </details> : null}
    </div>
    {editing && canManage ? <form action={updateBillingPartyAction} className="form-grid work-panel top-gap">
      <h3 className="field-wide">„{editing.name}“ bearbeiten</h3>
      <input type="hidden" name="id" value={editing.id} /><input type="hidden" name="returnTo" value={`/stammdaten?bearbeiten=${editing.id}`} />
      <BillingPartyFields party={editing} />
      <div className="form-actions field-wide"><Link className="button secondary" href="/stammdaten">Schließen</Link><SubmitButton>Speichern</SubmitButton></div>
    </form> : null}
    {parties.length ? <div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Name</th><th>Anschrift</th><th>Schüler</th><th>Zahlung</th><th>Status</th></tr></thead><tbody>
      {parties.map((party) => <tr key={party.id}>
        <td><Link className="row-link" href={`/stammdaten?bearbeiten=${party.id}`}>{party.name}</Link>{party.isBusiness ? <small> · Geschäftskunde</small> : null}</td>
        <td>{[party.street, [party.postalCode, party.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"}</td>
        <td>{party.students.map((link) => <Link key={link.studentPersonId} className="row-link" href={`/roster/${link.studentPersonId}`}>{link.student.firstName} {link.student.lastName}</Link>).reduce<React.ReactNode[]>((all, item, index) => index ? [...all, ", ", item] : [item], []) }{party.students.length ? null : "–"}</td>
        <td>{party.directDebit ? `Lastschrift ${maskIban(party.iban)}` : "Überweisung"}</td>
        <td>{party.active ? "Aktiv" : "Inaktiv"}</td>
      </tr>)}
    </tbody></table></div> : <div className="panel-empty">Noch keine Rechnungsempfänger. Eltern, erwachsene Schüler, Schulen oder Kitas, die Rechnungen erhalten.</div>}
  </section>;
}

function LocationFields({ location }: { location?: { name: string; kind: string; street: string | null; postalCode: string | null; city: string | null; distanceKm: number; notes: string | null; active: boolean } }) {
  return <>
    <Field label="Bezeichnung" wide><input name="name" required defaultValue={location?.name} placeholder="z. B. Hausbesuch Familie Muster oder Grundschule am Park" /></Field>
    <Field label="Art"><select name="kind" defaultValue={location?.kind ?? "HOME_VISIT"}>{Object.entries(LOCATION_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
    <Field label="Entfernung einfach (km)" hint="Ab deinem Wohnort, für das Fahrtenbuch"><input name="distanceKm" inputMode="decimal" defaultValue={location ? String(location.distanceKm).replace(".", ",") : "0"} /></Field>
    <Field label="Straße und Hausnummer" wide><input name="street" defaultValue={location?.street ?? ""} /></Field>
    <Field label="PLZ"><input name="postalCode" defaultValue={location?.postalCode ?? ""} inputMode="numeric" pattern="\d{5}" maxLength={5} /></Field>
    <Field label="Ort"><input name="city" defaultValue={location?.city ?? ""} /></Field>
    <Field label="Hinweise" wide><textarea name="notes" rows={2} defaultValue={location?.notes ?? ""} placeholder="z. B. Klingel, Parken, Raum" /></Field>
    {location ? <label className="check-control compact"><input type="checkbox" name="active" defaultChecked={location.active} /><span>Aktiv</span></label> : null}
  </>;
}

async function Locations({ programId, canManage, editId }: { programId: string; canManage: boolean; editId?: string }) {
  const locations = await getDb().msLocation.findMany({ where: { programId }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  const editing = editId ? locations.find((location) => location.id === editId) : undefined;
  return <section className="work-panel">
    <div className="panel-heading"><div><MapPin size={18} /><h2>Unterrichtsorte</h2></div>
      {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Neu</summary>
        <form action={createLocationAction} className="popover-panel form-grid"><h3>Neuer Unterrichtsort</h3><LocationFields /><div className="form-actions field-wide"><SubmitButton>Anlegen</SubmitButton></div></form>
      </details> : null}
    </div>
    {editing && canManage ? <form action={updateLocationAction} className="form-grid work-panel top-gap">
      <h3 className="field-wide">„{editing.name}“ bearbeiten</h3><input type="hidden" name="id" value={editing.id} />
      <LocationFields location={editing} />
      <div className="form-actions field-wide"><Link className="button secondary" href="/stammdaten?bereich=orte">Schließen</Link><SubmitButton>Speichern</SubmitButton></div>
    </form> : null}
    {locations.length ? <div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Bezeichnung</th><th>Art</th><th>Anschrift</th><th>Entfernung</th><th>Status</th></tr></thead><tbody>
      {locations.map((location) => <tr key={location.id}>
        <td>{canManage ? <Link className="row-link" href={`/stammdaten?bereich=orte&bearbeiten=${location.id}`}>{location.name}</Link> : location.name}</td>
        <td>{LOCATION_KINDS[location.kind as keyof typeof LOCATION_KINDS] ?? location.kind}</td>
        <td>{[location.street, [location.postalCode, location.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"}</td>
        <td>{location.distanceKm.toLocaleString("de-DE")} km</td>
        <td>{location.active ? "Aktiv" : "Inaktiv"}</td>
      </tr>)}
    </tbody></table></div> : <div className="panel-empty">Noch keine Unterrichtsorte. Hausbesuche, Schulen und Kitas mit Anschrift und Entfernung.</div>}
  </section>;
}

async function Subjects({ programId, canManage }: { programId: string; canManage: boolean }) {
  const subjects = await getDb().msSubject.findMany({ where: { programId }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  return <section className="work-panel">
    <div className="panel-heading"><div><BookOpen size={18} /><h2>Fächer und Instrumente</h2></div></div>
    {canManage ? <form action={createSubjectAction} className="inline-form"><input name="name" required placeholder="z. B. Klavier, Gitarre, Musikalische Früherziehung" aria-label="Neues Fach" /><SubmitButton className="button small primary">Hinzufügen</SubmitButton></form> : null}
    {subjects.length ? <div className="pill-row top-gap">{subjects.map((subject) => <form key={subject.id} action={setSubjectActiveAction} className="inline-form">
      <input type="hidden" name="id" value={subject.id} /><input type="hidden" name="active" value={String(!subject.active)} />
      <span className={subject.active ? "pill pill-active" : "pill pill-inactive"}>{subject.name}</span>
      {canManage ? <SubmitButton className="button small ghost">{subject.active ? "Deaktivieren" : "Aktivieren"}</SubmitButton> : null}
    </form>)}</div> : <div className="panel-empty top-gap">Noch keine Fächer angelegt.</div>}
  </section>;
}
