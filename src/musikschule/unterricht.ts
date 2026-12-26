// Musikschule Phase 3: Unterricht. Reine Hilfsfunktionen ohne Datenbank (Kalendertage, Wochenplan).
// Kalendertage werden als "YYYY-MM-DD" in Europe/Berlin behandelt.

export const TARIFF_KINDS = {
  SINGLE: "Einzelunterricht",
  GROUP: "Gruppenunterricht",
  TRIAL: "Probestunde",
} as const;

export const BILLING_MODES = {
  MONTHLY: "Monatlich",
  PER_LESSON: "Pro Unterrichtsstunde",
  ONCE: "Einmalig",
} as const;

export const TAX_RULES = {
  EXEMPT_4_21: "Steuerfrei nach § 4 Nr. 21 UStG",
  SMALL_BUSINESS_19: "Kleinunternehmer nach § 19 UStG",
} as const;

export const EXCEPTION_KINDS = {
  CANCELLED_TEACHER: "Ausfall durch Lehrkraft",
  CANCELLED_STUDENT: "Abgesagt durch Schüler",
  MOVED: "Verlegt",
} as const;

export const HOLIDAY_KINDS = {
  SCHOOL_HOLIDAY: "Schulferien",
  PUBLIC_HOLIDAY: "Feiertag",
  CLOSURE: "Unterrichtsfrei",
} as const;

export const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"] as const;

export type TariffKind = keyof typeof TARIFF_KINDS;
export type BillingMode = keyof typeof BILLING_MODES;
export type TaxRule = keyof typeof TAX_RULES;
export type ExceptionKind = keyof typeof EXCEPTION_KINDS;
export type HolidayKind = keyof typeof HOLIDAY_KINDS;

export function isKey<T extends object>(map: T, value: string): value is Extract<keyof T, string> {
  return Object.prototype.hasOwnProperty.call(map, value);
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Kalendertag eines Zeitpunkts in Europe/Berlin als "YYYY-MM-DD". */
export function dayKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function isDayKey(value: string): boolean {
  const match = DAY_KEY.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** Datumswert für die Datenbank: der Kalendertag um 12:00 Ortszeit, wie bei den übrigen Datumsfeldern. */
export function dateFromKey(key: string): Date {
  if (!isDayKey(key)) throw new Error("Ungültiges Datum.");
  return new Date(`${key}T12:00:00`);
}

export function addDays(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Wochentag 1 = Montag … 7 = Sonntag. */
export function weekdayOf(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  const sunday0 = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return sunday0 === 0 ? 7 : sunday0;
}

export function mondayOf(key: string): string {
  return addDays(key, 1 - weekdayOf(key));
}

export function isTime(value: string): boolean {
  return TIME.test(value);
}

export function minutesOf(time: string): number {
  const match = TIME.exec(time);
  if (!match) throw new Error("Uhrzeit im Format HH:MM angeben.");
  return Number(match[1]) * 60 + Number(match[2]);
}

export function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Wandelt "45", "45,50" oder "45.5" in Cent. Leere Eingabe ergibt null. */
export function parseEuroToCents(value: string): number | null {
  const trimmed = value.trim().replace(/\s|€/g, "");
  if (!trimmed) return null;
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new Error("Betrag als Zahl angeben, z. B. 85 oder 85,50.");
  return Math.round(Number(normalized) * 100);
}

export function formatCents(cents: number): string {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
}

// ---------------------------------------------------------------- Wochenplan

export type ScheduleSlot = { id: string; weekday: number; startTime: string; durationMinutes: number; locationName: string | null; validFrom: string; validUntil: string | null };
export type ScheduleException = { date: string; kind: string; makeUpRequired: boolean; newDate: string | null; newStartTime: string | null; note: string | null };
export type ScheduleContract = {
  id: string;
  studentName: string;
  studentPersonId: string;
  subjectName: string | null;
  locationName: string | null;
  status: string;
  startDate: string;
  endDate: string | null;
  slots: ScheduleSlot[];
  exceptions: ScheduleException[];
};
export type ScheduleHoliday = { name: string; startDate: string; endDate: string };

export type LessonStatus = "PLANNED" | "HOLIDAY" | "CANCELLED_TEACHER" | "CANCELLED_STUDENT" | "MOVED_AWAY" | "MOVED_HERE";

export type Lesson = {
  date: string;
  originalDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  contractId: string;
  /** Fester Wochentermin, aus dem die Stunde entsteht. */
  slotId: string;
  studentPersonId: string;
  studentName: string;
  subjectName: string | null;
  locationName: string | null;
  status: LessonStatus;
  holidayName?: string;
  makeUpRequired?: boolean;
  note?: string | null;
};

function holidayOn(holidays: ScheduleHoliday[], date: string) {
  return holidays.find((holiday) => holiday.startDate <= date && date <= holiday.endDate);
}

function contractRuns(contract: ScheduleContract, date: string) {
  return contract.status !== "PAUSED" && contract.startDate <= date && (!contract.endDate || date <= contract.endDate);
}

function slotRuns(slot: ScheduleSlot, date: string) {
  return slot.validFrom <= date && (!slot.validUntil || date <= slot.validUntil);
}

/**
 * Alle Unterrichtstermine von `from` bis `to` (jeweils einschließlich), sortiert nach Tag und Uhrzeit.
 * Ferien und Feiertage, Ausfälle und Verlegungen werden berücksichtigt.
 */
export function buildSchedule(from: string, to: string, contracts: ScheduleContract[], holidays: ScheduleHoliday[]): Lesson[] {
  const lessons: Lesson[] = [];
  for (const contract of contracts) {
    const exceptions = new Map(contract.exceptions.map((exception) => [exception.date, exception]));
    for (let date = from; date <= to; date = addDays(date, 1)) {
      if (!contractRuns(contract, date)) continue;
      const weekday = weekdayOf(date);
      for (const slot of contract.slots) {
        if (slot.weekday !== weekday || !slotRuns(slot, date)) continue;
        const base: Lesson = {
          date,
          originalDate: date,
          startTime: slot.startTime,
          endTime: timeOf(minutesOf(slot.startTime) + slot.durationMinutes),
          durationMinutes: slot.durationMinutes,
          contractId: contract.id,
          slotId: slot.id,
          studentPersonId: contract.studentPersonId,
          studentName: contract.studentName,
          subjectName: contract.subjectName,
          locationName: slot.locationName ?? contract.locationName,
          status: "PLANNED",
        };
        const holiday = holidayOn(holidays, date);
        const exception = exceptions.get(date);
        if (exception) {
          const status: LessonStatus = exception.kind === "MOVED" ? "MOVED_AWAY" : exception.kind === "CANCELLED_TEACHER" ? "CANCELLED_TEACHER" : "CANCELLED_STUDENT";
          lessons.push({ ...base, status, makeUpRequired: exception.makeUpRequired, note: exception.note });
        } else if (holiday) {
          lessons.push({ ...base, status: "HOLIDAY", holidayName: holiday.name });
        } else {
          lessons.push(base);
        }
      }
    }
    // Verlegte Stunden erscheinen am neuen Tag, auch wenn der ursprüngliche Tag außerhalb des Zeitraums liegt.
    for (const exception of contract.exceptions) {
      if (exception.kind !== "MOVED" || !exception.newDate || exception.newDate < from || exception.newDate > to) continue;
      const slot = contract.slots.find((candidate) => candidate.weekday === weekdayOf(exception.date) && slotRuns(candidate, exception.date)) ?? contract.slots[0];
      if (!slot) continue;
      const startTime = exception.newStartTime ?? slot.startTime;
      lessons.push({
        date: exception.newDate,
        originalDate: exception.date,
        startTime,
        endTime: timeOf(minutesOf(startTime) + slot.durationMinutes),
        durationMinutes: slot.durationMinutes,
        contractId: contract.id,
        slotId: slot.id,
        studentPersonId: contract.studentPersonId,
        studentName: contract.studentName,
        subjectName: contract.subjectName,
        locationName: slot.locationName ?? contract.locationName,
        status: "MOVED_HERE",
        note: exception.note,
      });
    }
  }
  return lessons.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.studentName.localeCompare(b.studentName, "de"));
}

/** Gehaltene (geplante oder nachgeholte) Stunden je Vertrag im Zeitraum, Grundlage für die spätere Abrechnung. */
export function countHeldLessons(lessons: Lesson[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const lesson of lessons) {
    if (lesson.status === "PLANNED" || lesson.status === "MOVED_HERE") counts.set(lesson.contractId, (counts.get(lesson.contractId) ?? 0) + 1);
  }
  return counts;
}

/** Frühestes Vertragsende bei Kündigung heute: Kündigungsfrist in Wochen, zum Monatsende. */
export function earliestEndDate(today: string, noticeWeeks: number): string {
  const after = addDays(today, noticeWeeks * 7);
  const [year, month] = after.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** Versatz von Europe/Berlin gegenüber UTC in Minuten zum angegebenen Zeitpunkt (60 im Winter, 120 im Sommer). */
function berlinOffsetMinutes(at: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/** Liest „JJJJ-MM-TTTHH:MM“ (Feld datetime-local) als Berliner Ortszeit, unabhängig von der Zeitzone des Servers. */
export function berlinDateTime(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) throw new Error("Datum und Uhrzeit angeben.");
  const guess = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  let result = new Date(guess - berlinOffsetMinutes(new Date(guess)) * 60000);
  result = new Date(guess - berlinOffsetMinutes(result) * 60000);
  return result;
}
