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
  /** Nur bei iCloud und Mac: Kalenderquelle und Adresse (Mac: Kennung) des Termins, damit er in der App bearbeitet werden kann. */
  sourceId: string | null;
  href: string | null;
  calendar: string | null;
  recurring: boolean;
  /** Bei Wiederholungen: ursprünglicher Beginn dieses Vorkommens (RECURRENCE-ID) als ISO-Zeit. */
  occurrence: string | null;
};

/** Ein Kalendereintrag, wie er vom Dienst kommt. Ältere Zwischenspeicher enthalten nur den Text. */
export type CalendarItem = { text: string; href?: string | null; etag?: string | null; calendar?: string | null };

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
      etag: pick("getetag"),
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
  <D:prop><D:getetag/><C:calendar-data/></D:prop>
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
export function parseIcsEvents(items: Array<string | CalendarItem>, from: Date, to: Date, source: string, sourceId: string | null = null): CalendarEvent[] {
  const result: CalendarEvent[] = [];
  const fromTime = from.getTime();
  const toTime = to.getTime();
  for (const raw of items) {
    const item: CalendarItem = typeof raw === "string" ? { text: raw } : raw;
    const root = parseCalendar(item.text);
    if (!root) continue;
    const events = root.getAllSubcomponents("vevent").map((component) => new ICAL.Event(component));
    const masters = new Map<string, ICAL.Event>();
    for (const event of events) if (!event.isRecurrenceException()) masters.set(event.uid, event);
    for (const event of events) if (event.isRecurrenceException()) masters.get(event.uid)?.relateException(event);

    for (const event of masters.values()) {
      const recurring = event.isRecurring();
      const push = (start: ICAL.Time, end: ICAL.Time, details: ICAL.Event, occurrence: ICAL.Time | null) => {
        const startDate = asDate(start);
        const endDate = asDate(end);
        if (endDate.getTime() <= fromTime || startDate.getTime() >= toTime) return;
        if ((details.component.getFirstPropertyValue("status") as string | null)?.toUpperCase() === "CANCELLED") return;
        result.push({
          uid: details.uid, title: details.summary || "(ohne Titel)", start: startDate, end: endDate, allDay: start.isDate, location: details.location || null, source,
          sourceId: item.href ? sourceId : null, href: item.href ?? null, calendar: item.calendar ?? null, recurring, occurrence: occurrence ? asDate(occurrence).toISOString() : null,
        });
      };
      if (!recurring) {
        push(event.startDate, event.endDate ?? event.startDate, event, null);
        continue;
      }
      const iterator = event.iterator();
      let next: ICAL.Time | null;
      let count = 0;
      while ((next = iterator.next()) && count++ < MAX_OCCURRENCES) {
        if (next.toJSDate().getTime() >= toTime) break;
        const occurrence = event.getOccurrenceDetails(next);
        push(occurrence.startDate, occurrence.endDate, occurrence.item, next);
      }
    }
  }
  return result.sort((a, b) => a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title));
}

function parseCalendar(text: string) {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    return null;
  }
  for (const zone of root.getAllSubcomponents("vtimezone")) {
    try { ICAL.TimezoneService.register(zone); } catch { /* unbekannte Zone: UTC-Versatz aus den Daten */ }
  }
  return root;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Zeitpunkt eines iCalendar-Werts. Ganztägige Termine als Kalendertag in UTC, damit die Server-Zeitzone keine Rolle spielt.
 * Zeiten ohne bekannte Zeitzone (schwebend oder TZID ohne VTIMEZONE) gelten als Berliner Ortszeit.
 */
function asDate(time: ICAL.Time) {
  if (time.isDate) return new Date(Date.UTC(time.year, time.month - 1, time.day));
  const tzid = time.zone?.tzid;
  if (!tzid || tzid === "floating" || (tzid !== "UTC" && tzid !== "Z" && !ICAL.TimezoneService.has(tzid))) {
    const local = berlinDateTime(`${time.year}-${pad(time.month)}-${pad(time.day)}T${pad(time.hour)}:${pad(time.minute)}`);
    return new Date(local.getTime() + time.second * 1000);
  }
  return time.toJSDate();
}

// ---------- Termine schreiben (iCloud) ----------

/** Zeitzone Europe/Berlin, wie Apple sie mitschickt. Wird ergänzt, wenn ein Kalendereintrag sie noch nicht enthält. */
export const BERLIN_VTIMEZONE = `BEGIN:VTIMEZONE
TZID:Europe/Berlin
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19810329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
TZNAME:MESZ
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19961027T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
TZNAME:MEZ
END:STANDARD
END:VTIMEZONE`;

/** Neue Angaben für einen Termin in Berliner Ortszeit. Bei ganztägigen Terminen ist endDate der letzte Tag (einschließlich). */
export type EventChange = { title: string; location: string | null; date: string; startTime: string; endTime: string; allDay: boolean; endDate?: string | null };

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_KEY = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function checkChange(change: EventChange) {
  const title = change.title.trim();
  if (!title) throw new Error("Titel des Termins angeben.");
  if (!DATE_KEY.test(change.date)) throw new Error("Gültigen Tag angeben.");
  if (change.allDay) {
    const last = change.endDate || change.date;
    if (!DATE_KEY.test(last) || last < change.date) throw new Error("Der letzte Tag liegt vor dem ersten.");
  } else {
    if (!TIME_KEY.test(change.startTime) || !TIME_KEY.test(change.endTime)) throw new Error("Uhrzeiten im Format HH:MM angeben.");
    if (change.endTime <= change.startTime) throw new Error("Das Ende muss nach dem Beginn liegen.");
  }
  return title;
}

function minutesOfDay(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function berlinZone(root: ICAL.Component) {
  let component = root.getAllSubcomponents("vtimezone").find((zone) => zone.getFirstPropertyValue("tzid") === "Europe/Berlin");
  if (!component) {
    component = new ICAL.Component(ICAL.parse(BERLIN_VTIMEZONE));
    root.addSubcomponent(component);
  }
  return new ICAL.Timezone(component);
}

function localTime(date: string, time: string | null, zone: ICAL.Timezone) {
  const [year, month, day] = date.split("-").map(Number);
  if (time === null) return new ICAL.Time({ year, month, day, isDate: true }, zone);
  const [hour, minute] = time.split(":").map(Number);
  return new ICAL.Time({ year, month, day, hour, minute, second: 0, isDate: false }, zone);
}

function nextDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function setTime(component: ICAL.Component, name: string, value: ICAL.Time) {
  const property = component.updatePropertyWithValue(name, value);
  if (value.isDate) {
    property.removeParameter("tzid");
  } else {
    property.removeParameter("value");
    property.setParameter("tzid", "Europe/Berlin");
  }
}

function stamp(component: ICAL.Component, now: Date) {
  const utc = ICAL.Time.fromJSDate(now, true);
  component.updatePropertyWithValue("dtstamp", utc);
  component.updatePropertyWithValue("last-modified", utc);
  component.updatePropertyWithValue("sequence", Number(component.getFirstPropertyValue("sequence") ?? 0) + 1);
}

function applyChange(component: ICAL.Component, change: EventChange, zone: ICAL.Timezone, title: string) {
  component.updatePropertyWithValue("summary", title);
  const location = change.location?.trim();
  if (location) component.updatePropertyWithValue("location", location);
  else component.removeAllProperties("location");
  component.removeAllProperties("duration");
  if (change.allDay) {
    setTime(component, "dtstart", localTime(change.date, null, zone));
    setTime(component, "dtend", localTime(nextDay(change.endDate || change.date), null, zone));
  } else {
    setTime(component, "dtstart", localTime(change.date, change.startTime, zone));
    setTime(component, "dtend", localTime(change.date, change.endTime, zone));
  }
}

/** Neuer Termin als iCalendar-Text. */
export function buildEventIcs(uid: string, change: EventChange, now = new Date()) {
  const title = checkChange(change);
  const root = new ICAL.Component(["vcalendar", [], []]);
  root.updatePropertyWithValue("version", "2.0");
  root.updatePropertyWithValue("prodid", "-//Mobile Musikschule//Kalender//DE");
  const zone = berlinZone(root);
  const event = new ICAL.Component("vevent");
  event.updatePropertyWithValue("uid", uid);
  applyChange(event, change, zone, title);
  stamp(event, now);
  event.updatePropertyWithValue("sequence", 0);
  root.addSubcomponent(event);
  return root.toString();
}

function sameInstant(value: unknown, occurrence: string) {
  return value instanceof ICAL.Time && asDate(value).toISOString() === occurrence;
}

function occurrenceValue(master: ICAL.Component, occurrence: string) {
  const start = master.getFirstPropertyValue("dtstart");
  const instant = new Date(occurrence);
  if (start instanceof ICAL.Time && start.isDate) return ICAL.Time.fromDateString(instant.toISOString().slice(0, 10));
  return ICAL.Time.fromJSDate(instant, true);
}

function splitEvents(root: ICAL.Component) {
  const events = root.getAllSubcomponents("vevent");
  const master = events.find((event) => !event.hasProperty("recurrence-id")) ?? events[0];
  if (!master) throw new Error("Der Termin ist leer oder beschädigt.");
  const recurring = master.hasProperty("rrule") || master.hasProperty("rdate");
  return { events, master, recurring };
}

/**
 * Ändert einen Termin. Bei einer Wiederholung entweder nur dieses Vorkommen (als Ausnahme mit RECURRENCE-ID)
 * oder die ganze Serie; bei der Serie bleibt der Wochentag gleich, geändert werden Uhrzeit, Titel und Ort.
 */
export function editEventIcs(text: string, change: EventChange, target: { occurrence: string | null; scope: "single" | "series" }, now = new Date()) {
  const title = checkChange(change);
  const root = parseCalendar(text);
  if (!root) throw new Error("Der Termin ist leer oder beschädigt.");
  const zone = berlinZone(root);
  const { events, master, recurring } = splitEvents(root);
  if (!recurring || !target.occurrence) {
    applyChange(master, change, zone, title);
    stamp(master, now);
    return root.toString();
  }
  if (target.scope === "series") {
    const originalDay = new Intl.DateTimeFormat("en-CA", { timeZone: change.allDay ? "UTC" : "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(target.occurrence));
    if (originalDay !== change.date) throw new Error("Bei einer Serie lassen sich hier Uhrzeit, Titel und Ort ändern. Den Wochentag bitte in der Kalender-App ändern oder nur diesen Termin verschieben.");
    const masterStart = master.getFirstPropertyValue("dtstart");
    if (!(masterStart instanceof ICAL.Time)) throw new Error("Der Termin ist leer oder beschädigt.");
    if (masterStart.isDate !== change.allDay) throw new Error("Eine Serie kann hier nicht zwischen ganztägig und mit Uhrzeit wechseln.");
    const seriesDate = `${masterStart.year}-${pad(masterStart.month)}-${pad(masterStart.day)}`;
    const days = change.allDay ? Math.round((Date.parse(nextDay(change.endDate || change.date)) - Date.parse(change.date)) / 86_400_000) - 1 : 0;
    const lastDay = new Date(Date.parse(seriesDate) + days * 86_400_000).toISOString().slice(0, 10);
    // Ausnahmen und gestrichene Termine verweisen auf die alte Uhrzeit; sie wandern mit.
    if (!masterStart.isDate) {
      const before = masterStart.convertToZone(zone);
      const delta = minutesOfDay(change.startTime) - (before.hour * 60 + before.minute);
      const shift = (value: ICAL.Time) => {
        const local = value.convertToZone(zone);
        local.adjust(0, 0, delta, 0);
        return local;
      };
      if (delta) {
        for (const event of events) {
          const id = event.getFirstPropertyValue("recurrence-id");
          if (event !== master && id instanceof ICAL.Time && !id.isDate) setTime(event, "recurrence-id", shift(id));
        }
        for (const property of master.getAllProperties("exdate")) {
          const values = property.getValues().filter((value): value is ICAL.Time => value instanceof ICAL.Time);
          if (!values.length || values[0].isDate) continue;
          property.setValues(values.map(shift));
          property.setParameter("tzid", "Europe/Berlin");
        }
      }
    }
    applyChange(master, { ...change, date: seriesDate, endDate: lastDay }, zone, title);
    stamp(master, now);
    return root.toString();
  }
  let exception = events.find((event) => event !== master && sameInstant(event.getFirstPropertyValue("recurrence-id"), target.occurrence!));
  if (!exception) {
    exception = new ICAL.Component("vevent");
    for (const property of master.getAllProperties()) {
      if (["rrule", "rdate", "exdate", "exrule", "dtstart", "dtend", "duration", "recurrence-id"].includes(property.name)) continue;
      exception.addProperty(ICAL.Property.fromString(property.toICALString()));
    }
    exception.updatePropertyWithValue("recurrence-id", occurrenceValue(master, target.occurrence));
    root.addSubcomponent(exception);
  }
  applyChange(exception, change, zone, title);
  stamp(exception, now);
  return root.toString();
}

/** Streicht ein einzelnes Vorkommen einer Wiederholung (EXDATE). Liefert null, wenn der ganze Termin gelöscht werden soll. */
export function removeOccurrenceIcs(text: string, occurrence: string | null, now = new Date()) {
  const root = parseCalendar(text);
  if (!root) throw new Error("Der Termin ist leer oder beschädigt.");
  const { events, master, recurring } = splitEvents(root);
  if (!recurring || !occurrence) return null;
  for (const event of events) if (event !== master && sameInstant(event.getFirstPropertyValue("recurrence-id"), occurrence)) root.removeSubcomponent(event);
  master.addPropertyWithValue("exdate", occurrenceValue(master, occurrence));
  stamp(master, now);
  return root.toString();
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
