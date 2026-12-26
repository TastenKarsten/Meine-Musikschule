// Musikschule: Verbindung zur Kalender-App von macOS über das Hilfsprogramm in scripts/mac-kalender.
// Kein Passwort nötig: macOS fragt einmal, ob „Musikschule Kalender“ auf die Kalender zugreifen darf.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { checkChange, type CalendarEvent, type EventChange } from "@/musikschule/kalender";
import { berlinDateTime } from "@/musikschule/unterricht";

/** Ein Termin (bei Serien ein Vorkommen), wie ihn das Hilfsprogramm liefert. */
export type MacEvent = {
  id: string; uid: string; title: string; start: string; end: string; allDay: boolean; startDay?: string; endDay?: string;
  location?: string; calendar: string; recurring: boolean; occurrence?: string; modified?: string; editable: boolean;
};

export type MacAnswer = { ok: boolean; error?: string; events?: MacEvent[] };
/** Führt eine Anfrage im Hilfsprogramm aus. In Tests durch eine Nachbildung ersetzt. */
export type MacBridge = (request: Record<string, unknown>) => Promise<MacAnswer>;

const HELPER = "Musikschule Kalender.app";
const TIMEOUT_MS = 20_000;
/** Mit Rückfrage des Macs: Zeit, um auf „Erlauben“ zu klicken. */
const TIMEOUT_ASK_MS = 120_000;

function helperPath() {
  return path.join(process.env.MUSIKSCHULE_KALENDER_ORDNER ?? path.join(homedir(), "Library", "Application Support", "MobileMusikschule"), HELPER);
}

export const macBridge: MacBridge = async (request) => {
  if (process.platform !== "darwin") throw new Error("Die Kalender-App lässt sich nur auf einem Mac verbinden.");
  const helper = helperPath();
  if (!existsSync(helper)) throw new Error("Das Kalender-Hilfsprogramm fehlt. Bitte die Musikschule einmal über das Startsymbol neu starten.");
  const folder = await mkdtemp(path.join(tmpdir(), "musikschule-kalender-"));
  try {
    const question = path.join(folder, "anfrage.json");
    const answer = path.join(folder, "antwort.json");
    await writeFile(question, JSON.stringify(request), { mode: 0o600 });
    // Über „open“ gestartet, gehört die Kalender-Erlaubnis dem Hilfsprogramm und nicht dem Terminal.
    await new Promise<void>((resolve, reject) => {
      execFile("/usr/bin/open", ["-W", "-n", "-g", helper, "--args", question, answer], { timeout: request.ask ? TIMEOUT_ASK_MS : TIMEOUT_MS }, (error) => error ? reject(error) : resolve());
    }).catch(() => { throw new Error(request.ask ? "Der Mac wartet noch auf deine Erlaubnis für den Kalender. Bitte „Erlauben“ anklicken und dann aktualisieren." : "Die Kalender-App antwortet nicht. Bitte noch einmal versuchen."); });
    return JSON.parse(await readFile(answer, "utf8").catch(() => { throw new Error("Die Kalender-App hat nicht geantwortet. Bitte noch einmal versuchen."); })) as MacAnswer;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

export async function askMac(bridge: MacBridge, request: Record<string, unknown>) {
  const answer = await bridge(request);
  if (!answer.ok) throw new Error(answer.error ?? "Die Kalender-App konnte die Anfrage nicht ausführen.");
  return answer;
}

export async function fetchMacEvents(bridge: MacBridge, calendars: string[], from: Date, to: Date, ask = false) {
  return (await askMac(bridge, { action: "events", calendars, from: from.toISOString(), to: to.toISOString(), ask })).events ?? [];
}

function nextDayUtc(day: string) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000);
}

/** Bringt Termine des Macs in die Form des Wochenplans. Ganztägige Termine als Kalendertage in UTC, Ende exklusiv. */
export function macCalendarEvents(events: MacEvent[], from: Date, to: Date, source: string, sourceId: string): CalendarEvent[] {
  return events.map((event) => {
    const days = event.allDay && event.startDay && event.endDay;
    return {
      uid: event.uid, title: event.title || "(ohne Titel)", allDay: event.allDay, location: event.location ?? null, source, calendar: event.calendar,
      start: days ? new Date(`${event.startDay}T00:00:00Z`) : new Date(event.start), end: days ? nextDayUtc(event.endDay!) : new Date(event.end),
      sourceId: event.editable ? sourceId : null, href: event.editable ? event.id : null, recurring: event.recurring, occurrence: event.occurrence ?? null,
    };
  }).filter((event) => event.end > from && event.start < to).sort((a, b) => a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title));
}

/** Angaben aus dem Formular für das Hilfsprogramm, geprüft und in feste Zeitpunkte umgerechnet. */
export function macChange(change: EventChange): Record<string, unknown> {
  const title = checkChange(change);
  const base = { title, location: change.location?.trim() ?? "", allDay: change.allDay };
  if (change.allDay) return { ...base, startDay: change.date, endDay: change.endDate || change.date };
  return {
    ...base, startTime: change.startTime, endTime: change.endTime,
    newStart: berlinDateTime(`${change.date}T${change.startTime}`).toISOString(), newEnd: berlinDateTime(`${change.date}T${change.endTime}`).toISOString(),
  };
}
