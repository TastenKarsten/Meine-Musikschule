// Musikschule: gemeinsame Helfer für Server-Aktionen (Formularwerte lesen, Rückmeldung per Weiterleitung).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, type Permission } from "@/lib/auth";

export async function actor(permission: Permission) {
  return (await requirePermission(permission)).username;
}

export function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function optional(formData: FormData, key: string) {
  return text(formData, key) || null;
}

export function checked(formData: FormData, key: string) {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

export function date(formData: FormData, key: string) {
  const value = text(formData, key);
  return value ? new Date(`${value}T12:00:00`) : null;
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "Der Vorgang konnte nicht abgeschlossen werden.";
}

export function withMessage(path: string, kind: "success" | "error", text: string) {
  return `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(text)}`;
}

export function safeReturn(formData: FormData, fallback: string) {
  const value = text(formData, "returnTo");
  return value.startsWith("/") && !value.startsWith("//") ? value : fallback;
}

/**
 * Führt `work` aus und leitet mit einer Meldung weiter. `successText` und `target` werden erst nach
 * erfolgreicher Arbeit ausgewertet, damit sie Ergebnisse (z. B. eine neue ID) verwenden können.
 */
export async function run(path: string, success: string, work: () => Promise<unknown>, successText?: () => string, target?: () => string) {
  try {
    await work();
  } catch (error) {
    redirect(withMessage(path, "error", message(error)));
  }
  const destination = target ? target() : path;
  revalidatePath(path.split("?")[0]);
  redirect(withMessage(destination, "success", successText ? successText() : success));
}
