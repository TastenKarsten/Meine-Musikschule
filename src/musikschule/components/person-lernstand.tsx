// Musikschule: kurzer Lernstand in der Personenakte mit Verweis auf die Bewertung.
import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { getDb } from "@/lib/db";
import { CRITERIA, LEVELS, parseRatings, type Criterion } from "@/musikschule/bewertung";
import { germanDate } from "@/musikschule/abrechnung-anzeige";
import { RatingDots } from "@/musikschule/components/rating-dots";

export async function PersonLernstand({ personId }: { personId: string }) {
  const latest = await getDb().msAssessment.findFirst({ where: { studentPersonId: personId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  const ratings = latest ? parseRatings(latest.ratingsJson) : {};
  return <>
    <div className="section-heading top-gap"><div><h2>Lernstand</h2><p>{latest ? `Zuletzt erfasst am ${germanDate(latest.date)}` : "Noch nicht erfasst"}</p></div>
      <Link className="button secondary" href={`/bewertung/${personId}`}><NotebookPen size={16} />Bewertung und Zeugnisse</Link></div>
    {latest ? <ul className="ms-criteria">{(Object.keys(CRITERIA) as Criterion[]).filter((key) => ratings[key]).map((key) => <li key={key}>
      <span className="ms-criterion-label">{CRITERIA[key]}</span><RatingDots value={ratings[key]} /><span className="ms-criterion-level">{LEVELS[ratings[key]!]}</span><span />
    </li>)}</ul> : null}
  </>;
}
