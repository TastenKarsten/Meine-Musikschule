import { Download, FileBarChart } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PrintButton } from "@/components/print-button";
import { getDb } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { allStageTwoReports } from "@/lib/reports";
import { getProgram } from "@/lib/program-context";
import { hasPermission, requireUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { assessmentBatches, financialTransactions, studentBalances } from "@/lib/financial-reports";
import { announcementHistory, contactReadiness, deliveryOutcomes } from "@/lib/communications-reports";
import { libraryCatalog, libraryComponentIssues, libraryLoans, libraryPerformanceHistory, libraryResourcePresence, overdueLibraryLoans } from "@/lib/library-reports";
import { formCampaignCompletion, formReminderHistory, formResponseExtract, formRetentionStatus, formUploadRegister, outstandingFormRequests } from "@/lib/forms-reports";
import { eventAbsenceReport, eventAttendanceReport, eventEquipmentReport, eventRoster, eventRsvpReport, eventTripRoster, eventVolunteerReport } from "@/lib/events-reports";

export const metadata = { title: "Berichte" };
export const dynamic = "force-dynamic";

const definitions = [
  { key: "who-has-what", title: "Wer hat was", description: "Alle laufenden Ausleihen mit Person, Gruppe, Gegenstand, Daten und Leihvertrag.", countKey: "holdings" },
  { key: "unassigned-assets", title: "Nicht verliehene Gegenstände", description: "Verfügbares, fehlendes, ausgemustertes und in Reparatur befindliches Inventar ohne Ausleiher.", countKey: "unassigned" },
  { key: "overdue-returns", title: "Überfällige Rückgaben", description: "Ausleihen nach dem vereinbarten Rückgabedatum, älteste zuerst.", countKey: "outstanding" },
  { key: "flagged-components", title: "Fehlende oder beschädigte Teile", description: "Koffer und Zubehör, die geprüft oder ersetzt werden müssen.", countKey: "flaggedComponents" },
  { key: "repair-cost-by-period", title: "Reparaturkosten je Zeitraum", description: "Anzahl und Kosten der Reparaturen je Zeitraum.", countKey: "costsByPeriod" },
  { key: "repair-cost-by-asset", title: "Reparaturkosten je Gegenstand insgesamt", description: "Häufigkeit und Gesamtkosten der Reparaturen je Gegenstand.", countKey: "costsByAsset" },
] as const;

const financialDefinitions = [
  { key: "student-balances", title: "Salden der Schülerkonten", description: "Forderungen, Zahlungen, Gutschriften, Stornos und aktueller Saldo für jedes Schülerkonto.", countKey: "balances" },
  { key: "financial-transactions", title: "Buchungsjournal", description: "Das vollständige, unveränderliche Buchungsjournal mit Datum, Gruppe, Verweis und buchender Person.", countKey: "transactions" },
  { key: "assessment-batches", title: "Verlauf der Gruppenforderungen", description: "Sammelforderungen mit Schülerzahl, Betrag je Schüler und Gesamtsumme.", countKey: "batches" },
] as const;

const communicationDefinitions = [
  { key: "announcement-history", title: "Verlauf der Rundmails", description: "Betreff, Zeitplan, Empfängerzahl, angenommene Zustellungen und Fehler.", countKey: "history" },
  { key: "delivery-outcomes", title: "Ergebnis der Zustellung", description: "Bereinigte Empfängerliste, Berechtigung, Anzahl der Versuche und letzter Zustellstatus.", countKey: "outcomes" },
  { key: "contact-readiness", title: "Erreichbarkeit", description: "Nutzbare Adressen, fehlende E-Mails, deaktivierte Kontakte, ungültige Adressen und Sperren.", countKey: "contacts" },
] as const;

const libraryDefinitions = [
  { key: "library-catalog", title: "Katalog der Notenbibliothek", description: "Alle Notensätze mit Status, Standort, Stimmen, Aufführungen und Ressourcen.", countKey: "catalog" },
  { key: "library-loans", title: "Verlauf der Notenausleihen", description: "Laufende und abgeschlossene Notenausleihen mit Ausleiher, Daten, Zeitraum und Ergebnis.", countKey: "loans" },
  { key: "overdue-library-loans", title: "Überfällige Notenausleihen", description: "Notensätze, die nach dem Rückgabedatum noch ausgeliehen sind.", countKey: "overdueLoans" },
  { key: "library-components", title: "Verlauf der Notenmängel", description: "Fehlende, beschädigte, ersetzte und erledigte Mängel an Partituren und Stimmen.", countKey: "components" },
  { key: "library-performances", title: "Aufführungen", description: "Aufgeführte Stücke nach Datum, Termin, Gruppe, Leitung und Zeitraum.", countKey: "performances" },
  { key: "library-resources", title: "Verzeichnis digitaler Ressourcen", description: "Verwaltete Dateien und Links mit Prüfsumme, Größe und Status, ohne Dateiinhalte.", countKey: "resources" },
] as const;

const formDefinitions = [
  { key: "form-campaigns", title: "Rücklauf der Formularaktion", description: "Empfänger, erledigte, offene und erlassene Anfragen je Aktion.", countKey: "campaigns" },
  { key: "outstanding-forms", title: "Offene Formularanfragen", description: "Schüler, Empfänger, Fristen, Fortschritt und Erinnerungen für offene Anfragen.", countKey: "outstandingForms" },
  { key: "form-responses", title: "Auszug der Formularantworten", description: "Antworten je Frage mit Empfänger und Einreichung.", countKey: "formResponses" },
  { key: "form-uploads", title: "Verzeichnis der Formular-Uploads", description: "Antwortdateien mit Typ, Größe, Prüfsumme und Aufbewahrungsstatus.", countKey: "formUploads" },
  { key: "form-reminders", title: "Verlauf der Formularerinnerungen", description: "Alle Erinnerungsentwürfe zu Formularen mit Empfänger und Rundmail.", countKey: "formReminders" },
  { key: "form-retention", title: "Aufbewahrungsstatus der Formulare", description: "Manuelle, aufbewahrte, abgelaufene und gelöschte Antworten.", countKey: "formRetention" },
] as const;

const eventDefinitions = [
  { key: "event-roster", title: "Teilnehmerliste", description: "Gespeicherte Teilnehmerlisten mit Gruppe, Rückmeldung und Anwesenheit.", countKey: "roster" },
  { key: "event-rsvp", title: "Rückmeldung zum Termin", description: "Rückmeldung, Erfassungsdatum und erfassende Person je Teilnehmenden.", countKey: "rsvp" },
  { key: "event-attendance", title: "Anwesenheit bei Terminen", description: "Anwesend, abwesend, verspätet, entschuldigt oder nicht erfasst, ohne Begründungsfelder.", countKey: "attendance" },
  { key: "event-absences", title: "Abwesenheiten bei Terminen", description: "Abwesende und entschuldigte Teilnehmende zur Nachverfolgung.", countKey: "absences" },
  { key: "event-volunteers", title: "Helfereinsätze", description: "Helferaufgaben, bestätigte Helfer, Plätze und Kontaktdaten.", countKey: "volunteers" },
  { key: "event-trip-roster", title: "Teilnehmerliste für Fahrten", description: "Schüler, Klassenstufen, Gruppen, Rückmeldungen und verliehene Gegenstände je Termin.", countKey: "tripRoster" },
  { key: "event-equipment", title: "Packliste des Termins", description: "Benötigte und gepackte Mengen mit Inventarnummern.", countKey: "equipment" },
] as const;

export default async function ReportsPage() {
  const db = getDb();
  const [program, user] = await Promise.all([getProgram(db), requireUser()]);
  if (!hasPermission(user, "VIEW_REPORTS")) redirect("/today?error=Report%20access%20is%20not%20available%20for%20this%20account.");
  const canExport = hasPermission(user, "EXPORT_DATA");
  const canViewFinancials = hasPermission(user, "VIEW_FINANCIALS");
  const canViewCommunications = hasPermission(user, "VIEW_COMMUNICATIONS");
  const canViewLibrary = hasPermission(user, "VIEW_LIBRARY");
  const canViewForms = hasPermission(user, "VIEW_FORMS");
  const canViewEvents = hasPermission(user, "VIEW_EVENTS");
  const [reports, balances, transactions, batches, history, outcomes, contacts, catalog, loans, overdueLoans, components, performances, resources, formCampaigns, outstandingForms, formResponses, formUploads, formReminders, formRetention, eventRosterRows, eventRsvpRows, eventAttendanceRows, eventAbsenceRows, eventVolunteerRows, eventTripRows, eventEquipmentRows] = await Promise.all([
    allStageTwoReports(db, program.id),
    canViewFinancials ? studentBalances(db, program.id) : Promise.resolve([]),
    canViewFinancials ? financialTransactions(db, program.id) : Promise.resolve([]),
    canViewFinancials ? assessmentBatches(db, program.id) : Promise.resolve([]),
    canViewCommunications ? announcementHistory(db, program.id) : Promise.resolve([]),
    canViewCommunications ? deliveryOutcomes(db, program.id) : Promise.resolve([]),
    canViewCommunications ? contactReadiness(db, program.id) : Promise.resolve([]),
    canViewLibrary ? libraryCatalog(db, program.id) : Promise.resolve([]),
    canViewLibrary ? libraryLoans(db, program.id) : Promise.resolve([]),
    canViewLibrary ? overdueLibraryLoans(db, program.id) : Promise.resolve([]),
    canViewLibrary ? libraryComponentIssues(db, program.id) : Promise.resolve([]),
    canViewLibrary ? libraryPerformanceHistory(db, program.id) : Promise.resolve([]),
    canViewLibrary ? libraryResourcePresence(db, program.id) : Promise.resolve([]),
    canViewForms ? formCampaignCompletion(db, program.id) : Promise.resolve([]),
    canViewForms ? outstandingFormRequests(db, program.id) : Promise.resolve([]),
    canViewForms ? formResponseExtract(db, program.id) : Promise.resolve([]),
    canViewForms ? formUploadRegister(db, program.id) : Promise.resolve([]),
    canViewForms ? formReminderHistory(db, program.id) : Promise.resolve([]),
    canViewForms ? formRetentionStatus(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventRoster(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventRsvpReport(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventAttendanceReport(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventAbsenceReport(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventVolunteerReport(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventTripRoster(db, program.id) : Promise.resolve([]),
    canViewEvents ? eventEquipmentReport(db, program.id) : Promise.resolve([]),
  ]);
  const value = reports.value[0];
  const financialReports = { balances, transactions, batches };
  const communicationReports = { history, outcomes, contacts };
  const libraryReports = { catalog, loans, overdueLoans, components, performances, resources };
  const formReports = { campaigns: formCampaigns, outstandingForms, formResponses, formUploads, formReminders, formRetention };
  const eventReports = { roster: eventRosterRows, rsvp: eventRsvpRows, attendance: eventAttendanceRows, absences: eventAbsenceRows, volunteers: eventVolunteerRows, tripRoster: eventTripRows, equipment: eventEquipmentRows };
  return <main className="content"><PageHeader eyebrow="Berichte" title="Berichte" description="Aktuelle Übersichten mit CSV-Export." icon={FileBarChart} actions={<PrintButton />} /><section className="report-summary"><div><span>Gesamtwert des Inventars</span><strong>{formatMoney(value.totalFleetValue)}</strong></div><div><span>Wert der verliehenen Gegenstände</span><strong>{formatMoney(value.assignedOutValue)}</strong></div><div><span>Inventareinträge</span><strong>{value.assetCount}</strong></div></section><div className="report-catalog">{definitions.map((definition) => <article className="report-item" key={definition.key}><div className="report-file-icon"><FileBarChart size={20} /></div><div><h2>{definition.title}</h2><p>{definition.description}</p><span>{reports[definition.countKey].length} rows currently</span></div>{canExport ? <a className="button secondary" href={`/api/export/${definition.key}`}><Download size={16} />CSV</a> : <span className="muted-copy">Nur ansehen</span>}</article>)}</div>{canViewFinancials ? <><div className="section-heading top-gap"><div><h2>Finanzberichte</h2><p>Buchungen der Schülerkonten</p></div></div><div className="report-catalog">{financialDefinitions.map((definition) => <article className="report-item" key={definition.key}><div className="report-file-icon"><FileBarChart size={20} /></div><div><h2>{definition.title}</h2><p>{definition.description}</p><span>{financialReports[definition.countKey].length} rows currently</span></div>{canExport ? <a className="button secondary" href={`/api/export/${definition.key}`}><Download size={16} />CSV</a> : <span className="muted-copy">Nur ansehen</span>}</article>)}</div></> : null}{canViewCommunications ? <><div className="section-heading top-gap"><div><h2>Kommunikationsberichte</h2><p>Empfänger, Versand und Erreichbarkeit</p></div></div><div className="report-catalog">{communicationDefinitions.map((definition) => <article className="report-item" key={definition.key}><div className="report-file-icon"><FileBarChart size={20} /></div><div><h2>{definition.title}</h2><p>{definition.description}</p><span>{communicationReports[definition.countKey].length} rows currently</span></div>{canExport ? <a className="button secondary" href={`/api/export/${definition.key}`}><Download size={16} />CSV</a> : <span className="muted-copy">Nur ansehen</span>}</article>)}</div></> : null}{canViewLibrary ? <><div className="section-heading top-gap"><div><h2>Berichte zur Notenbibliothek</h2><p>Katalog, Ausleihen, Teile, Aufführungen und Ressourcen</p></div></div><div className="report-catalog">{libraryDefinitions.map((definition) => <article className="report-item" key={definition.key}><div className="report-file-icon"><FileBarChart size={20} /></div><div><h2>{definition.title}</h2><p>{definition.description}</p><span>{libraryReports[definition.countKey].length} rows currently</span></div>{canExport ? <a className="button secondary" href={`/api/export/${definition.key}`}><Download size={16} />CSV</a> : <span className="muted-copy">Nur ansehen</span>}</article>)}</div></> : null}{canViewForms ? <><div className="section-heading top-gap"><div><h2>Formularberichte</h2><p>Erledigung, Antworten, Uploads, Erinnerungen und Aufbewahrung</p></div></div><div className="report-catalog">{formDefinitions.map((definition) => <article className="report-item" key={definition.key}><div className="report-file-icon"><FileBarChart size={20} /></div><div><h2>{definition.title}</h2><p>{definition.description}</p><span>{formReports[definition.countKey].length} rows currently</span></div>{canExport ? <a className="button secondary" href={`/api/export/${definition.key}`}><Download size={16} />CSV</a> : <span className="muted-copy">Nur ansehen</span>}</article>)}</div></> : null}{canViewEvents ? <><div className="section-heading top-gap"><div><h2>Terminberichte</h2><p>Teilnehmer, Rückmeldungen, Anwesenheit, Fahrten, Ausrüstung und Helfer</p></div></div><div className="report-catalog">{eventDefinitions.map((definition) => <article className="report-item" key={definition.key}><div className="report-file-icon"><FileBarChart size={20} /></div><div><h2>{definition.title}</h2><p>{definition.description}</p><span>{eventReports[definition.countKey].length} rows currently</span></div>{canExport ? <a className="button secondary" href={`/api/export/${definition.key}`}><Download size={16} />CSV</a> : <span className="muted-copy">Nur ansehen</span>}</article>)}</div></> : null}{canExport ? <p className="privacy-copy report-warning">Exporte enthalten lesbare Daten. Nur an sicheren Orten speichern.</p> : null}</main>;
}
