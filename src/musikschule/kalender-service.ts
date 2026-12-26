// Musikschule: eingebundene Kalender verwalten und Termine abrufen.
// iCloud wird über CalDAV mit einem app-spezifischen Passwort gelesen; so bleibt der Kalender privat
// (kein öffentlicher Link). Daten gehen nur zwischen diesem Mac und dem Kalenderdienst hin und her.
import { randomUUID } from "node:crypto";
import { askMac, fetchMacEvents, macBridge, macCalendarEvents, macChange, type MacBridge, type MacEvent } from "@/musikschule/kalender-mac";
import type { createPrismaClient } from "@/lib/db";
import { buildEventIcs, calendarQueryBody, editEventIcs, parseIcsEvents, parseMultistatus, removeOccurrenceIcs, sameCalendarName, splitCalendarNames, type CalendarEvent, type CalendarItem, type EventChange } from "@/musikschule/kalender";

type DatabaseClient = ReturnType<typeof createPrismaClient>;
type Fetch = typeof fetch;

export const CALENDAR_KINDS = { MAC: "Kalender-App auf diesem Mac", ICLOUD: "iCloud (privat, mit app-spezifischem Passwort)", ICS: "Kalender-Link (iCal/ics)" } as const;

const REFRESH_MS = 10 * 60 * 1000;
/** Die Kalender-App liegt auf demselben Mac, dort darf öfter nachgesehen werden. */
const REFRESH_MAC_MS = 60 * 1000;
const WINDOW_BEFORE_DAYS = 45;
const WINDOW_AFTER_DAYS = 200;
const TIMEOUT_MS = 15_000;

function audit(tx: Pick<DatabaseClient, "auditLog">, programId: string, actor: string, action: string, entityId: string, changeSummary: string) {
  return tx.auditLog.create({ data: { id: randomUUID(), programId, actor, action, entityType: "MsCalendarSource", entityId, changeSummary } });
}

function clean(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function httpsUrl(value: string, label: string) {
  const normalized = value.trim().replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try { url = new URL(normalized); } catch { throw new Error(`${label}: gültige Adresse eingeben.`); }
  if (url.protocol !== "https:") throw new Error(`${label}: nur verschlüsselte Adressen (https) sind erlaubt.`);
  return url.toString();
}

// ---------- Verwaltung ----------

export type CalendarSourceInput = { kind: string; name: string; username?: string | null; secret?: string | null; calendarNames?: string | null; icsUrl?: string | null; active?: boolean };

export async function saveCalendarSource(db: DatabaseClient, programId: string, input: CalendarSourceInput, actor: string, id?: string) {
  if (!Object.prototype.hasOwnProperty.call(CALENDAR_KINDS, input.kind)) throw new Error("Art des Kalenders wählen.");
  const name = input.name.trim() || (input.kind === "ICLOUD" ? "iCloud" : input.kind === "MAC" ? "Mac-Kalender" : "Kalender");
  const existing = id ? await db.msCalendarSource.findUnique({ where: { id } }) : null;
  if (id && (!existing || existing.programId !== programId)) throw new Error("Kalender nicht gefunden.");
  let data: { kind: string; name: string; username: string | null; secret: string | null; calendarNames: string; icsUrl: string | null };
  if (input.kind === "MAC") {
    const names = splitCalendarNames(input.calendarNames ?? "");
    if (!names.length) throw new Error("Namen des Kalenders angeben, z. B. Musikschule.");
    data = { kind: "MAC", name, username: null, secret: null, calendarNames: names.join(", "), icsUrl: null };
  } else if (input.kind === "ICLOUD") {
    const username = clean(input.username);
    if (!username || !username.includes("@")) throw new Error("Apple-ID (E-Mail-Adresse) angeben.");
    // Leeres Passwortfeld beim Bearbeiten: bisheriges Passwort behalten.
    const secret = clean(input.secret)?.replace(/\s+/g, "") ?? existing?.secret ?? null;
    if (!secret) throw new Error("App-spezifisches Passwort angeben (nicht das Apple-Passwort).");
    const names = splitCalendarNames(input.calendarNames ?? "");
    if (!names.length) throw new Error("Namen des Kalenders angeben, z. B. Musikschule.");
    data = { kind: "ICLOUD", name, username, secret, calendarNames: names.join(", "), icsUrl: null };
  } else {
    const icsUrl = httpsUrl(input.icsUrl ?? "", "Kalender-Link");
    data = { kind: "ICS", name, username: null, secret: null, calendarNames: "", icsUrl };
  }
  const active = input.active ?? existing?.active ?? true;
  return db.$transaction(async (tx) => {
    if (existing) {
      const updated = await tx.msCalendarSource.update({ where: { id: existing.id }, data: { ...data, active, cacheJson: null, cacheFrom: null, cacheTo: null, fetchedAt: null, lastError: null } });
      await audit(tx, programId, actor, "UPDATE", existing.id, "Kalender geändert");
      return updated;
    }
    const created = await tx.msCalendarSource.create({ data: { id: randomUUID(), programId, ...data, active } });
    await audit(tx, programId, actor, "CREATE", created.id, `Kalender „${name}“ eingebunden`);
    return created;
  });
}

export async function deleteCalendarSource(db: DatabaseClient, programId: string, id: string, actor: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.msCalendarSource.findUnique({ where: { id } });
    if (!existing || existing.programId !== programId) throw new Error("Kalender nicht gefunden.");
    await tx.msCalendarSource.delete({ where: { id } });
    await audit(tx, programId, actor, "DELETE", id, "Kalender entfernt (Zugangsdaten gelöscht)");
  });
}

// ---------- CalDAV ----------

async function request(fetchImpl: Fetch, url: string, method: string, headers: Record<string, string>, body?: string) {
  let target = url;
  for (let hop = 0; hop < 5; hop++) {
    let response: Response;
    try {
      response = await fetchImpl(target, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error("Der Kalender ist nicht erreichbar. Besteht eine Internetverbindung?");
    }
    const location = response.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      target = new URL(location, target).toString();
      continue;
    }
    return { response, url: target };
  }
  throw new Error("Zu viele Weiterleitungen beim Kalender.");
}

async function dav(fetchImpl: Fetch, url: string, auth: string, method: "PROPFIND" | "REPORT", depth: "0" | "1", body: string) {
  const { response, url: finalUrl } = await request(fetchImpl, url, method, { Authorization: auth, Depth: depth, "Content-Type": "application/xml; charset=utf-8" }, body);
  if (response.status === 401 || response.status === 403) throw new Error("iCloud hat die Anmeldung abgelehnt. Apple-ID und app-spezifisches Passwort prüfen.");
  if (response.status !== 207 && !response.ok) throw new Error(`Der Kalenderdienst antwortet mit Fehler ${response.status}.`);
  return { entries: parseMultistatus(await response.text()), url: finalUrl };
}

const PROPFIND_PRINCIPAL = `<?xml version="1.0" encoding="UTF-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:current-user-principal/></D:prop></D:propfind>`;
const PROPFIND_HOME = `<?xml version="1.0" encoding="UTF-8"?><D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-home-set/></D:prop></D:propfind>`;
const PROPFIND_CALENDARS = `<?xml version="1.0" encoding="UTF-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:displayname/><D:resourcetype/></D:prop></D:propfind>`;

type CalDavAccount = { serverUrl: string; username: string; secret: string; calendarNames: string };

function basicAuth(account: CalDavAccount) {
  return `Basic ${Buffer.from(`${account.username}:${account.secret}`).toString("base64")}`;
}

/** Findet die gewünschten Kalender des Kontos per Name. */
async function findCalendars(fetchImpl: Fetch, account: CalDavAccount) {
  const auth = basicAuth(account);
  const root = await dav(fetchImpl, account.serverUrl, auth, "PROPFIND", "0", PROPFIND_PRINCIPAL);
  const principalHref = root.entries.find((entry) => entry.principal)?.principal;
  if (!principalHref) throw new Error("Das iCloud-Konto wurde nicht gefunden.");
  const principalUrl = new URL(principalHref, root.url).toString();
  const principal = await dav(fetchImpl, principalUrl, auth, "PROPFIND", "0", PROPFIND_HOME);
  const homeHref = principal.entries.find((entry) => entry.calendarHome)?.calendarHome;
  if (!homeHref) throw new Error("Die Kalender des Kontos wurden nicht gefunden.");
  const homeUrl = new URL(homeHref, principal.url).toString();
  const home = await dav(fetchImpl, homeUrl, auth, "PROPFIND", "1", PROPFIND_CALENDARS);
  const calendars = home.entries.filter((entry) => entry.isCalendar && entry.href);
  const wanted = splitCalendarNames(account.calendarNames);
  const missing = wanted.filter((name) => !calendars.some((calendar) => calendar.displayName && sameCalendarName(calendar.displayName, name)));
  if (missing.length) {
    const available = calendars.map((calendar) => calendar.displayName).filter(Boolean).join(", ");
    throw new Error(`Kalender „${missing.join("“, „")}“ nicht gefunden. Vorhanden: ${available || "keine"}.`);
  }
  return calendars
    .filter((entry) => wanted.some((name) => sameCalendarName(entry.displayName ?? "", name)))
    .map((entry) => ({ name: entry.displayName ?? "", url: new URL(entry.href!, home.url).toString() }));
}

/** Liefert die Termine der gewünschten Kalender im Zeitraum, mit Adresse und Versionskennung (ETag) je Termin. */
export async function fetchCalDav(fetchImpl: Fetch, account: CalDavAccount, from: Date, to: Date): Promise<CalendarItem[]> {
  const auth = basicAuth(account);
  const items: CalendarItem[] = [];
  for (const calendar of await findCalendars(fetchImpl, account)) {
    const report = await dav(fetchImpl, calendar.url, auth, "REPORT", "1", calendarQueryBody(from, to));
    for (const entry of report.entries) {
      if (!entry.calendarData) continue;
      items.push({ text: entry.calendarData, href: entry.href ? new URL(entry.href, report.url).toString() : null, etag: entry.etag, calendar: calendar.name });
    }
  }
  return items;
}

export async function fetchIcs(fetchImpl: Fetch, url: string) {
  const { response } = await request(fetchImpl, url, "GET", { Accept: "text/calendar" });
  if (!response.ok) throw new Error(`Der Kalender-Link antwortet mit Fehler ${response.status}.`);
  const text = await response.text();
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Unter dem Link liegt kein Kalender (iCal).");
  return [{ text }] as CalendarItem[];
}

// ---------- Termine laden ----------

function cachedItems(source: { cacheJson: string | null }): CalendarItem[] {
  try {
    const parsed = source.cacheJson ? JSON.parse(source.cacheJson) as Array<string | CalendarItem> : [];
    return parsed.map((entry) => typeof entry === "string" ? { text: entry } : entry);
  } catch {
    return [];
  }
}

function cachedMacEvents(source: { cacheJson: string | null }): MacEvent[] {
  try {
    return source.cacheJson ? JSON.parse(source.cacheJson) as MacEvent[] : [];
  } catch {
    return [];
  }
}

function addDaysUtc(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000);
}

type Source = Awaited<ReturnType<DatabaseClient["msCalendarSource"]["findFirstOrThrow"]>>;

async function refresh(db: DatabaseClient, source: Source, fetchImpl: Fetch, now: Date, mac: MacBridge, ask: boolean) {
  const from = addDaysUtc(now, -WINDOW_BEFORE_DAYS);
  const to = addDaysUtc(now, WINDOW_AFTER_DAYS);
  try {
    const texts = source.kind === "MAC"
      ? await fetchMacEvents(mac, splitCalendarNames(source.calendarNames), from, to, ask)
      : source.kind === "ICLOUD"
      ? await fetchCalDav(fetchImpl, { serverUrl: source.serverUrl, username: source.username ?? "", secret: source.secret ?? "", calendarNames: source.calendarNames }, from, to)
      : await fetchIcs(fetchImpl, source.icsUrl ?? "");
    return db.msCalendarSource.update({ where: { id: source.id }, data: { cacheJson: JSON.stringify(texts), cacheFrom: from, cacheTo: to, fetchedAt: now, lastError: null } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kalender konnte nicht geladen werden.";
    return db.msCalendarSource.update({ where: { id: source.id }, data: { fetchedAt: now, lastError: message } });
  }
}

/**
 * Termine aller aktiven Kalender im Zeitraum. Der Zwischenspeicher wird höchstens alle 10 Minuten erneuert;
 * ist der Kalenderdienst nicht erreichbar, werden die zuletzt geladenen Termine gezeigt.
 */
export async function loadCalendarEvents(db: DatabaseClient, programId: string, from: Date, to: Date, options: { force?: boolean; fetchImpl?: Fetch; now?: Date; mac?: MacBridge } = {}) {
  const now = options.now ?? new Date();
  const fetchImpl = options.fetchImpl ?? fetch;
  const mac = options.mac ?? macBridge;
  const sources = await db.msCalendarSource.findMany({ where: { programId, active: true }, orderBy: { createdAt: "asc" } });
  const events: CalendarEvent[] = [];
  const problems: Array<{ name: string; message: string }> = [];
  for (let source of sources) {
    const stale = !source.fetchedAt || now.getTime() - source.fetchedAt.getTime() > (source.kind === "MAC" ? REFRESH_MAC_MS : REFRESH_MS);
    const outside = !source.cacheFrom || !source.cacheTo || from < source.cacheFrom || to > source.cacheTo;
    if (options.force || stale || (outside && !source.lastError)) source = await refresh(db, source, fetchImpl, now, mac, Boolean(options.force));
    if (source.lastError) problems.push({ name: source.name, message: source.lastError });
    if (source.kind === "MAC") {
      let found = cachedMacEvents(source);
      if (!source.lastError && source.cacheFrom && source.cacheTo && (from < source.cacheFrom || to > source.cacheTo)) {
        // Woche außerhalb des gespeicherten Zeitraums: einzeln abfragen, dort nur ansehen.
        try { found = (await fetchMacEvents(mac, splitCalendarNames(source.calendarNames), from, to)).map((event) => ({ ...event, editable: false })); } catch { /* nur gespeicherte Termine zeigen */ }
      }
      events.push(...macCalendarEvents(found, from, to, source.name, source.id));
      continue;
    }
    let texts = cachedItems(source);
    // Liegt die angezeigte Woche außerhalb des gespeicherten Zeitraums, wird sie einzeln abgefragt.
    if (texts.length && source.cacheFrom && source.cacheTo && (from < source.cacheFrom || to > source.cacheTo) && source.kind === "ICLOUD") {
      try {
        texts = await fetchCalDav(fetchImpl, { serverUrl: source.serverUrl, username: source.username ?? "", secret: source.secret ?? "", calendarNames: source.calendarNames }, from, to);
      } catch { /* Fehler wurde oben bereits gemeldet bzw. nur gespeicherte Termine zeigen */ }
    }
    events.push(...parseIcsEvents(texts, from, to, source.name, source.kind === "ICLOUD" ? source.id : null));
  }
  events.sort((a, b) => a.start.getTime() - b.start.getTime());
  return { events, problems, sources: sources.length };
}

// ---------- Termine anlegen, ändern, löschen (iCloud und Mac) ----------

/** Kalender (iCloud und Mac), in die geschrieben werden kann (für die Auswahl beim Anlegen). */
export async function writableCalendars(db: DatabaseClient, programId: string) {
  const sources = await db.msCalendarSource.findMany({ where: { programId, active: true, kind: { in: ["ICLOUD", "MAC"] } }, orderBy: { createdAt: "asc" } });
  return sources.flatMap((source) => splitCalendarNames(source.calendarNames).map((name) => ({ sourceId: source.id, source: source.name, calendar: name })));
}

/** Verbundener Mac-Kalender oder null, wenn die Quelle eine andere Art hat. */
async function macSource(db: DatabaseClient, programId: string, sourceId: string) {
  const source = await db.msCalendarSource.findUnique({ where: { id: sourceId } });
  return source && source.programId === programId && source.active && source.kind === "MAC" ? source : null;
}

/** Nur Termine aus dem letzten Abruf lassen sich ändern. Schlägt es fehl, wird beim nächsten Anzeigen neu geladen. */
async function changeMac(db: DatabaseClient, mac: MacBridge, source: Source, input: { href: string; occurrence: string | null; scope: "single" | "series" }, action: "update" | "delete", change: Record<string, unknown>) {
  const seen = cachedMacEvents(source).find((event) => event.editable && event.id === input.href && (event.occurrence ?? null) === (input.occurrence ?? null));
  if (!seen) throw new Error("Termin nicht gefunden. Bitte den Kalender aktualisieren.");
  if (action === "update" && input.scope === "series" && seen.recurring) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: seen.allDay ? "UTC" : "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(seen.occurrence ?? seen.start));
    if (day !== change.day) throw new Error("Bei einer Serie lassen sich hier Uhrzeit, Titel und Ort ändern. Den Wochentag bitte in der Kalender-App ändern oder nur diesen Termin verschieben.");
  }
  try {
    await askMac(mac, { ...change, action, calendars: splitCalendarNames(source.calendarNames), id: seen.id, start: seen.start, modified: seen.modified, scope: seen.recurring ? input.scope : "single" });
  } catch (error) {
    await db.msCalendarSource.update({ where: { id: source.id }, data: { fetchedAt: null } });
    throw error;
  }
}

async function iCloudSource(db: DatabaseClient, programId: string, sourceId: string) {
  const source = await db.msCalendarSource.findUnique({ where: { id: sourceId } });
  if (!source || source.programId !== programId || !source.active) throw new Error("Kalender nicht gefunden.");
  if (source.kind !== "ICLOUD") throw new Error("Termine aus einem Kalender-Link lassen sich nur ansehen. Zum Bearbeiten den Kalender über iCloud verbinden.");
  const account: CalDavAccount = { serverUrl: source.serverUrl, username: source.username ?? "", secret: source.secret ?? "", calendarNames: source.calendarNames };
  return { source, account, auth: basicAuth(account) };
}

async function write(fetchImpl: Fetch, url: string, auth: string, method: "GET" | "PUT" | "DELETE", options: { body?: string; etag?: string | null; create?: boolean } = {}) {
  const headers: Record<string, string> = { Authorization: auth };
  if (options.body !== undefined) headers["Content-Type"] = "text/calendar; charset=utf-8";
  if (options.create) headers["If-None-Match"] = "*";
  else if (options.etag) headers["If-Match"] = options.etag;
  const { response } = await request(fetchImpl, url, method, headers, options.body);
  if (response.status === 401 || response.status === 403) throw new Error("iCloud hat die Änderung abgelehnt. Apple-ID und app-spezifisches Passwort prüfen.");
  if (response.status === 412) throw new Error("Der Termin wurde inzwischen in iCloud geändert. Bitte den Kalender aktualisieren und noch einmal versuchen.");
  if (response.status === 404 && method !== "PUT") throw new Error("Den Termin gibt es in iCloud nicht mehr.");
  if (!response.ok) throw new Error(`iCloud antwortet mit Fehler ${response.status}.`);
  return { text: method === "GET" ? await response.text() : "", etag: response.headers.get("etag") };
}

async function afterWrite(db: DatabaseClient, programId: string, sourceId: string, actor: string, summary: string) {
  // Zwischenspeicher verwerfen, damit der Wochenplan den neuen Stand gleich abruft.
  await db.msCalendarSource.update({ where: { id: sourceId }, data: { fetchedAt: null } });
  await audit(db, programId, actor, "UPDATE", sourceId, summary);
}

/** Nur Adressen, die beim letzten Abruf zu diesem Kalender gehörten, werden mit den Zugangsdaten aufgerufen. */
function knownHref(source: { cacheJson: string | null }, href: string) {
  const item = cachedItems(source).find((entry) => entry.href === href);
  if (!item) throw new Error("Termin nicht gefunden. Bitte den Kalender aktualisieren.");
  return item;
}

type WriteOptions = { fetchImpl?: Fetch; now?: Date; mac?: MacBridge };

export async function createCalendarEvent(db: DatabaseClient, programId: string, input: { sourceId: string; calendar: string } & EventChange, actor: string, options: WriteOptions = {}) {
  const macKalender = await macSource(db, programId, input.sourceId);
  if (macKalender) {
    const calendar = splitCalendarNames(macKalender.calendarNames).find((name) => sameCalendarName(name, input.calendar));
    if (!calendar) throw new Error(`Kalender „${input.calendar}“ nicht gefunden.`);
    await askMac(options.mac ?? macBridge, { ...macChange(input), action: "create", calendar });
    return afterWrite(db, programId, macKalender.id, actor, `Kalendertermin in „${calendar}“ angelegt`);
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const { source, account, auth } = await iCloudSource(db, programId, input.sourceId);
  const calendars = await findCalendars(fetchImpl, account);
  const calendar = calendars.find((entry) => sameCalendarName(entry.name, input.calendar));
  if (!calendar) throw new Error(`Kalender „${input.calendar}“ nicht gefunden.`);
  const uid = randomUUID().toUpperCase();
  const body = buildEventIcs(uid, input, options.now);
  await write(fetchImpl, new URL(`${uid}.ics`, calendar.url.endsWith("/") ? calendar.url : `${calendar.url}/`).toString(), auth, "PUT", { body, create: true });
  await afterWrite(db, programId, source.id, actor, `Kalendertermin in „${calendar.name}“ angelegt`);
}

export async function updateCalendarEvent(db: DatabaseClient, programId: string, input: { sourceId: string; href: string; occurrence: string | null; scope: "single" | "series" } & EventChange, actor: string, options: WriteOptions = {}) {
  const macKalender = await macSource(db, programId, input.sourceId);
  if (macKalender) {
    await changeMac(db, options.mac ?? macBridge, macKalender, input, "update", { ...macChange(input), day: input.date });
    return afterWrite(db, programId, macKalender.id, actor, input.occurrence && input.scope === "single" ? "Kalendertermin (ein Vorkommen) geändert" : "Kalendertermin geändert");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const { source, auth } = await iCloudSource(db, programId, input.sourceId);
  knownHref(source, input.href);
  const current = await write(fetchImpl, input.href, auth, "GET");
  const body = editEventIcs(current.text, input, { occurrence: input.occurrence, scope: input.scope }, options.now);
  await write(fetchImpl, input.href, auth, "PUT", { body, etag: current.etag });
  await afterWrite(db, programId, source.id, actor, input.occurrence && input.scope === "single" ? "Kalendertermin (ein Vorkommen) geändert" : "Kalendertermin geändert");
}

export async function deleteCalendarEvent(db: DatabaseClient, programId: string, input: { sourceId: string; href: string; occurrence: string | null; scope: "single" | "series" }, actor: string, options: WriteOptions = {}) {
  const macKalender = await macSource(db, programId, input.sourceId);
  if (macKalender) {
    await changeMac(db, options.mac ?? macBridge, macKalender, input, "delete", {});
    return afterWrite(db, programId, macKalender.id, actor, input.occurrence && input.scope === "single" ? "Kalendertermin (ein Vorkommen) gelöscht" : "Kalendertermin gelöscht");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const { source, auth } = await iCloudSource(db, programId, input.sourceId);
  knownHref(source, input.href);
  const current = await write(fetchImpl, input.href, auth, "GET");
  const remaining = input.scope === "single" ? removeOccurrenceIcs(current.text, input.occurrence, options.now) : null;
  if (remaining) await write(fetchImpl, input.href, auth, "PUT", { body: remaining, etag: current.etag });
  else await write(fetchImpl, input.href, auth, "DELETE", { etag: current.etag });
  await afterWrite(db, programId, source.id, actor, remaining ? "Kalendertermin (ein Vorkommen) gelöscht" : "Kalendertermin gelöscht");
}
