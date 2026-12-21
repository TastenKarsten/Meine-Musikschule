// Musikschule Phase 5: Steuerunterlagen eines Jahres als ZIP (CSV-Dateien, Belege, Hinweise für WISO Steuer).
import { getDb } from "@/lib/db";
import { hasPermission, requireApiUser } from "@/lib/auth";
import { getProgram } from "@/lib/program-context";
import { buildTaxExport } from "@/musikschule/steuer-service";

export async function GET(_request: Request, { params }: { params: Promise<{ jahr: string }> }) {
  const user = await requireApiUser();
  if (!user) return new Response("Anmeldung erforderlich", { status: 401 });
  if (!hasPermission(user, "VIEW_FINANCIALS")) return new Response("Keine Berechtigung", { status: 403 });
  const year = Number((await params).jahr);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return new Response("Ungültiges Jahr", { status: 400 });
  const db = getDb();
  const zip = await buildTaxExport(db, (await getProgram(db)).id, year);
  return new Response(new Uint8Array(zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="Steuerunterlagen-${year}.zip"`, "Cache-Control": "no-store" } });
}
