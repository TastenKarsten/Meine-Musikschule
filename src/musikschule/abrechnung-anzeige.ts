// Musikschule Phase 4: Anzeigehilfen für Rechnungen (Datum, Status).
import { openAmount } from "@/musikschule/abrechnung-service";
import { dayKey } from "@/musikschule/unterricht";

export function germanDate(value: Date | string | null | undefined) {
  if (!value) return "–";
  const key = typeof value === "string" ? value : dayKey(value);
  return key.split("-").reverse().join(".");
}

export function invoiceState(invoice: { status: string; kind: string; totalCents: number; dueDate: Date | null; payments: Array<{ amountCents: number }>; reminders: Array<{ feeCents: number; level: number }> }, today: string) {
  if (invoice.status === "DRAFT") return { label: "Entwurf", tone: "pill" };
  if (invoice.status === "CANCELLED") return { label: "Storniert", tone: "pill pill-inactive" };
  if (invoice.kind === "CANCELLATION") return { label: "Storno", tone: "pill pill-inactive" };
  const open = openAmount(invoice);
  if (open <= 0) return { label: "Bezahlt", tone: "pill pill-active" };
  const level = invoice.reminders.length;
  if (invoice.dueDate && dayKey(invoice.dueDate) < today) return { label: level ? (level === 1 ? "Erinnert" : `${level - 1}. Mahnung`) : "Überfällig", tone: "pill pill-missing" };
  return { label: "Offen", tone: "pill pill-pending" };
}

