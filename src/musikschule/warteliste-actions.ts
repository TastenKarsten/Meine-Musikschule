"use server";
// Musikschule: Server-Aktionen für die Warteliste.
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { actor, optional, run, text } from "@/musikschule/form-helpers";
import { berlinDateTime } from "@/musikschule/unterricht";
import { addWaitlistNote, createWaitlistEntry, deleteWaitlistEntry, updateWaitlistEntry, type WaitlistInput } from "@/musikschule/warteliste-service";

/** datetime-local liefert Ortszeit ohne Zone; sie wird ausdrücklich als Berliner Zeit gelesen. */
function callback(formData: FormData) {
  const value = text(formData, "callbackAt");
  return value ? berlinDateTime(value) : null;
}

function input(formData: FormData): WaitlistInput {
  return {
    name: text(formData, "name"), contactName: optional(formData, "contactName"), phone: optional(formData, "phone"), email: optional(formData, "email"),
    subjectId: optional(formData, "subjectId"), preferredTimes: optional(formData, "preferredTimes"), callbackAt: callback(formData),
    status: text(formData, "status") || "WAITING", notes: optional(formData, "notes"),
  };
}

export async function createWaitlistEntryAction(formData: FormData) {
  await run("/warteliste", "Auf die Warteliste gesetzt.", async () => {
    const username = await actor("MANAGE_PEOPLE");
    return createWaitlistEntry(getDb(), (await getProgram(getDb())).id, input(formData), username);
  });
}

export async function updateWaitlistEntryAction(formData: FormData) {
  await run("/warteliste", "Eintrag gespeichert.", async () => updateWaitlistEntry(getDb(), text(formData, "id"), input(formData), await actor("MANAGE_PEOPLE")));
}

export async function addWaitlistNoteAction(formData: FormData) {
  const hasCallback = formData.has("callbackAt");
  await run("/warteliste", "Notiz gespeichert.", async () => addWaitlistNote(getDb(), text(formData, "id"), text(formData, "note"), hasCallback ? callback(formData) : undefined, await actor("MANAGE_PEOPLE")));
}

export async function deleteWaitlistEntryAction(formData: FormData) {
  await run("/warteliste", "Eintrag gelöscht.", async () => deleteWaitlistEntry(getDb(), text(formData, "id"), await actor("MANAGE_PEOPLE")));
}
