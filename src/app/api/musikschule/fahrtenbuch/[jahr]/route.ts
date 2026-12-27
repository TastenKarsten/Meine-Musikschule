// Musikschule: Fahrtenbuch eines Jahres als CSV, als Nachweis und zum Abgleich mit WISO Steuer.
import { getDb } from "@/lib/db";
import { hasPermission, requireApiUser } from "@/lib/auth";
import { getProgram } from "@/lib/program-context";
import { tripsCsv, yearReport } from "@/musikschule/steuer-service";

export async function GET(_request: Request, { params }: { params: Promise<{ jahr: string }> }) {
  const user = await requireApiUser();
  if (!user) return new Response("Anmeldung erforderlich", { status: 401 });
  if (!hasPermission(user, "VIEW_FINANCIALS")) return new Response("Keine Berechtigung", { status: 403 });
  const year = Number((await params).jahr);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return new Response("Ungültiges Jahr", { status: 400 });
  const db = getDb();
  const report = await yearReport(db, (await getProgram(db)).id, year);
  return new Response(tripsCsv(report.trips), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="Fahrtenbuch-${year}.csv"`, "Cache-Control": "no-store" } });
}
