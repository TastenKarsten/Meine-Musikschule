// Musikschule: deutsches Zahlen- und Datumsformat, Währung Euro.
const LOCALE = "de-DE";
const TIME_ZONE = "Europe/Berlin";

export function formatMoney(value: number | string | { toString(): string } | null | undefined) {
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value ?? 0));
}

export function formatFinancialAmount(value: number | string | { toString(): string } | null | undefined) {
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value ?? 0));
}

export function formatDate(value: Date | string | null | undefined) {
  if (!value) return "Nicht gesetzt";
  return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: TIME_ZONE }).format(new Date(value));
}

export function formatDateTime(value: Date | string | null | undefined) {
  if (!value) return "Nicht gesetzt";
  return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE }).format(new Date(value));
}

export function formatShortDate(value: Date | string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", timeZone: TIME_ZONE }).format(new Date(value));
}

// Musikschule: deutsche Bezeichnungen für Status- und Typwerte der Datenbank.
const GERMAN_LABELS: Record<string, string> = {
  ACTIVE: "Aktiv", INACTIVE: "Inaktiv", GRADUATED: "Abgegangen", ARCHIVED: "Archiviert",
  STUDENT: "Schüler", GUARDIAN: "Erziehungsberechtigt", STAFF: "Personal", BOOSTER: "Förderer", EXTERNAL: "Extern",
  ENSEMBLE: "Ensemble", SECTION: "Stimmgruppe", CLASS: "Kurs", ADMINISTRATIVE: "Verwaltung", CUSTOM: "Eigene Gruppe",
  DIRECTOR: "Leitung", ASSISTANT_DIRECTOR: "Assistenz", INVENTORY_HELPER: "Inventarhilfe", READ_ONLY: "Nur lesen",
  PENDING: "Ausstehend", DISABLED: "Deaktiviert",
  INSTRUMENT: "Instrument", UNIFORM: "Kleidung", EQUIPMENT: "Zubehör",
  EXCELLENT: "Sehr gut", GOOD: "Gut", FAIR: "Gebraucht", POOR: "Schlecht", UNUSABLE: "Unbrauchbar",
  AVAILABLE: "Verfügbar", ASSIGNED: "Verliehen", IN_REPAIR: "In Reparatur", RETIRED: "Ausgemustert", MISSING: "Fehlt",
  PRESENT: "Anwesend", DAMAGED: "Beschädigt", REPLACED: "Ersetzt",
  RETURNED: "Zurückgegeben", WRITTEN_OFF: "Abgeschrieben", TRANSFERRED: "Übertragen",
  OPEN: "Offen", AT_VENDOR: "Beim Händler", CLOSED: "Abgeschlossen",
  CHARGE: "Forderung", PAYMENT: "Zahlung", CREDIT: "Gutschrift", REVERSAL: "Storno",
  SMTP: "SMTP", GOOGLE: "Google", MICROSOFT: "Microsoft",
  DISCONNECTED: "Nicht verbunden", CONFIGURED: "Eingerichtet", VERIFIED: "Geprüft", ERROR: "Fehler",
  ENABLED: "Aktiv", INVALID: "Ungültig", SUPPRESSED: "Gesperrt",
  DRAFT: "Entwurf", READY: "Bereit", SCHEDULED: "Geplant", SENDING: "Wird gesendet", SENT: "Gesendet", PARTIAL: "Teilweise", FAILED: "Fehlgeschlagen", CANCELED: "Abgesagt",
  CLASSIFICATION: "Personengruppe", GROUP: "Gruppe", GRADE: "Klassenstufe", PERSON: "Person",
  SELF: "Selbst", GUARDIANS: "Erziehungsberechtigte", ELIGIBLE: "Empfangsbereit", MISSING_EMAIL: "E-Mail fehlt",
  LEASED: "In Arbeit", COMPLETED: "Erledigt", OVERDUE: "Überfällig",
  ON_LOAN: "Verliehen", INCOMPLETE: "Unvollständig", CHECKED_OUT: "Ausgeliehen", LOST: "Verloren",
  LOCAL_FILE: "Lokale Datei", EXTERNAL_LINK: "Externer Link", REMOVED: "Entfernt",
  PUBLISHED: "Veröffentlicht", SHORT_TEXT: "Kurztext", LONG_TEXT: "Langtext", SINGLE_CHOICE: "Einfachauswahl", MULTIPLE_CHOICE: "Mehrfachauswahl", CHECKBOX: "Ankreuzfeld", ACKNOWLEDGMENT: "Bestätigung", FILE_UPLOAD: "Datei-Upload",
  ACTIVE_STUDENTS: "Aktive Schüler", STUDENTS: "Schüler", BOTH: "Beide",
  OUTSTANDING: "Ausstehend", IN_PROGRESS: "In Bearbeitung", COMPLETE: "Erledigt", WAIVED: "Erlassen", SUBMITTED: "Eingereicht", PURGED: "Gelöscht",
  PRIVATE: "Privat", PUBLIC: "Öffentlich",
  YES: "Ja", NO: "Nein", MAYBE: "Vielleicht",
  NOT_RECORDED: "Nicht erfasst", ABSENT: "Abwesend", LATE: "Verspätet", EXCUSED: "Entschuldigt",
  PARTICIPANTS: "Teilnehmende", VOLUNTEERS: "Helfer", CONFIRMED: "Bestätigt", WARNING: "Warnung",
};

export function titleCase(value: string) {
  const german = GERMAN_LABELS[value.toUpperCase()];
  if (german) return german;
  return value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function assetName(asset: { make: string | null; model: string | null; category?: string; schoolAssetTag?: string | null }) {
  return [asset.make, asset.model].filter(Boolean).join(" ") || titleCase(asset.category ?? "Asset");
}

export function daysSince(value: Date | string, from = new Date()) {
  return Math.max(0, Math.floor((from.getTime() - new Date(value).getTime()) / 86_400_000));
}
