// Musikschule: Druckansicht eines Zeugnisses (A4). In Safari: Teilen → Drucken bzw. „Als PDF sichern“.
import { notFound, redirect } from "next/navigation";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { germanDate } from "@/musikschule/abrechnung-anzeige";
import { PrintButton } from "@/musikschule/components/print-button";

export const metadata = { title: "Zeugnis drucken" };

export default async function ZeugnisDruckPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  if (!hasPermission(user, "VIEW_NOTES")) redirect("/today");
  const db = getDb();
  const card = await db.msReportCard.findUnique({ where: { id }, include: { student: true } });
  if (!card) notFound();
  const settings = await db.msInvoiceSettings.findUnique({ where: { programId: card.programId } });
  const school = settings?.issuerName ?? "Mobile Musikschule";
  const place = settings?.city ?? "";
  const date = germanDate(card.finalizedAt ?? new Date());
  return <main className="ms-print">
    <div className="ms-print-toolbar"><PrintButton /></div>
    <article className="ms-sheet ms-certificate">
      {card.status === "DRAFT" ? <div className="ms-draft-mark">ENTWURF</div> : null}
      <header className="ms-cert-head">
        <div className="ms-cert-school">{school}</div>
        <div className="ms-cert-address">{[settings?.street, [settings?.postalCode, settings?.city].filter(Boolean).join(" "), settings?.phone, settings?.email].filter(Boolean).join(" · ")}</div>
      </header>
      <h1>{card.title}</h1>
      <p className="ms-cert-sub">{card.periodLabel}</p>
      <p className="ms-cert-name">{card.student.firstName} {card.student.lastName}</p>
      <div className="ms-cert-text">{card.text.split("\n\n").map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
      <footer className="ms-cert-sign">
        <div><span>{[place, date].filter(Boolean).join(", ")}</span><small>Ort, Datum</small></div>
        <div><span /><small>Unterschrift Lehrkraft</small></div>
      </footer>
    </article>
  </main>;
}
