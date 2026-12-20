// Musikschule Phase 4: Download einer Sammellastschrift als SEPA-XML für StarMoney.
import { getDb } from "@/lib/db";
import { hasPermission, requireApiUser } from "@/lib/auth";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (!user) return new Response("Anmeldung erforderlich", { status: 401 });
  if (!hasPermission(user, "VIEW_FINANCIALS")) return new Response("Keine Berechtigung", { status: 403 });
  const { id } = await params;
  const batch = await getDb().msDirectDebitBatch.findUnique({ where: { id } });
  if (!batch) return new Response("Nicht gefunden", { status: 404 });
  const name = `Sammellastschrift-${batch.collectionDate.toISOString().slice(0, 10)}-${batch.messageId}.xml`;
  return new Response(batch.xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
