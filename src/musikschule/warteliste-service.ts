// Musikschule: Warteliste für Interessenten. Jede Änderung wird protokolliert.
import { randomUUID } from "node:crypto";
import type { createPrismaClient } from "@/lib/db";
import { isValidEmail } from "@/musikschule/validierung";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

export const WAITLIST_STATUS = {
  WAITING: "Wartet",
  CONTACTED: "Kontaktiert",
  TRIAL: "Probestunde vereinbart",
  ENROLLED: "Aufgenommen",
  DECLINED: "Kein Interesse mehr",
} as const;
export type WaitlistStatus = keyof typeof WAITLIST_STATUS;

export function isWaitlistStatus(value: string): value is WaitlistStatus {
  return Object.prototype.hasOwnProperty.call(WAITLIST_STATUS, value);
}

export type WaitlistInput = {
  name: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  subjectId?: string | null;
  preferredTimes?: string | null;
  callbackAt?: Date | null;
  status?: string;
  notes?: string | null;
};

function clean(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function data(db: DatabaseClient, programId: string, input: WaitlistInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Namen angeben.");
  const email = clean(input.email);
  if (email && !isValidEmail(email)) throw new Error("Gültige E-Mail-Adresse eingeben.");
  const status = input.status ?? "WAITING";
  if (!isWaitlistStatus(status)) throw new Error("Gültigen Status wählen.");
  if (input.callbackAt && Number.isNaN(input.callbackAt.getTime())) throw new Error("Gültigen Rückruftermin angeben.");
  const subjectId = clean(input.subjectId);
  if (subjectId) {
    const subject = await db.msSubject.findUnique({ where: { id: subjectId } });
    if (!subject || subject.programId !== programId) throw new Error("Fach aus dieser Musikschule wählen.");
  }
  return { name, contactName: clean(input.contactName), phone: clean(input.phone), email, subjectId, preferredTimes: clean(input.preferredTimes), callbackAt: input.callbackAt ?? null, status, notes: clean(input.notes) };
}

export async function createWaitlistEntry(db: DatabaseClient, programId: string, input: WaitlistInput, actor: string) {
  const values = await data(db, programId, input);
  return db.$transaction(async (tx) => {
    const entry = await tx.msWaitlistEntry.create({ data: { id: randomUUID(), programId, createdBy: actor, ...values } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action: "CREATE", entityType: "MsWaitlistEntry", entityId: entry.id, changeSummary: "Eintrag auf der Warteliste angelegt" } });
    return entry;
  });
}

export async function updateWaitlistEntry(db: DatabaseClient, id: string, input: WaitlistInput, actor: string) {
  const existing = await db.msWaitlistEntry.findUniqueOrThrow({ where: { id } });
  const values = await data(db, existing.programId, input);
  return db.$transaction(async (tx) => {
    const entry = await tx.msWaitlistEntry.update({ where: { id }, data: values });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: existing.programId, actor, action: "UPDATE", entityType: "MsWaitlistEntry", entityId: id, changeSummary: existing.status !== values.status ? `Warteliste: Status „${WAITLIST_STATUS[values.status as WaitlistStatus]}“` : "Eintrag auf der Warteliste geändert" } });
    return entry;
  });
}

/** Hängt eine datierte Notiz an, z. B. nach einem Telefonat, und setzt optional den nächsten Rückruf. */
export async function addWaitlistNote(db: DatabaseClient, id: string, note: string, nextCallback: Date | null | undefined, actor: string) {
  const text = note.trim();
  if (!text && nextCallback === undefined) throw new Error("Notiz eingeben.");
  return db.$transaction(async (tx) => {
    const entry = await tx.msWaitlistEntry.findUniqueOrThrow({ where: { id } });
    const stamp = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date());
    const notes = text ? [`${stamp}: ${text}`, entry.notes].filter(Boolean).join("\n") : entry.notes;
    const updated = await tx.msWaitlistEntry.update({ where: { id }, data: { notes, ...(nextCallback !== undefined ? { callbackAt: nextCallback } : {}), ...(entry.status === "WAITING" && text ? { status: "CONTACTED" } : {}) } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: entry.programId, actor, action: "UPDATE", entityType: "MsWaitlistEntry", entityId: id, changeSummary: "Notiz zur Warteliste ergänzt" } });
    return updated;
  });
}

export async function deleteWaitlistEntry(db: DatabaseClient, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const entry = await tx.msWaitlistEntry.delete({ where: { id } });
    await tx.auditLog.create({ data: { id: randomUUID(), programId: entry.programId, actor, action: "DELETE", entityType: "MsWaitlistEntry", entityId: id, changeSummary: "Eintrag von der Warteliste gelöscht" } });
  });
}
