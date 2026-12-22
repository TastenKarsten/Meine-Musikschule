"use server";
// Musikschule: Server-Aktionen für eingebundene Kalender.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, checked, optional, run, text } from "@/musikschule/form-helpers";
import { deleteCalendarSource, loadCalendarEvents, saveCalendarSource } from "@/musikschule/kalender-service";

const PATH = "/unterricht?bereich=kalender";

async function programId() {
  return (await getProgram(getDb())).id;
}

export async function saveCalendarSourceAction(formData: FormData) {
  const id = text(formData, "id") || undefined;
  let problem = "";
  await run(PATH, "", async () => {
    const db = getDb();
    const program = await programId();
    await saveCalendarSource(db, program, {
      kind: text(formData, "kind"), name: text(formData, "name"), username: optional(formData, "username"), secret: optional(formData, "secret"),
      calendarNames: optional(formData, "calendarNames"), icsUrl: optional(formData, "icsUrl"), active: formData.has("activePresent") ? checked(formData, "active") : undefined,
    }, await actor("MANAGE_SETTINGS"), id);
    // Gleich einmal abrufen, damit Fehler (z. B. falsches Passwort) sofort sichtbar werden.
    const now = new Date();
    const result = await loadCalendarEvents(db, program, now, new Date(now.getTime() + 7 * 86_400_000), { force: true });
    problem = result.problems.map((entry) => `${entry.name}: ${entry.message}`).join(" ");
  }, () => problem ? `Gespeichert, aber: ${problem}` : "Kalender verbunden.");
}

export async function deleteCalendarSourceAction(formData: FormData) {
  await run(PATH, "Kalender entfernt.", async () => deleteCalendarSource(getDb(), await programId(), text(formData, "id"), await actor("MANAGE_SETTINGS")));
}

export async function refreshCalendarsAction(formData: FormData) {
  const back = text(formData, "returnTo");
  const path = back.startsWith("/unterricht") ? back : PATH;
  let problem = "";
  await run(path, "", async () => {
    await actor("VIEW_PEOPLE");
    const now = new Date();
    const result = await loadCalendarEvents(getDb(), await programId(), now, new Date(now.getTime() + 7 * 86_400_000), { force: true });
    problem = result.problems.map((entry) => `${entry.name}: ${entry.message}`).join(" ");
  }, () => problem ? `Nicht alle Kalender geladen. ${problem}` : "Kalender aktualisiert.");
}
