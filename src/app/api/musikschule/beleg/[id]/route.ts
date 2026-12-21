// Musikschule Phase 5: Beleg einer Ausgabe anzeigen oder herunterladen.
import { getDb } from "@/lib/db";
import { hasPermission, requireApiUser } from "@/lib/auth";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (!user) return new Response("Anmeldung erforderlich", { status: 401 });
  if (!hasPermission(user, "VIEW_FINANCIALS")) return new Response("Keine Berechtigung", { status: 403 });
  const { id } = await params;
  const receipt = await getDb().msReceipt.findUnique({ where: { expenseId: id } });
  if (!receipt) return new Response("Nicht gefunden", { status: 404 });
  return new Response(Buffer.from(receipt.data), { headers: { "Content-Type": receipt.mimeType, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(receipt.fileName)}`, "Cache-Control": "private, no-store" } });
}
