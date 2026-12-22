// Musikschule: Kalender einlesen (iCloud über CalDAV oder ein iCal-Link). Reine Hilfsfunktionen ohne Datenbank.
import ICAL from "ical.js";
import { berlinDateTime } from "@/musikschule/unterricht";

export type CalendarEvent = {
  uid: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  source: string;
};

/** Zerlegt eine WebDAV-Antwort (multistatus) in Einträge. Namensraum-Präfixe sind beliebig. */
export function parseMultistatus(xml: string) {
  const tag = (name: string) => new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, "i");
  const responses = xml.match(/<(?:[\w-]+:)?response(?:\s[^>]*)?>[\s\S]*?<\/(?:[\w-]+:)?response>/gi) ?? [];
  return responses.map((block) => {
    const pick = (name: string) => {
      const match = block.match(tag(name));
      return match ? decodeXml(match[1].trim()) : null;
    };
    const hrefIn = (name: string) => {
      const outer = block.match(tag(name));
      const inner = outer ? outer[1].match(tag("href")) : null;
      return inner ? decodeXml(inner[1].trim()) : null;
    };
    const resourcetype = block.match(tag("resourcetype"))?.[1] ?? "";
    return {
      href: pick("href"),
      displayName: pick("displayname"),
      isCalendar: /<(?:[\w-]+:)?calendar(?:\s[^>]*)?\/?>/i.test(resourcetype),
      principal: hrefIn("current-user-principal"),
      calendarHome: hrefIn("calendar-home-set"),
      calendarData: pick("calendar-data"),
    };
  });
}

function decodeXml(value: string) {
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  if (cdata) return cdata[1];
  return value
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&");
}

function caldavTime(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function calendarQueryBody(from: Date, to: Date) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop><C:calendar-data/></D:prop>
  <C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range start="${caldavTime(from)}" end="${caldavTime(to)}"/></C:comp-filter></C:comp-filter></C:filter>
</C:calendar-query>`;
}

/** Normalisiert Kalendernamen für den Vergleich („Musikschule“ = „musikschule “). */
export function sameCalendarName(a: string, b: string) {
  return a.normalize("NFC").trim().toLocaleLowerCase("de") === b.normalize("NFC").trim().toLocaleLowerCase("de");
}

export function splitCalendarNames(value: string) {
  return value.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean);
}

const MAX_OCCURRENCES = 2000;

/**
 * Liest Termine aus iCalendar-Texten im Zeitraum [from, to). Wiederholungen (RRULE), Ausnahmen
 * (RECURRENCE-ID, EXDATE) und Zeitzonen (VTIMEZONE) werden berücksichtigt.
 */
export function parseIcsEvents(texts: string[], from: Date, to: Date, source: string): CalendarEvent[] {
  const result: CalendarEvent[] = [];
  const fromTime = from.getTime();
  const toTime = to.getTime();
  for (const text of texts) {
    let root: ICAL.Component;
    try {
      root = new ICAL.Component(ICAL.parse(text));
    } catch {
      continue;
    }
    for (const zone of root.getAllSubcomponents("vtimezone")) {
      try { ICAL.TimezoneService.register(zone); } catch { /* unbekannte Zone: UTC-Versatz aus den Daten */ }
    }
    const events = root.getAllSubcomponents("vevent").map((component) => new ICAL.Event(component));
    const masters = new Map<string, ICAL.Event>();
    for (const event of events) if (!event.isRecurrenceException()) masters.set(event.uid, event);
    for (const event of events) if (event.isRecurrenceException()) masters.get(event.uid)?.relateException(event);

    for (const event of masters.values()) {
      const push = (start: ICAL.Time, end: ICAL.Time, details: ICAL.Event) => {
        // Ganztägige Termine als Kalendertag in UTC, damit die Server-Zeitzone keine Rolle spielt.
        // Zeiten ohne bekannte Zeitzone (schwebend oder TZID ohne VTIMEZONE) gelten als Berliner Ortszeit.
        const pad = (value: number) => String(value).padStart(2, "0");
        const asDate = (time: ICAL.Time) => {
          if (time.isDate) return new Date(Date.UTC(time.year, time.month - 1, time.day));
          const tzid = time.zone?.tzid;
          if (!tzid || tzid === "floating" || (tzid !== "UTC" && tzid !== "Z" && !ICAL.TimezoneService.has(tzid))) {
            const local = berlinDateTime(`${time.year}-${pad(time.month)}-${pad(time.day)}T${pad(time.hour)}:${pad(time.minute)}`);
            return new Date(local.getTime() + time.second * 1000);
          }
          return time.toJSDate();
        };
        const startDate = asDate(start);
        const endDate = asDate(end);
        if (endDate.getTime() <= fromTime || startDate.getTime() >= toTime) return;
        if ((details.component.getFirstPropertyValue("status") as string | null)?.toUpperCase() === "CANCELLED") return;
        result.push({ uid: details.uid, title: details.summary || "(ohne Titel)", start: startDate, end: endDate, allDay: start.isDate, location: details.location || null, source });
      };
      if (!event.isRecurring()) {
        push(event.startDate, event.endDate ?? event.startDate, event);
        continue;
      }
      const iterator = event.iterator();
      let next: ICAL.Time | null;
      let count = 0;
      while ((next = iterator.next()) && count++ < MAX_OCCURRENCES) {
        if (next.toJSDate().getTime() >= toTime) break;
        const occurrence = event.getOccurrenceDetails(next);
        push(occurrence.startDate, occurrence.endDate, occurrence.item);
      }
    }
  }
  return result.sort((a, b) => a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title));
}

/** Uhrzeit in Berliner Ortszeit, z. B. „14:30“. */
export function berlinTime(date: Date) {
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** Kalendertage (YYYY-MM-DD, Berlin), die ein Termin berührt. Ganztägige Termine enden exklusiv. */
export function eventDays(event: Pick<CalendarEvent, "start" | "end" | "allDay">) {
  const key = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: event.allDay ? "UTC" : "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const first = key(event.start);
  // Ende ist exklusiv: Ein Termin bis 00:00 bzw. ein ganztägiger Termin bis zum Folgetag zählt nicht zum Folgetag.
  const last = key(new Date(Math.max(event.start.getTime(), event.end.getTime() - 1)));
  const days: string[] = [];
  for (let day = first, guard = 0; day <= last && guard < 400; guard++) {
    days.push(day);
    const [y, m, d] = day.split("-").map(Number);
    day = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  return days;
}
