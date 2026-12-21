// Musikschule: Stufe 1–5 als Punktreihe (rein darstellend).
import { LEVELS } from "@/musikschule/bewertung";

export function RatingDots({ value }: { value: number | undefined }) {
  return <span className="ms-dots" role="img" aria-label={value ? `Stufe ${value} von 5: ${LEVELS[value]}` : "nicht bewertet"}>
    {[1, 2, 3, 4, 5].map((step) => <span key={step} className={value && step <= value ? "on" : undefined} />)}
  </span>;
}
