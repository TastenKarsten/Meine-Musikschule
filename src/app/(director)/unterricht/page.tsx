// Musikschule Phase 3: Unterricht – Wochenplan, Verträge, Tarife, Ferien.
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, CalendarOff, CalendarSync, ChevronLeft, ChevronRight, FileSignature, GraduationCap, Plus, RefreshCw, Tags } from "lucide-react";
import { Field } from "@/components/field";
import { FlashMessage } from "@/components/flash-message";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { hasPermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getProgram } from "@/lib/program-context";
import { addSlotAction, createContractAction, createHolidayAction, createTariffAction, deleteHolidayAction, endContractAction, importHolidaysThueringenAction, endSlotAction, recordExceptionAction, removeExceptionAction, updateContractAction, updateTariffAction } from "@/musikschule/unterricht-actions";
import { BILLING_MODES, EXCEPTION_KINDS, HOLIDAY_KINDS, TARIFF_KINDS, TAX_RULES, WEEKDAYS, addDays, dateFromKey, dayKey, earliestEndDate, formatCents, isDayKey, mondayOf, type Lesson } from "@/musikschule/unterricht";
import { loadSchedule } from "@/musikschule/unterricht-service";
import { FERIEN_JAHRE } from "@/musikschule/ferien-thueringen";
import { berlinTime, eventDays, type CalendarEvent } from "@/musikschule/kalender";
import { deleteCalendarSourceAction, refreshCalendarsAction, saveCalendarSourceAction } from "@/musikschule/kalender-actions";
import { loadCalendarEvents, writableCalendars } from "@/musikschule/kalender-service";
import { WochenKalender, type WkDay, type WkEvent, type WkLesson } from "@/musikschule/components/wochen-kalender";

export const metadata = { title: "Unterricht" };

type Bereich = "woche" | "vertraege" | "tarife" | "ferien" | "kalender";
type Query = { bereich?: string; ansicht?: string; woche?: string; vertrag?: string; schueler?: string; tarif?: string; termin?: string; success?: string; error?: string };

const label = <T extends Record<string, string>>(map: T, key: string) => (map as Record<string, string>)[key] ?? key;

function shortDate(key: string, withWeekday = true) {
  const date = new Date(`${key}T12:00:00Z`);
  return new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", weekday: withWeekday ? "short" : undefined, day: "2-digit", month: "2-digit", year: withWeekday ? undefined : "numeric" }).format(date);
}

export default async function UnterrichtPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  if (!hasPermission(user, "VIEW_PEOPLE")) redirect("/today?error=Kein%20Zugriff%20auf%20den%20Unterricht.");
  const can = {
    people: hasPermission(user, "MANAGE_PEOPLE"),
    tariffs: hasPermission(user, "MANAGE_FINANCIALS"),
    seeTariffs: hasPermission(user, "VIEW_FINANCIALS"),
    holidays: hasPermission(user, "MANAGE_SETTINGS"),
  };
  const bereich: Bereich = query.bereich === "vertraege" || query.bereich === "ferien" || query.bereich === "kalender" || (query.bereich === "tarife" && can.seeTariffs) ? query.bereich : "woche";
  const program = await getProgram(getDb());

  const tabs: Array<{ key: Bereich; label: string; icon: typeof Tags; visible: boolean }> = [
    { key: "woche", label: "Wochenplan", icon: CalendarDays, visible: true },
    { key: "vertraege", label: "Verträge", icon: FileSignature, visible: true },
    { key: "tarife", label: "Tarife", icon: Tags, visible: can.seeTariffs },
    { key: "ferien", label: "Ferien und freie Tage", icon: CalendarOff, visible: true },
    { key: "kalender", label: "Kalender", icon: CalendarSync, visible: true },
  ];

  return <main className="content">
    <PageHeader eyebrow="Musikschule" title="Unterricht" description="Wochenplan, Unterrichtsverträge, Tarife und unterrichtsfreie Zeiten." icon={GraduationCap} />
    <FlashMessage success={query.success} error={query.error} />
    <nav className="ms-tabs" aria-label="Bereiche des Unterrichts">{tabs.filter((tab) => tab.visible).map((tab) => <Link key={tab.key} className={tab.key === bereich ? "button small primary" : "button small secondary"} href={`/unterricht?bereich=${tab.key}`}><tab.icon size={15} />{tab.label}</Link>)}</nav>
    <div className="top-gap">
      {bereich === "woche" ? await Woche({ programId: program.id, week: query.woche, open: query.termin, canManage: can.people, list: query.ansicht === "liste" }) : null}
      {bereich === "vertraege" ? await Vertraege({ programId: program.id, selected: query.vertrag, preselect: query.schueler, canManage: can.people, seePrices: can.seeTariffs }) : null}
      {bereich === "tarife" ? await Tarife({ programId: program.id, editId: query.tarif, canManage: can.tariffs }) : null}
      {bereich === "ferien" ? await Ferien({ programId: program.id, canManage: can.holidays }) : null}
      {bereich === "kalender" ? await Kalender({ programId: program.id, canManage: can.holidays }) : null}
    </div>
  </main>;
}

// ---------------------------------------------------------------- Wochenplan

const STATUS_TEXT: Record<Lesson["status"], string> = {
  PLANNED: "",
  HOLIDAY: "Frei",
  CANCELLED_TEACHER: "Ausfall (Lehrkraft)",
  CANCELLED_STUDENT: "Abgesagt",
  MOVED_AWAY: "Verlegt",
  MOVED_HERE: "Nachholtermin",
};

async function Woche({ programId, week, open, canManage, list }: { programId: string; week?: string; open?: string; canManage: boolean; list: boolean }) {
  const today = dayKey(new Date());
  const monday = mondayOf(week && isDayKey(week) ? week : today);
  const sunday = addDays(monday, 6);
  const db = getDb();
  const [lessons, calendar, holidays] = await Promise.all([
    loadSchedule(db, programId, monday, sunday),
    // Kalender von Montag 0 Uhr bis Montag der Folgewoche 0 Uhr (Berliner Zeit, großzügig in UTC).
    loadCalendarEvents(db, programId, new Date(`${addDays(monday, -1)}T22:00:00Z`), new Date(`${addDays(monday, 7)}T00:00:00Z`)),
    db.msHoliday.findMany({ where: { programId, startDate: { lte: dateFromKey(sunday) }, endDate: { gte: dateFromKey(monday) } }, orderBy: { startDate: "asc" } }),
  ]);
  const eventsByDay = new Map<string, CalendarEvent[]>();
  for (const event of calendar.events) for (const day of eventDays(event)) eventsByDay.set(day, [...(eventsByDay.get(day) ?? []), event]);
  const holidayOf = (day: string) => holidays.filter((holiday) => dayKey(holiday.startDate) <= day && day <= dayKey(holiday.endDate)).map((holiday) => holiday.name);
  const held = lessons.filter((lesson) => lesson.status === "PLANNED" || lesson.status === "MOVED_HERE");
  const minutes = held.reduce((sum, lesson) => sum + lesson.durationMinutes, 0);
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const self = `/unterricht?woche=${monday}${list ? "&ansicht=liste" : ""}`;
  const viewQuery = list ? "&ansicht=liste" : "";
  const viewToggle = <div className="ms-view-toggle" role="group" aria-label="Ansicht">
    <Link className={list ? "button small secondary" : "button small primary"} href={`/unterricht?woche=${monday}`} aria-current={!list}>Kalender</Link>
    <Link className={list ? "button small primary" : "button small secondary"} href={`/unterricht?woche=${monday}&ansicht=liste`} aria-current={list}>Liste</Link>
  </div>;
  const problemBanner = calendar.problems.length ? <div className="ms-calendar-problem"><span>{calendar.problems.map((problem) => `${problem.name}: ${problem.message}`).join(" ")} Angezeigt werden die zuletzt geladenen Termine.</span>
    <form action={refreshCalendarsAction}><input type="hidden" name="returnTo" value={self} /><SubmitButton className="button small secondary"><RefreshCw size={14} />Erneut versuchen</SubmitButton></form></div> : null;
  const heading = <>
    <div className="panel-heading ms-week-heading">
      <div><CalendarDays size={18} /><h2>Woche vom {shortDate(monday, false)}</h2></div>
      <div className="ms-week-nav">
        {viewToggle}
        <Link className="button small secondary" href={`/unterricht?woche=${addDays(monday, -7)}${viewQuery}`} aria-label="Vorherige Woche"><ChevronLeft size={15} /></Link>
        <Link className="button small secondary" href={`/unterricht?${list ? "ansicht=liste" : ""}`}>Heute</Link>
        <Link className="button small secondary" href={`/unterricht?woche=${addDays(monday, 7)}${viewQuery}`} aria-label="Nächste Woche"><ChevronRight size={15} /></Link>
      </div>
    </div>
    <p className="ms-muted">{held.length} {held.length === 1 ? "Stunde" : "Stunden"}, {Math.floor(minutes / 60)} h {minutes % 60} min Unterricht{calendar.sources ? ` · ${calendar.events.length} ${calendar.events.length === 1 ? "Kalendertermin" : "Kalendertermine"}` : ""}</p>
    {problemBanner}
  </>;

  if (!list) {
    const [contracts, calendars] = await Promise.all([
      canManage ? db.msContract.findMany({ where: { programId, status: "ACTIVE" }, include: { student: true, tariff: true }, orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }] }) : [],
      canManage ? writableCalendars(db, programId) : [],
    ]);
    const minutesOfTime = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const berlinDay = (date: Date) => dayKey(date);
    const lessonItems: WkLesson[] = lessons.map((lesson, index) => ({
      kind: "lesson", id: `l${index}-${lesson.contractId}-${lesson.originalDate}-${lesson.status}`, day: lesson.date,
      start: minutesOfTime(lesson.startTime), end: minutesOfTime(lesson.endTime), title: lesson.studentName,
      detail: [lesson.subjectName, lesson.locationName].filter(Boolean).join(" · ") || null,
      status: lesson.status,
      statusText: [STATUS_TEXT[lesson.status], lesson.holidayName ? `(${lesson.holidayName})` : "", lesson.status === "MOVED_HERE" ? `vom ${shortDate(lesson.originalDate)}` : "", lesson.makeUpRequired ? "wird nachgeholt" : ""].filter(Boolean).join(" "),
      contractId: lesson.contractId, slotId: lesson.slotId, originalDate: lesson.originalDate, studentPersonId: lesson.studentPersonId,
    }));
    const timed: WkEvent[] = [];
    const allDay: WkEvent[] = [];
    calendar.events.forEach((event, index) => {
      const covered = eventDays(event);
      const first = covered[0];
      const last = covered[covered.length - 1];
      const base = {
        kind: "event" as const, allDay: event.allDay, title: event.title, location: event.location, source: event.source,
        sourceId: event.sourceId, href: event.href, occurrence: event.occurrence, recurring: event.recurring,
        date: first, lastDate: last, startTime: event.allDay ? "00:00" : berlinTime(event.start), endTime: event.allDay ? "00:00" : berlinTime(event.end),
      };
      for (const day of covered) {
        if (!days.includes(day)) continue;
        const id = `e${index}-${day}`;
        if (event.allDay) { allDay.push({ ...base, id, day, start: 0, end: 24 * 60 }); continue; }
        const start = berlinDay(event.start) === day ? minutesOfTime(berlinTime(event.start)) : 0;
        const end = berlinDay(event.end) === day ? minutesOfTime(berlinTime(event.end)) : 24 * 60;
        timed.push({ ...base, id, day, start, end: Math.max(end, start + 15) });
      }
    });
    const items = [...lessonItems, ...timed];
    const fromHour = Math.min(8, ...items.map((item) => Math.floor(item.start / 60)));
    const toHour = Math.max(20, ...items.map((item) => Math.ceil(item.end / 60)));
    const wkDays: WkDay[] = days.map((day, index) => ({ key: day, weekday: WEEKDAYS[index].slice(0, 2), label: shortDate(day, false).slice(0, 6), today: day === today, holidays: holidayOf(day) }));
    return <section className="work-panel">
      {heading}
      {/* Nach jedem Speichern neu aufbauen, damit Dialoge geschlossen sind. */}
      <WochenKalender key={randomUUID()} days={wkDays} items={items} allDay={allDay} fromHour={fromHour} toHour={Math.min(24, toHour)} returnTo={self} canManage={canManage}
        contracts={contracts.map((contract) => ({ id: contract.id, label: `${contract.student.lastName}, ${contract.student.firstName} · ${contract.tariff.name}`, duration: contract.tariff.durationMinutes }))}
        calendars={calendars.map((entry) => ({ value: `${entry.sourceId}|${entry.calendar}`, label: calendars.length > 1 && entry.source !== entry.calendar ? `${entry.calendar} (${entry.source})` : entry.calendar }))} />
    </section>;
  }

  return <section className="work-panel">
    {heading}
    {days.map((day) => {
      const ofDay = lessons.filter((lesson) => lesson.date === day);
      const dayEvents = eventsByDay.get(day) ?? [];
      const free = holidayOf(day);
      if (!ofDay.length && !dayEvents.length && !free.length && day > addDays(monday, 4)) return null;
      return <div key={day} className={day === today ? "ms-day ms-today" : "ms-day"}>
        <h3>{WEEKDAYS[days.indexOf(day)]}, {shortDate(day, false)}{free.map((name) => <span key={name} className="ms-holiday-tag">{name}</span>)}</h3>
        {ofDay.length || dayEvents.length ? <ul className="ms-lessons">{[
          ...dayEvents.map((event, index) => ({ at: event.allDay ? "00:00" : berlinTime(event.start), event, index, lesson: null })),
          ...ofDay.map((lesson) => ({ at: lesson.startTime, event: null, index: 0, lesson })),
        ].sort((a, b) => a.at.localeCompare(b.at)).map(({ event, index, lesson }) => {
          if (event) return <li key={`${event.uid}-${event.start.getTime()}-${index}`} className="ms-event">
          <span className="ms-time">{event.allDay ? "ganztägig" : `${berlinTime(event.start)}–${berlinTime(event.end)}`}</span>
          <span className="ms-event-title">{event.title}{event.location ? <small> · {event.location}</small> : null}</span>
          <span className="ms-event-source">{event.source}</span>
        </li>;
          if (!lesson) return null;
          const key = `${lesson.contractId}:${lesson.originalDate}`;
          const off = lesson.status !== "PLANNED" && lesson.status !== "MOVED_HERE";
          return <li key={`${key}:${lesson.status}`} className={off ? "ms-lesson ms-lesson-off" : "ms-lesson"}>
            <span className="ms-time">{lesson.startTime}–{lesson.endTime}</span>
            <span className="ms-who"><Link className="row-link" href={`/roster/${lesson.studentPersonId}`}>{lesson.studentName}</Link>{lesson.subjectName ? <small> · {lesson.subjectName}</small> : null}{lesson.locationName ? <small> · {lesson.locationName}</small> : null}</span>
            <span className="ms-state">{STATUS_TEXT[lesson.status]}{lesson.holidayName ? ` (${lesson.holidayName})` : ""}{lesson.status === "MOVED_HERE" ? ` vom ${shortDate(lesson.originalDate)}` : ""}{lesson.makeUpRequired ? ", wird nachgeholt" : ""}</span>
            {canManage && lesson.status !== "HOLIDAY" ? <span className="ms-actions">
              {lesson.status === "PLANNED" ? <Link className="button small ghost" href={`${self}&termin=${encodeURIComponent(key)}#${encodeURIComponent(key)}`}>Ändern</Link> : null}
              {lesson.status !== "PLANNED" ? <form action={removeExceptionAction}><input type="hidden" name="contractId" value={lesson.contractId} /><input type="hidden" name="date" value={lesson.originalDate} /><input type="hidden" name="returnTo" value={self} /><SubmitButton className="button small ghost">Zurücknehmen</SubmitButton></form> : null}
            </span> : null}
            {open === key && canManage ? <form id={key} action={recordExceptionAction} className="form-grid ms-exception-form">
              <input type="hidden" name="contractId" value={lesson.contractId} /><input type="hidden" name="date" value={lesson.originalDate} /><input type="hidden" name="returnTo" value={self} />
              <Field label="Was ist passiert?"><select name="kind" defaultValue="CANCELLED_STUDENT">{Object.entries(EXCEPTION_KINDS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
              <label className="check-control compact"><input type="checkbox" name="makeUpRequired" /><span>Wird nachgeholt</span></label>
              <Field label="Bei Verlegung: neuer Tag"><input type="date" name="newDate" /></Field>
              <Field label="Neue Uhrzeit"><input type="time" name="newStartTime" defaultValue={lesson.startTime} /></Field>
              <Field label="Notiz" wide><input name="note" placeholder="z. B. krank, Klassenfahrt" /></Field>
              <div className="form-actions field-wide"><Link className="button secondary" href={self}>Abbrechen</Link><SubmitButton>Speichern</SubmitButton></div>
            </form> : null}
          </li>;
        })}</ul> : <p className="ms-muted">{free.length ? "Unterrichtsfrei." : "Kein Unterricht."}</p>}
      </div>;
    })}
  </section>;
}

// ---------------------------------------------------------------- Verträge

async function Vertraege({ programId, selected, preselect, canManage, seePrices }: { programId: string; selected?: string; preselect?: string; canManage: boolean; seePrices: boolean }) {
  const db = getDb();
  const [contracts, students, tariffs, subjects, locations] = await Promise.all([
    db.msContract.findMany({ where: { programId }, include: { student: true, tariff: true, subject: true, location: true, slots: { include: { location: true }, orderBy: [{ validFrom: "asc" }] } }, orderBy: [{ status: "asc" }, { startDate: "desc" }] }),
    db.person.findMany({ where: { programId, studentProfile: { isNot: null }, status: "ACTIVE" }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    db.msTariff.findMany({ where: { programId, active: true }, orderBy: { name: "asc" } }),
    db.msSubject.findMany({ where: { programId, active: true }, orderBy: { name: "asc" } }),
    db.msLocation.findMany({ where: { programId, active: true }, orderBy: { name: "asc" } }),
  ]);
  const today = dayKey(new Date());
  const current = selected ? contracts.find((contract) => contract.id === selected) : undefined;
  const missing = [!students.length && "Schüler (unter „Personen“)", !tariffs.length && "einen Tarif"].filter(Boolean);

  return <section className="work-panel">
    <div className="panel-heading"><div><FileSignature size={18} /><h2>Unterrichtsverträge</h2></div>
      {canManage && !missing.length ? <details className="popover wide" open={Boolean(preselect)}><summary className="button small primary"><Plus size={15} />Neu</summary>
        <form action={createContractAction} className="popover-panel form-grid"><h3>Neuer Unterrichtsvertrag</h3>
          <Field label="Schüler" wide><select name="studentPersonId" required defaultValue={students.some((person) => person.id === preselect) ? preselect : ""}>{[<option key="" value="" disabled>Bitte wählen</option>, ...students.map((person) => <option key={person.id} value={person.id}>{person.lastName}, {person.firstName}</option>)]}</select></Field>
          <Field label="Tarif" wide><select name="tariffId" required defaultValue="">{[<option key="" value="" disabled>Bitte wählen</option>, ...tariffs.map((tariff) => <option key={tariff.id} value={tariff.id}>{tariff.name} ({formatCents(tariff.priceCents)} {label(BILLING_MODES, tariff.billingMode).toLowerCase()})</option>)]}</select></Field>
          <ContractRefs subjects={subjects} locations={locations} />
          <Field label="Beginn"><input type="date" name="startDate" required defaultValue={today} /></Field>
          <Field label="Kündigungsfrist (Wochen)"><input name="noticeWeeks" inputMode="numeric" defaultValue="6" /></Field>
          <Field label="Abweichender Preis (€)" hint="Leer lassen für den Tarifpreis"><input name="priceOverride" inputMode="decimal" /></Field>
          <h4 className="field-wide">Fester Termin (optional)</h4>
          <SlotFields />
          <Field label="Notizen" wide><textarea name="notes" rows={2} /></Field>
          <div className="form-actions field-wide"><SubmitButton>Anlegen</SubmitButton></div>
        </form>
      </details> : null}
    </div>
    {canManage && missing.length ? <p className="ms-muted">Für einen Vertrag fehlt noch {missing.join(" und ")}.</p> : null}

    {current ? <div className="work-panel top-gap">
      <h3>{current.student.firstName} {current.student.lastName}: {current.tariff.name}</h3>
      <p className="ms-muted">
        Seit {shortDate(dayKey(current.startDate), false)}{current.endDate ? `, endet ${shortDate(dayKey(current.endDate), false)}` : ""}
        {seePrices ? ` · ${formatCents(current.priceCentsOverride ?? current.tariff.priceCents)} ${label(BILLING_MODES, current.tariff.billingMode).toLowerCase()}` : ""}
        {current.status === "ACTIVE" && !current.endDate ? ` · Kündigung heute frühestens zum ${shortDate(earliestEndDate(today, current.noticeWeeks), false)}` : ""}
      </p>
      <h4>Feste Termine</h4>
      {current.slots.length ? <ul className="ms-lessons">{current.slots.map((slot) => {
        const running = !slot.validUntil || dayKey(slot.validUntil) >= today;
        return <li key={slot.id} className={running ? "ms-lesson" : "ms-lesson ms-lesson-off"}>
          <span className="ms-time">{WEEKDAYS[slot.weekday - 1]} {slot.startTime}</span>
          <span className="ms-who">{slot.durationMinutes} min{slot.location ? ` · ${slot.location.name}` : ""}</span>
          <span className="ms-state">ab {shortDate(dayKey(slot.validFrom), false)}{slot.validUntil ? ` bis ${shortDate(dayKey(slot.validUntil), false)}` : ""}</span>
          {canManage && running && current.status !== "ENDED" ? <form action={endSlotAction} className="ms-actions inline-form"><input type="hidden" name="contractId" value={current.id} /><input type="hidden" name="slotId" value={slot.id} /><input type="date" name="lastDate" defaultValue={today} aria-label="Letzter Termin" /><SubmitButton className="button small ghost">Beenden</SubmitButton></form> : null}
        </li>;
      })}</ul> : <p className="ms-muted">Noch kein fester Termin.</p>}
      {canManage && current.status !== "ENDED" ? <>
        <details className="top-gap"><summary className="button small secondary">Termin hinzufügen oder ändern</summary>
          <form action={addSlotAction} className="form-grid top-gap"><input type="hidden" name="contractId" value={current.id} />
            <SlotFields defaultDuration={current.tariff.durationMinutes} locations={locations} />
            <Field label="Gilt ab"><input type="date" name="validFrom" defaultValue={today} /></Field>
            <label className="check-control compact"><input type="checkbox" name="replaceExisting" defaultChecked={current.slots.length > 0} /><span>Ersetzt die bisherigen Termine</span></label>
            <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
          </form>
        </details>
        <details className="top-gap"><summary className="button small secondary">Vertrag bearbeiten</summary>
          <form action={updateContractAction} className="form-grid top-gap"><input type="hidden" name="id" value={current.id} />
            <Field label="Tarif" wide><select name="tariffId" defaultValue={current.tariffId}>{[current.tariff, ...tariffs.filter((tariff) => tariff.id !== current.tariffId)].map((tariff) => <option key={tariff.id} value={tariff.id}>{tariff.name}</option>)}</select></Field>
            <ContractRefs subjects={subjects} locations={locations} subjectId={current.subjectId} locationId={current.locationId} />
            <Field label="Kündigungsfrist (Wochen)"><input name="noticeWeeks" inputMode="numeric" defaultValue={current.noticeWeeks} /></Field>
            <Field label="Abweichender Preis (€)"><input name="priceOverride" inputMode="decimal" defaultValue={current.priceCentsOverride !== null ? (current.priceCentsOverride / 100).toFixed(2).replace(".", ",") : ""} /></Field>
            <Field label="Status"><select name="status" defaultValue={current.status}><option value="ACTIVE">Aktiv</option><option value="PAUSED">Pausiert</option></select></Field>
            <Field label="Notizen" wide><textarea name="notes" rows={2} defaultValue={current.notes ?? ""} /></Field>
            <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
          </form>
        </details>
        <details className="top-gap"><summary className="button small secondary">Vertrag beenden</summary>
          <form action={endContractAction} className="inline-form top-gap"><input type="hidden" name="id" value={current.id} />
            <label className="field"><span>Letzter Unterrichtstag</span><input type="date" name="endDate" required defaultValue={earliestEndDate(today, current.noticeWeeks)} /></label>
            <SubmitButton className="button small primary">Beenden</SubmitButton>
          </form>
        </details>
      </> : null}
      <p className="top-gap"><Link className="button small secondary" href="/unterricht?bereich=vertraege">Schließen</Link></p>
    </div> : null}

    {contracts.length ? <div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Schüler</th><th>Tarif</th><th>Termin</th><th>Beginn</th><th>Status</th></tr></thead><tbody>
      {contracts.map((contract) => {
        const slot = contract.slots.find((candidate) => !candidate.validUntil || dayKey(candidate.validUntil) >= today);
        return <tr key={contract.id}>
          <td><Link className="row-link" href={`/unterricht?bereich=vertraege&vertrag=${contract.id}`}>{contract.student.lastName}, {contract.student.firstName}</Link>{contract.subject ? <small> · {contract.subject.name}</small> : null}</td>
          <td>{contract.tariff.name}</td>
          <td>{slot ? `${WEEKDAYS[slot.weekday - 1].slice(0, 2)} ${slot.startTime}` : "–"}</td>
          <td>{shortDate(dayKey(contract.startDate), false)}</td>
          <td>{contract.status === "ENDED" ? "Beendet" : contract.status === "PAUSED" ? "Pausiert" : contract.endDate ? `Gekündigt zum ${shortDate(dayKey(contract.endDate), false)}` : "Aktiv"}</td>
        </tr>;
      })}
    </tbody></table></div> : <div className="panel-empty">Noch keine Unterrichtsverträge.</div>}
  </section>;
}

function ContractRefs({ subjects, locations, subjectId, locationId }: { subjects: Array<{ id: string; name: string }>; locations: Array<{ id: string; name: string }>; subjectId?: string | null; locationId?: string | null }) {
  return <>
    <Field label="Fach"><select name="subjectId" defaultValue={subjectId ?? ""}><option value="">Wie im Tarif</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
    <Field label="Unterrichtsort"><select name="locationId" defaultValue={locationId ?? ""}><option value="">Nicht festgelegt</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></Field>
  </>;
}

function SlotFields({ defaultDuration, locations }: { defaultDuration?: number; locations?: Array<{ id: string; name: string }> }) {
  return <>
    <Field label="Wochentag"><select name="weekday" defaultValue=""><option value="">–</option>{WEEKDAYS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select></Field>
    <Field label="Uhrzeit"><input type="time" name="startTime" step={300} /></Field>
    <Field label="Dauer (Minuten)" hint={defaultDuration ? undefined : "Leer lassen für die Dauer aus dem Tarif"}><input name="durationMinutes" inputMode="numeric" defaultValue={defaultDuration ?? ""} /></Field>
    {locations ? <Field label="Ort für diesen Termin"><select name="locationId" defaultValue=""><option value="">Wie im Vertrag</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></Field> : null}
  </>;
}

// ---------------------------------------------------------------- Tarife

type TariffRow = { id: string; name: string; subjectId: string | null; kind: string; durationMinutes: number; billingMode: string; priceCents: number; taxRule: string; notes: string | null; active: boolean };

function TariffFields({ tariff, subjects }: { tariff?: TariffRow; subjects: Array<{ id: string; name: string }> }) {
  return <>
    <Field label="Bezeichnung" wide><input name="name" required defaultValue={tariff?.name} placeholder="z. B. Klavier Einzel 45 Minuten" /></Field>
    <Field label="Unterrichtsart"><select name="kind" defaultValue={tariff?.kind ?? "SINGLE"}>{Object.entries(TARIFF_KINDS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
    <Field label="Fach"><select name="subjectId" defaultValue={tariff?.subjectId ?? ""}><option value="">Alle Fächer</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
    <Field label="Dauer (Minuten)"><input name="durationMinutes" inputMode="numeric" defaultValue={tariff?.durationMinutes ?? 45} /></Field>
    <Field label="Abrechnung"><select name="billingMode" defaultValue={tariff?.billingMode ?? "MONTHLY"}>{Object.entries(BILLING_MODES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
    <Field label="Preis (€)"><input name="price" required inputMode="decimal" defaultValue={tariff ? (tariff.priceCents / 100).toFixed(2).replace(".", ",") : ""} placeholder="z. B. 85,00" /></Field>
    <Field label="Umsatzsteuer" hint="Unterricht ist in der Regel nach § 4 Nr. 21 befreit"><select name="taxRule" defaultValue={tariff?.taxRule ?? "EXEMPT_4_21"}>{Object.entries(TAX_RULES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
    <Field label="Hinweise" wide><textarea name="notes" rows={2} defaultValue={tariff?.notes ?? ""} /></Field>
    {tariff ? <><input type="hidden" name="activePresent" value="1" /><label className="check-control compact"><input type="checkbox" name="active" defaultChecked={tariff.active} /><span>Aktiv</span></label></> : null}
  </>;
}

async function Tarife({ programId, editId, canManage }: { programId: string; editId?: string; canManage: boolean }) {
  const db = getDb();
  const [tariffs, subjects] = await Promise.all([
    db.msTariff.findMany({ where: { programId }, include: { subject: true, _count: { select: { contracts: true } } }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    db.msSubject.findMany({ where: { programId, active: true }, orderBy: { name: "asc" } }),
  ]);
  const editing = editId ? tariffs.find((tariff) => tariff.id === editId) : undefined;
  return <section className="work-panel">
    <div className="panel-heading"><div><Tags size={18} /><h2>Tarife</h2></div>
      {canManage ? <details className="popover wide"><summary className="button small primary"><Plus size={15} />Neu</summary>
        <form action={createTariffAction} className="popover-panel form-grid"><h3>Neuer Tarif</h3><TariffFields subjects={subjects} /><div className="form-actions field-wide"><SubmitButton>Anlegen</SubmitButton></div></form>
      </details> : null}
    </div>
    {editing && canManage ? <form action={updateTariffAction} className="form-grid work-panel top-gap">
      <h3 className="field-wide">„{editing.name}“ bearbeiten</h3><input type="hidden" name="id" value={editing.id} />
      <TariffFields tariff={editing} subjects={subjects} />
      <p className="ms-muted field-wide">Preisänderungen gelten für alle Verträge mit diesem Tarif ohne abweichenden Preis.</p>
      <div className="form-actions field-wide"><Link className="button secondary" href="/unterricht?bereich=tarife">Schließen</Link><SubmitButton>Speichern</SubmitButton></div>
    </form> : null}
    {tariffs.length ? <div className="data-table-wrap top-gap"><table className="data-table"><thead><tr><th>Tarif</th><th>Art</th><th>Dauer</th><th>Preis</th><th>Steuer</th><th>Verträge</th></tr></thead><tbody>
      {tariffs.map((tariff) => <tr key={tariff.id}>
        <td>{canManage ? <Link className="row-link" href={`/unterricht?bereich=tarife&tarif=${tariff.id}`}>{tariff.name}</Link> : tariff.name}{tariff.subject ? <small> · {tariff.subject.name}</small> : null}{tariff.active ? null : <small> · inaktiv</small>}</td>
        <td>{label(TARIFF_KINDS, tariff.kind)}</td>
        <td>{tariff.durationMinutes} min</td>
        <td>{formatCents(tariff.priceCents)} {label(BILLING_MODES, tariff.billingMode).toLowerCase()}</td>
        <td>{tariff.taxRule === "EXEMPT_4_21" ? "§ 4 Nr. 21" : "§ 19"}</td>
        <td>{tariff._count.contracts}</td>
      </tr>)}
    </tbody></table></div> : <div className="panel-empty">Noch keine Tarife. Zum Beispiel „Einzelunterricht 45 Minuten, 85 € monatlich“.</div>}
  </section>;
}

// ---------------------------------------------------------------- Ferien

async function Ferien({ programId, canManage }: { programId: string; canManage: boolean }) {
  const holidays = await getDb().msHoliday.findMany({ where: { programId }, orderBy: { startDate: "desc" } });
  const today = dayKey(new Date());
  return <section className="work-panel">
    <div className="panel-heading"><div><CalendarOff size={18} /><h2>Ferien und freie Tage</h2></div></div>
    <p className="ms-muted">In diesen Zeiträumen fällt der feste Unterricht automatisch aus.</p>
    {canManage ? <form action={importHolidaysThueringenAction} className="inline-form top-gap">
      <select name="year" defaultValue={String(FERIEN_JAHRE.find((year) => year >= Number(today.slice(0, 4))) ?? FERIEN_JAHRE[0])} aria-label="Jahr">{FERIEN_JAHRE.map((year) => <option key={year} value={year}>{year}</option>)}</select>
      <SubmitButton className="button small secondary">Schulferien und Feiertage Thüringen übernehmen</SubmitButton>
    </form> : null}
    {canManage ? <form action={createHolidayAction} className="form-grid top-gap">
      <Field label="Bezeichnung"><input name="name" required placeholder="z. B. Sommerferien" /></Field>
      <Field label="Art"><select name="kind" defaultValue="SCHOOL_HOLIDAY">{Object.entries(HOLIDAY_KINDS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
      <Field label="Von"><input type="date" name="startDate" required /></Field>
      <Field label="Bis" hint="Leer lassen bei einem einzelnen Tag"><input type="date" name="endDate" /></Field>
      <div className="form-actions field-wide"><SubmitButton>Eintragen</SubmitButton></div>
    </form> : null}
    {holidays.length ? <ul className="ms-lessons top-gap">{holidays.map((holiday) => {
      const start = dayKey(holiday.startDate);
      const end = dayKey(holiday.endDate);
      return <li key={holiday.id} className={end < today ? "ms-lesson ms-lesson-off" : "ms-lesson"}>
        <span className="ms-time">{start === end ? shortDate(start, false) : `${shortDate(start, false)} – ${shortDate(end, false)}`}</span>
        <span className="ms-who">{holiday.name}</span>
        <span className="ms-state">{label(HOLIDAY_KINDS, holiday.kind)}</span>
        {canManage ? <form action={deleteHolidayAction} className="ms-actions"><input type="hidden" name="id" value={holiday.id} /><SubmitButton className="button small ghost">Entfernen</SubmitButton></form> : null}
      </li>;
    })}</ul> : <div className="panel-empty">Noch keine Ferien eingetragen.</div>}
  </section>;
}

// ---------------------------------------------------------------- Kalender

function fetchedText(date: Date | null) {
  if (!date) return "noch nicht geladen";
  return `zuletzt geladen ${new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date)} Uhr`;
}

async function Kalender({ programId, canManage }: { programId: string; canManage: boolean }) {
  const sources = await getDb().msCalendarSource.findMany({ where: { programId }, orderBy: { createdAt: "asc" } });
  return <section className="work-panel">
    <div className="panel-heading"><div><CalendarSync size={18} /><h2>Eingebundene Kalender</h2></div>
      {sources.length ? <form action={refreshCalendarsAction}><input type="hidden" name="returnTo" value="/unterricht?bereich=kalender" /><SubmitButton className="button small secondary"><RefreshCw size={14} />Jetzt aktualisieren</SubmitButton></form> : null}
    </div>
    <p className="ms-muted">Termine aus deinen Kalendern erscheinen im Wochenplan neben dem Unterricht. Was du dort änderst, wird direkt im Kalender gespeichert. Aktualisiert wird beim Öffnen des Wochenplans.</p>
    {sources.length ? <ul className="ms-calendar-sources top-gap">{sources.map((source) => <li key={source.id} className={source.active ? "ms-calendar-source" : "ms-calendar-source ms-lesson-off"}>
      <span className="ms-calendar-source-main"><strong>{source.name}</strong><small>{source.kind === "ICLOUD" ? `iCloud · ${source.username} · Kalender: ${source.calendarNames}` : source.kind === "MAC" ? `Kalender-App auf diesem Mac · Kalender: ${source.calendarNames}` : "Kalender-Link"}</small>
        <small className={source.lastError ? "ms-warning" : undefined}>{source.lastError ?? fetchedText(source.fetchedAt)}</small></span>
      {canManage ? <span className="ms-actions"><details className="popover wide"><summary className="button small ghost">Bearbeiten</summary>
        <form action={saveCalendarSourceAction} className="popover-panel form-grid"><h3>Kalender bearbeiten</h3><input type="hidden" name="id" value={source.id} /><input type="hidden" name="kind" value={source.kind} />
          <CalendarFields kind={source.kind} source={source} />
          <input type="hidden" name="activePresent" value="1" /><label className="check-control compact field-wide"><input type="checkbox" name="active" defaultChecked={source.active} /><span>Im Wochenplan anzeigen</span></label>
          <div className="form-actions field-wide"><button type="submit" formAction={deleteCalendarSourceAction} className="button ghost">Entfernen</button><SubmitButton>Speichern</SubmitButton></div>
        </form></details></span> : null}
    </li>)}</ul> : <div className="panel-empty">Noch kein Kalender eingebunden.</div>}

    {canManage ? <div className="ms-calendar-add top-gap">
      <details className="ms-calendar-card" open={!sources.length}><summary><strong>Kalender-App auf diesem Mac verbinden</strong><span>ohne Passwort, empfohlen</span></summary>
        <p className="ms-muted">Trag ein, welche Kalender im Wochenplan erscheinen sollen, so wie sie in der Kalender-App heißen. Mehrere mit Komma trennen. Beim ersten Mal fragt der Mac, ob „Musikschule Kalender“ zugreifen darf: „Erlauben“ bzw. „Vollen Zugriff erlauben“ anklicken.</p>
        <form action={saveCalendarSourceAction} className="form-grid top-gap"><input type="hidden" name="kind" value="MAC" /><CalendarFields kind="MAC" />
          <div className="form-actions field-wide"><SubmitButton>Verbinden</SubmitButton></div></form>
        <p className="ms-muted">Gelesen und geändert werden nur die genannten Kalender. Die Termine bleiben auf diesem Mac.</p>
      </details>
      <details className="ms-calendar-card"><summary><strong>iCloud-Kalender verbinden</strong><span>mit app-spezifischem Passwort</span></summary>
        <ol className="ms-steps">
          <li>Auf <a href="https://account.apple.com" target="_blank" rel="noreferrer">account.apple.com</a> anmelden → „Anmelden und Sicherheit“ → „App-spezifische Passwörter“ → „+“, Name z. B. „Musikschule“.</li>
          <li>Das angezeigte Passwort (Form xxxx-xxxx-xxxx-xxxx) unten eintragen. Dein normales Apple-Passwort wird nicht gebraucht.</li>
          <li>Kalendernamen so eintragen, wie sie in der Kalender-App heißen. Mehrere mit Komma trennen, z. B. „Musikschule, Ferien“.</li>
        </ol>
        <form action={saveCalendarSourceAction} className="form-grid top-gap"><input type="hidden" name="kind" value="ICLOUD" /><CalendarFields kind="ICLOUD" />
          <div className="form-actions field-wide"><SubmitButton>Verbinden</SubmitButton></div></form>
        <p className="ms-muted">Die Zugangsdaten bleiben in der Datenbank auf diesem Mac und werden nur verschlüsselt an iCloud (caldav.icloud.com) gesendet. Du kannst das Passwort jederzeit bei Apple widerrufen.</p>
      </details>
      <details className="ms-calendar-card"><summary><strong>Kalender-Link (iCal) einbinden</strong><span>z. B. Google „Privatadresse im iCal-Format“</span></summary>
        <form action={saveCalendarSourceAction} className="form-grid top-gap"><input type="hidden" name="kind" value="ICS" /><CalendarFields kind="ICS" />
          <div className="form-actions field-wide"><SubmitButton>Einbinden</SubmitButton></div></form>
        <p className="ms-muted">Achtung: Ein öffentlicher iCloud-Link macht den Kalender für jeden mit dem Link lesbar. Für Kalender mit Schülernamen lieber „iCloud-Kalender verbinden“ nutzen.</p>
      </details>
    </div> : null}
  </section>;
}

function CalendarFields({ kind, source }: { kind: string; source?: { name: string; username: string | null; calendarNames: string; icsUrl: string | null } }) {
  if (kind === "MAC") return <>
    <Field label="Bezeichnung"><input name="name" defaultValue={source?.name ?? "Mac-Kalender"} /></Field>
    <Field label="Kalender (Name in der Kalender-App)"><input name="calendarNames" required defaultValue={source?.calendarNames ?? "Musikschule"} /></Field>
  </>;
  if (kind === "ICLOUD") return <>
    <Field label="Bezeichnung"><input name="name" defaultValue={source?.name ?? "iCloud"} /></Field>
    <Field label="Kalender (Name in der Kalender-App)"><input name="calendarNames" required defaultValue={source?.calendarNames ?? "Musikschule"} /></Field>
    <Field label="Apple-ID (E-Mail)"><input name="username" type="email" required autoComplete="off" defaultValue={source?.username ?? ""} /></Field>
    <Field label="App-spezifisches Passwort" hint={source ? "Leer lassen, um es zu behalten" : undefined}><input name="secret" type="password" autoComplete="new-password" required={!source} placeholder="xxxx-xxxx-xxxx-xxxx" /></Field>
  </>;
  return <>
    <Field label="Bezeichnung"><input name="name" defaultValue={source?.name ?? "Kalender"} /></Field>
    <Field label="Kalender-Link" wide><input name="icsUrl" required inputMode="url" defaultValue={source?.icsUrl ?? ""} placeholder="https://… oder webcal://…" /></Field>
  </>;
}
