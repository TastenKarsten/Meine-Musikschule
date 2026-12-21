// Musikschule: Schülerbewertung und Zeugnistexte. Reine Hilfsfunktionen ohne Datenbank.

export const CRITERIA = {
  TECHNIK: "Spieltechnik",
  RHYTHMUS: "Rhythmus und Timing",
  NOTEN: "Notenlesen",
  GEHOER: "Gehör und Musikalität",
  AUSDRUCK: "Ausdruck und Gestaltung",
  UEBEN: "Übeverhalten",
  MITARBEIT: "Mitarbeit und Konzentration",
} as const;
export type Criterion = keyof typeof CRITERIA;

export const LEVELS: Record<number, string> = {
  1: "Erste Schritte",
  2: "Grundlagen",
  3: "Sicher",
  4: "Fortgeschritten",
  5: "Sehr weit fortgeschritten",
};

export const SECTIONS = { INTRO: "Einleitung", ...CRITERIA, REPERTOIRE: "Repertoire", GOALS: "Ziele", CLOSING: "Schluss" } as const;
export type Section = keyof typeof SECTIONS;

export type Ratings = Partial<Record<Criterion, number>>;

export function parseRatings(json: string): Ratings {
  try {
    const value = JSON.parse(json) as Record<string, unknown>;
    const ratings: Ratings = {};
    for (const key of Object.keys(CRITERIA) as Criterion[]) {
      const rating = Number(value[key]);
      if (Number.isInteger(rating) && rating >= 1 && rating <= 5) ratings[key] = rating;
    }
    return ratings;
  } catch {
    return {};
  }
}

/** Veränderung je Kriterium zwischen zwei Bewertungen (positiv = Fortschritt). */
export function progress(previous: Ratings | null, current: Ratings) {
  const result: Partial<Record<Criterion, number>> = {};
  if (!previous) return result;
  for (const key of Object.keys(current) as Criterion[]) {
    if (previous[key] !== undefined && current[key] !== undefined) result[key] = current[key]! - previous[key]!;
  }
  return result;
}

/** Platzhalter: {Vorname}, {Name}, {Fach}, {Zeitraum}, {Repertoire}, {Ziele}. Bewusst ohne Pronomen. */
export function fillPlaceholders(text: string, values: { firstName: string; lastName: string; subject: string; period: string; repertoire?: string | null; goals?: string | null }) {
  return text
    .replace(/\{Vorname\}/g, values.firstName)
    .replace(/\{Name\}/g, `${values.firstName} ${values.lastName}`.trim())
    .replace(/\{Fach\}/g, values.subject)
    .replace(/\{Zeitraum\}/g, values.period)
    .replace(/\{Repertoire\}/g, values.repertoire ?? "")
    .replace(/\{Ziele\}/g, values.goals ?? "");
}

export type TextModule = { section: string; level: number | null; text: string };

/** Setzt einen Zeugnistext aus Textbausteinen zusammen: je Abschnitt der erste passende Baustein. */
export function composeReport(modules: TextModule[], ratings: Ratings, values: Parameters<typeof fillPlaceholders>[1]) {
  const pick = (section: string, level: number | null) => modules.find((module) => module.section === section && module.level === level) ?? modules.find((module) => module.section === section && module.level === null);
  const paragraphs: string[] = [];
  const intro = pick("INTRO", null);
  if (intro) paragraphs.push(intro.text);
  const middle: string[] = [];
  for (const key of Object.keys(CRITERIA) as Criterion[]) {
    const level = ratings[key];
    if (level === undefined) continue;
    const found = pick(key, level);
    if (found) middle.push(found.text);
  }
  if (middle.length) paragraphs.push(middle.join(" "));
  if (values.repertoire) { const found = pick("REPERTOIRE", null); if (found) paragraphs.push(found.text); }
  if (values.goals) { const found = pick("GOALS", null); if (found) paragraphs.push(found.text); }
  const closing = pick("CLOSING", null);
  if (closing) paragraphs.push(closing.text);
  return paragraphs.map((paragraph) => fillPlaceholders(paragraph, values)).join("\n\n");
}

/**
 * Ersetzt Vor- und Nachnamen vor dem Versand an eine KI durch einen Platzhalter und stellt danach den Vornamen wieder her.
 * Auch gebeugte Formen wie „Fenjas“ werden erfasst; Umlaute am Wortanfang werden berücksichtigt.
 */
export function pseudonymize(text: string, firstName: string, lastName: string) {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = "(?<![\\p{L}\\p{N}])";
  let result = text;
  if (firstName && lastName) result = result.replace(new RegExp(`${start}${escape(firstName)}\\s+${escape(lastName)}`, "gu"), "[SCHÜLER]");
  if (firstName) result = result.replace(new RegExp(`${start}${escape(firstName)}`, "gu"), "[SCHÜLER]");
  if (lastName) result = result.replace(new RegExp(`${start}${escape(lastName)}`, "gu"), "[SCHÜLER]");
  return { text: result, restore: (value: string) => value.replace(/\[SCHÜLER\]/g, firstName) };
}

/** Grundausstattung an Textbausteinen (geschlechtsneutral formuliert, mit Vornamen). */
export const DEFAULT_MODULES: TextModule[] = [
  { section: "INTRO", level: null, text: "{Vorname} hat im Zeitraum {Zeitraum} regelmäßig am Unterricht im Fach {Fach} teilgenommen." },
  { section: "TECHNIK", level: 1, text: "In der Spieltechnik macht {Vorname} die ersten Schritte und lernt die grundlegenden Bewegungsabläufe kennen." },
  { section: "TECHNIK", level: 2, text: "Die technischen Grundlagen hat {Vorname} gut aufgebaut; einfache Stücke gelingen zunehmend flüssig." },
  { section: "TECHNIK", level: 3, text: "Spieltechnisch ist {Vorname} sicher unterwegs und setzt auch neue Bewegungsabläufe zügig um." },
  { section: "TECHNIK", level: 4, text: "{Vorname} verfügt über eine ausgeprägte Spieltechnik und meistert auch anspruchsvolle Passagen." },
  { section: "TECHNIK", level: 5, text: "Die Spieltechnik von {Vorname} ist bemerkenswert sicher und ausgereift." },
  { section: "RHYTHMUS", level: 1, text: "Ein stabiles Gefühl für Puls und Rhythmus entwickelt sich gerade." },
  { section: "RHYTHMUS", level: 2, text: "Einfache Rhythmen hält {Vorname} bereits gut durch." },
  { section: "RHYTHMUS", level: 3, text: "{Vorname} spielt rhythmisch sicher und hält das Tempo gut." },
  { section: "RHYTHMUS", level: 4, text: "Auch schwierigere Rhythmen und Tempowechsel gelingen {Vorname} zuverlässig." },
  { section: "RHYTHMUS", level: 5, text: "Das rhythmische Gespür von {Vorname} ist ausgezeichnet." },
  { section: "NOTEN", level: 1, text: "Das Notenlesen steht noch am Anfang." },
  { section: "NOTEN", level: 2, text: "Die wichtigsten Noten kann {Vorname} bereits lesen." },
  { section: "NOTEN", level: 3, text: "{Vorname} liest Noten sicher und kann neue Stücke selbstständig erarbeiten." },
  { section: "NOTEN", level: 4, text: "Auch beim Blattspiel zeigt {Vorname} gute Fähigkeiten." },
  { section: "NOTEN", level: 5, text: "{Vorname} liest auch komplexe Notentexte sehr sicher, selbst vom Blatt." },
  { section: "GEHOER", level: 1, text: "Das genaue Hinhören wird im Unterricht gezielt geübt." },
  { section: "GEHOER", level: 2, text: "{Vorname} hört zunehmend genauer hin und erkennt einfache Melodien wieder." },
  { section: "GEHOER", level: 3, text: "{Vorname} zeigt ein gutes Gehör und musikalisches Verständnis." },
  { section: "GEHOER", level: 4, text: "Die Musikalität von {Vorname} zeigt sich in einem feinen Gehör für Klang und Melodie." },
  { section: "GEHOER", level: 5, text: "{Vorname} besitzt ein ausgesprochen feines Gehör und eine große Musikalität." },
  { section: "AUSDRUCK", level: 1, text: "Beim musikalischen Ausdruck sammelt {Vorname} erste Erfahrungen." },
  { section: "AUSDRUCK", level: 2, text: "Laut und leise sowie einfache Gestaltung setzt {Vorname} schon bewusst ein." },
  { section: "AUSDRUCK", level: 3, text: "{Vorname} gestaltet Stücke mit Freude und eigenem Ausdruck." },
  { section: "AUSDRUCK", level: 4, text: "Die Stücke gestaltet {Vorname} differenziert und ausdrucksstark." },
  { section: "AUSDRUCK", level: 5, text: "{Vorname} musiziert mit großer Ausdruckskraft und eigener Interpretation." },
  { section: "UEBEN", level: 1, text: "Regelmäßiges Üben zu Hause würde den Fortschritt deutlich unterstützen." },
  { section: "UEBEN", level: 2, text: "{Vorname} übt, könnte aber noch regelmäßiger dranbleiben." },
  { section: "UEBEN", level: 3, text: "{Vorname} übt regelmäßig und kommt gut vorbereitet in den Unterricht." },
  { section: "UEBEN", level: 4, text: "{Vorname} übt sehr zuverlässig und selbstständig." },
  { section: "UEBEN", level: 5, text: "Das Übeverhalten von {Vorname} ist vorbildlich." },
  { section: "MITARBEIT", level: 1, text: "Die Konzentration im Unterricht lässt sich noch steigern." },
  { section: "MITARBEIT", level: 2, text: "{Vorname} arbeitet im Unterricht meist aufmerksam mit." },
  { section: "MITARBEIT", level: 3, text: "{Vorname} arbeitet im Unterricht aufmerksam und motiviert mit." },
  { section: "MITARBEIT", level: 4, text: "{Vorname} zeigt im Unterricht großes Engagement und Interesse." },
  { section: "MITARBEIT", level: 5, text: "Die Mitarbeit von {Vorname} ist herausragend engagiert und neugierig." },
  { section: "REPERTOIRE", level: null, text: "Erarbeitet wurden unter anderem: {Repertoire}." },
  { section: "GOALS", level: null, text: "Für die nächste Zeit nehmen wir uns vor: {Ziele}." },
  { section: "CLOSING", level: null, text: "Ich freue mich auf die weitere gemeinsame Zeit mit {Vorname}." },
];

export const AI_INSTRUCTION = "Du bist eine erfahrene Musikpädagogin bzw. ein erfahrener Musikpädagoge. Überarbeite den folgenden Zeugnistext für eine private Musikschule: freundlich, wertschätzend, konkret, auf Deutsch, in ganzen Sätzen, ohne neue Fakten zu erfinden, ohne Noten oder Zahlen zu nennen, höchstens 180 Wörter. Der Platzhalter [SCHÜLER] steht für den Vornamen und muss unverändert bleiben. Verwende keine Pronomen für die Person, sondern [SCHÜLER] oder neutrale Formulierungen. Gib nur den fertigen Text aus.";
