import Link from "next/link";
import { ArrowRight, FileUp, UsersRound, Waypoints } from "lucide-react";
import { redirect } from "next/navigation";
import { importAssetsAction, importStudentsAction } from "@/app/actions";
import { FlashMessage } from "@/components/flash-message";
import { ImportWizard } from "@/components/import-wizard";
import { PageHeader } from "@/components/page-header";
import { hasPermission, requireUser } from "@/lib/auth";
import { MUSIKSCHULE_MODULE } from "@/musikschule/config";

export const metadata = { title: "Import" };

const memberFields = [
  { key: "firstName", label: "Vorname", required: true, aliases: ["first_name", "firstname", "vorname", "vornamen", "rufname", "vorname schüler", "vorname schueler", "schüler vorname"] },
  { key: "lastName", label: "Nachname", required: true, aliases: ["last_name", "lastname", "nachname", "familienname", "zuname", "nachname schüler", "nachname schueler", "schüler nachname"] },
  { key: "fullName", label: "Ganzer Name (falls Vor- und Nachname in einer Spalte)", aliases: ["name", "schüler", "schueler", "schülername", "schuelername", "teilnehmer", "kunde", "full name", "fullname"] },
  { key: "grade", label: "Klassenstufe", aliases: ["klasse", "klassenstufe", "schulklasse", "jahrgang", "jahrgangsstufe", "class", "grade"] },
  { key: "section", label: "Gruppe (z. B. Instrument)", aliases: ["instrument", "fach", "unterrichtsfach", "gruppe", "stimmgruppe", "section"] },
  { key: "schoolStudentId", label: "Schülernummer", aliases: ["school_student_id", "studentid", "id", "schülernummer", "schuelernummer", "kundennummer", "kunden-nr", "kundennr", "nummer", "nr"] },
];

const assetFields = [
  { key: "category", label: "Kategorie", required: true },
  { key: "schoolAssetTag", label: "Inventarnummer", required: true, aliases: ["school_asset_tag", "assettag", "tag"] },
  { key: "make", label: "Hersteller" }, { key: "model", label: "Modell" },
  { key: "serialNumber", label: "Seriennummer", aliases: ["serial_number", "serial"] },
  { key: "size", label: "Größe" }, { key: "condition", label: "Zustand", required: true },
  { key: "purchaseYear", label: "Kaufjahr", aliases: ["purchase_year", "year"] },
  { key: "estimatedValue", label: "Geschätzter Wert", aliases: ["estimated_value", "value"] },
  { key: "location", label: "Ort" },
];

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ kind?: string; success?: string; error?: string }> }) {
  const params = await searchParams;
  const assets = params.kind === "assets";
  const user = await requireUser();
  const canImportPeople = hasPermission(user, "MANAGE_PEOPLE");
  const canImportAssets = hasPermission(user, "MANAGE_INVENTORY");
  if ((!assets && !canImportPeople) || (assets && !canImportAssets)) {
    if (!assets && canImportAssets) redirect("/import?kind=assets");
    redirect("/today?error=Import%20access%20is%20restricted.");
  }
  const canMigrate = hasPermission(user, "RUN_MIGRATION");
  return <main className="content narrow-content"><PageHeader eyebrow="Datenübernahme" title="Daten importieren" description="Tabellendaten zuordnen und abgleichen, bevor sich etwas ändert." icon={FileUp} /><FlashMessage {...params} />{MUSIKSCHULE_MODULE.cuttimeImport && canMigrate ? <section className="migration-route"><span className="panel-icon"><Waypoints size={18} /></span><div><strong>Aus CutTime übernehmen</strong><p>Einmalige, geführte Übernahme aus CutTime. Exportdateien hochladen, es wird nie eine Verbindung zu CutTime aufgebaut.</p></div><Link className="button secondary" href="/import/cuttime">Übernahme öffnen <ArrowRight size={15} /></Link></section> : null}{MUSIKSCHULE_MODULE.cuttimeImport && canImportPeople ? <section className="migration-route"><span className="panel-icon"><UsersRound size={18} /></span><div><strong>Erziehungsberechtigte aus CutTime importieren</strong><p>Die Spalten Guardian 1 und Guardian 2 aus dem CutTime-Mitgliederexport nutzen, um Familien zu verknüpfen.</p></div><Link className="button secondary" href="/import/cuttime-guardians">Erziehungsberechtigte importieren <ArrowRight size={15} /></Link></section> : null}<h2 className="import-section-title">Tabellen-Import</h2><div className="segment-tabs">{canImportPeople ? <Link className={!assets ? "active" : ""} href="/import">Schüler</Link> : null}{canImportAssets ? <Link className={assets ? "active" : ""} href="/import?kind=assets">Inventar</Link> : null}</div>{assets ? <ImportWizard kind="assets" fields={assetFields} action={importAssetsAction} uniqueField={{ key: "schoolAssetTag", label: "Inventarnummer" }} /> : <ImportWizard kind="students" fields={memberFields} action={importStudentsAction} nameFromField="fullName" />}<p className="privacy-copy">Importierte Daten werden Teil der Verwaltung. Probelauf prüfen und Quelldateien sicher aufbewahren.</p></main>;
}
