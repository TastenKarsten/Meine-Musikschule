"use client";
// Musikschule: Wochenplan als Kalender. Tage als Spalten, Uhrzeit als Achse. Stunden und Kalendertermine
// lassen sich anklicken und bearbeiten, mit der Maus ziehen oder auf iPhone/iPad nach kurzem Halten verschieben.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CalendarPlus, GraduationCap, Repeat, X } from "lucide-react";
import { Field } from "@/components/field";
import { SubmitButton } from "@/components/submit-button";
import { addSlotOnDayAction, moveLessonAction, recordExceptionAction, removeExceptionAction } from "@/musikschule/unterricht-actions";
import { deleteCalendarEventAction, saveCalendarEventAction } from "@/musikschule/kalender-actions";

export type WkDay = { key: string; weekday: string; label: string; today: boolean; holidays: string[] };

export type WkLesson = {
  kind: "lesson";
  id: string;
  day: string;
  start: number;
  end: number;
  title: string;
  detail: string | null;
  status: "PLANNED" | "HOLIDAY" | "CANCELLED_TEACHER" | "CANCELLED_STUDENT" | "MOVED_AWAY" | "MOVED_HERE";
  statusText: string;
  contractId: string;
  slotId: string;
  originalDate: string;
  studentPersonId: string;
};

export type WkEvent = {
  kind: "event";
  id: string;
  /** Tag dieses Abschnitts (mehrtägige Termine erscheinen an jedem Tag). */
  day: string;
  start: number;
  end: number;
  allDay: boolean;
  title: string;
  location: string | null;
  source: string;
  sourceId: string | null;
  href: string | null;
  occurrence: string | null;
  recurring: boolean;
  /** Tatsächlicher Beginn und Ende in Berliner Ortszeit (für das Bearbeiten). */
  date: string;
  lastDate: string;
  startTime: string;
  endTime: string;
};

type Item = WkLesson | WkEvent;

type Props = {
  days: WkDay[];
  items: Item[];
  allDay: WkEvent[];
  fromHour: number;
  toHour: number;
  returnTo: string;
  canManage: boolean;
  contracts: Array<{ id: string; label: string; duration: number }>;
  calendars: Array<{ value: string; label: string }>;
};

type Dialog =
  | { type: "lesson"; item: WkLesson; date?: string; time?: string }
  | { type: "event"; item: WkEvent; date?: string; startTime?: string; endTime?: string }
  | { type: "new"; date: string; time: string };

type Drag = { item: Item; pointerId: number; touch: boolean; x: number; y: number; offset: number; started: boolean; locked: boolean; dayIndex: number; start: number };

const PX_PER_MIN = 1;
const SNAP = 5;

const pad = (value: number) => String(value).padStart(2, "0");
const timeText = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const isOff = (lesson: WkLesson) => lesson.status !== "PLANNED" && lesson.status !== "MOVED_HERE";
const movable = (item: Item) => item.kind === "lesson" ? !isOff(item) : Boolean(item.href);

function shortDay(key: string) {
  return new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(`${key}T12:00:00Z`));
}

/** Überschneidende Einträge eines Tages nebeneinander legen. */
function lanes(items: Item[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = new Map<string, { lane: number; lanes: number }>();
  let cluster: Array<{ id: string; lane: number }> = [];
  let clusterEnd = -1;
  let ends: number[] = [];
  const close = () => {
    const count = Math.max(1, ends.length);
    for (const entry of cluster) result.set(entry.id, { lane: entry.lane, lanes: count });
    cluster = [];
    ends = [];
  };
  for (const item of sorted) {
    if (item.start >= clusterEnd) close();
    let lane = ends.findIndex((end) => end <= item.start);
    if (lane < 0) { lane = ends.length; ends.push(item.end); } else ends[lane] = item.end;
    cluster.push({ id: item.id, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  close();
  return result;
}

export function WochenKalender({ days, items, allDay, fromHour, toHour, returnTo, canManage, contracts, calendars }: Props) {
  const top = fromHour * 60;
  const height = (toHour - fromHour) * 60 * PX_PER_MIN;
  const columns = useRef<Array<HTMLDivElement | null>>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const quickRef = useRef<HTMLFormElement>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const holdTimer = useRef<number | null>(null);
  // Nach dem Loslassen feuert der Browser einen Klick auf die Spalte; der soll keinen „Neu“-Dialog öffnen.
  const suppressClick = useRef(false);
  const [quick, setQuick] = useState<{ item: WkEvent; date: string; startTime: string; endTime: string } | null>(null);
  const [now, setNow] = useState<{ day: string; minutes: number } | null>(null);

  const layout = useMemo(() => {
    const byDay = new Map<string, Map<string, { lane: number; lanes: number }>>();
    for (const day of days) byDay.set(day.key, lanes(items.filter((item) => item.day === day.key)));
    return byDay;
  }, [days, items]);

  useEffect(() => {
    const tick = () => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((part) => [part.type, part.value]));
      setNow({ day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) });
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Beim Öffnen: heutigen Tag nach links holen (iPhone) und zur ersten Stunde des Tages scrollen.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const todayIndex = days.findIndex((day) => day.today);
    const column = columns.current[Math.max(0, todayIndex)];
    const axis = columns.current[0]?.offsetLeft ?? 60;
    if (todayIndex > 0 && column && box.scrollWidth > box.clientWidth) box.scrollLeft = column.offsetLeft - axis;
    const first = Math.min(...items.map((item) => item.start));
    if (Number.isFinite(first) && (first - top) * PX_PER_MIN > box.clientHeight - 160) box.scrollTop = (first - top - 30) * PX_PER_MIN;
  }, [days, items, top]);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (dialog && !element.open) element.showModal();
    if (!dialog && element.open) element.close();
  }, [dialog]);

  useEffect(() => {
    if (quick) quickRef.current?.requestSubmit();
  }, [quick]);

  const position = useCallback((x: number, y: number, offset: number) => {
    let dayIndex = 0;
    columns.current.forEach((column, index) => {
      const rect = column?.getBoundingClientRect();
      if (rect && x >= rect.left) dayIndex = index;
    });
    const rect = columns.current[dayIndex]?.getBoundingClientRect();
    const raw = rect ? (y - rect.top) / PX_PER_MIN + top - offset : top;
    return { dayIndex, start: Math.round(raw / SNAP) * SNAP };
  }, [top]);

  const finish = useCallback((state: Drag) => {
    const item = state.item;
    const day = days[state.dayIndex]?.key ?? item.day;
    const duration = item.end - item.start;
    const start = Math.max(0, Math.min(24 * 60 - duration, state.start));
    if (day === item.day && start === item.start) return;
    if (item.kind === "lesson") {
      setDialog({ type: "lesson", item, date: day, time: timeText(start) });
    } else if (item.recurring) {
      setDialog({ type: "event", item, date: day, startTime: timeText(start), endTime: timeText(start + duration) });
    } else {
      setQuick({ item, date: day, startTime: timeText(start), endTime: timeText(start + duration) });
    }
  }, [days]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const state = dragRef.current;
      if (!state || event.pointerId !== state.pointerId || state.locked) return;
      const distance = Math.hypot(event.clientX - state.x, event.clientY - state.y);
      if (!state.started) {
        if (state.touch) {
          // Auf dem iPhone/iPad erst nach kurzem Halten ziehen; vorher scrollt die Seite.
          if (distance > 8) { if (holdTimer.current) window.clearTimeout(holdTimer.current); dragRef.current = null; }
          return;
        }
        if (distance < 4) return;
        state.started = true;
      }
      const next = { ...state, ...position(event.clientX, event.clientY, state.offset) };
      dragRef.current = next;
      setDrag(next);
    };
    const up = (event: PointerEvent) => {
      const state = dragRef.current;
      if (holdTimer.current) window.clearTimeout(holdTimer.current);
      if (!state || event.pointerId !== state.pointerId) return;
      dragRef.current = null;
      setDrag(null);
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 0);
      if (state.started) finish(state);
      else open(state.item);
    };
    const cancel = () => {
      if (holdTimer.current) window.clearTimeout(holdTimer.current);
      dragRef.current = null;
      setDrag(null);
    };
    const touchMove = (event: TouchEvent) => { if (dragRef.current?.started) event.preventDefault(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", touchMove);
    };
  }, [finish, position]);

  function open(item: Item) {
    setDialog(item.kind === "lesson" ? { type: "lesson", item } : { type: "event", item });
  }

  function down(event: ReactPointerEvent, item: Item) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const state: Drag = {
      item, pointerId: event.pointerId, touch: event.pointerType === "touch", x: event.clientX, y: event.clientY,
      offset: (event.clientY - rect.top) / PX_PER_MIN, started: false, locked: !canManage || !movable(item), dayIndex: Math.max(0, days.findIndex((day) => day.key === item.day)), start: item.start,
    };
    dragRef.current = state;
    // Nur ansehen: Antippen öffnet die Angaben, Ziehen ist aus.
    if (state.touch && !state.locked) {
      holdTimer.current = window.setTimeout(() => {
        if (dragRef.current !== state) return;
        state.started = true;
        navigator.vibrate?.(15);
        setDrag({ ...state });
      }, 350);
    }
  }

  function clickEmpty(event: React.MouseEvent<HTMLDivElement>, day: string) {
    if (!canManage || event.target !== event.currentTarget || suppressClick.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const minutes = Math.floor(((event.clientY - rect.top) / PX_PER_MIN + top) / 15) * 15;
    setDialog({ type: "new", date: day, time: timeText(Math.min(minutes, 23 * 60)) });
  }

  const hours = Array.from({ length: toHour - fromHour }, (_, index) => fromHour + index);

  return <div className="wk">
    <div className="wk-scroll" ref={scroller}>
      <div className="wk-grid" style={{ gridTemplateColumns: `var(--wk-axis, 60px) repeat(${days.length}, minmax(var(--wk-col, 112px), 1fr))` }}>
        <div className="wk-corner" />
        {days.map((day) => <div key={day.key} className={day.today ? "wk-dayhead wk-today" : "wk-dayhead"}>
          <strong>{day.weekday}</strong><span>{day.label}</span>
        </div>)}

        <div className="wk-allday-label">ganztägig</div>
        {days.map((day) => <div key={day.key} className="wk-allday">
          {day.holidays.map((name) => <span key={name} className="ms-holiday-tag">{name}</span>)}
          {allDay.filter((event) => event.day === day.key).map((event) => <button key={event.id} type="button" className="wk-chip" onClick={() => open(event)}>{event.title}</button>)}
        </div>)}

        <div className="wk-axis" style={{ height }}>
          {hours.map((hour) => <span key={hour} style={{ top: (hour * 60 - top) * PX_PER_MIN }}>{pad(hour)}:00</span>)}
        </div>
        {days.map((day, dayIndex) => {
          const dayLayout = layout.get(day.key);
          return <div key={day.key} ref={(element) => { columns.current[dayIndex] = element; }} className={day.holidays.length ? "wk-col wk-free" : "wk-col"} style={{ height }}
            onClick={(event) => clickEmpty(event, day.key)} title={canManage ? "Klicken, um hier etwas einzutragen" : undefined}>
            {hours.map((hour) => <i key={hour} className="wk-line" style={{ top: (hour * 60 - top) * PX_PER_MIN }} />)}
            {now && now.day === day.key && now.minutes >= top && now.minutes <= toHour * 60 ? <i className="wk-now" style={{ top: (now.minutes - top) * PX_PER_MIN }} /> : null}
            {items.filter((item) => item.day === day.key).map((item) => {
              const place = dayLayout?.get(item.id) ?? { lane: 0, lanes: 1 };
              const dragging = drag?.started && drag.item.id === item.id;
              const classes = ["wk-item", item.kind === "lesson" ? "wk-lesson" : "wk-event", item.kind === "lesson" && isOff(item) ? "wk-off" : "", item.kind === "event" && !item.href ? "wk-readonly" : "", dragging ? "wk-dragging" : "", canManage && movable(item) ? "wk-movable" : ""].filter(Boolean).join(" ");
              const startShown = Math.max(item.start, top);
              return <div key={item.id} role="button" tabIndex={0} className={classes}
                style={{ top: (startShown - top) * PX_PER_MIN, height: Math.max(22, (Math.min(item.end, toHour * 60) - startShown) * PX_PER_MIN - 2), left: `calc(${(place.lane / place.lanes) * 100}% + 2px)`, width: `calc(${100 / place.lanes}% - 4px)` }}
                onPointerDown={(event) => down(event, item)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(item); } }}
                aria-label={`${timeText(item.start)} bis ${timeText(item.end)}: ${item.title}`}>
                <span className="wk-time">{timeText(item.start)}–{timeText(item.end)}{item.kind === "event" && item.recurring ? <Repeat size={11} aria-label="wiederholt sich" /> : null}</span>
                <strong>{item.title}</strong>
                {item.kind === "lesson" ? <small>{item.statusText || item.detail}</small> : item.location ? <small>{item.location}</small> : null}
              </div>;
            })}
            {drag?.started && days[drag.dayIndex]?.key === day.key ? <div className={`wk-item wk-ghost ${drag.item.kind === "lesson" ? "wk-lesson" : "wk-event"}`}
              style={{ top: (drag.start - top) * PX_PER_MIN, height: Math.max(22, (drag.item.end - drag.item.start) * PX_PER_MIN - 2), left: 2, right: 2 }}>
              <span className="wk-time">{timeText(drag.start)}–{timeText(drag.start + drag.item.end - drag.item.start)}</span><strong>{drag.item.title}</strong>
            </div> : null}
          </div>;
        })}
      </div>
    </div>
    <p className="ms-muted wk-hint">{canManage ? "Zum Verschieben ziehen (auf iPhone und iPad kurz halten, dann ziehen). Antippen zum Bearbeiten, in eine freie Stelle tippen zum Eintragen." : "Antippen für Einzelheiten."}</p>

    {quick ? <form ref={quickRef} action={saveCalendarEventAction} hidden>
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="sourceId" value={quick.item.sourceId ?? ""} />
      <input type="hidden" name="href" value={quick.item.href ?? ""} />
      <input type="hidden" name="title" value={quick.item.title} />
      <input type="hidden" name="location" value={quick.item.location ?? ""} />
      <input type="hidden" name="date" value={quick.date} />
      <input type="hidden" name="startTime" value={quick.startTime} />
      <input type="hidden" name="endTime" value={quick.endTime} />
    </form> : null}

    <dialog ref={dialogRef} className="wk-dialog" onClose={() => setDialog(null)} onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
      {dialog ? <div className="wk-dialog-body">
        <button type="button" className="button small ghost wk-close" onClick={() => setDialog(null)} aria-label="Schließen"><X size={16} /></button>
        {dialog.type === "lesson" ? <LessonDialog dialog={dialog} returnTo={returnTo} canManage={canManage} /> : null}
        {dialog.type === "event" ? <EventDialog dialog={dialog} returnTo={returnTo} canManage={canManage} /> : null}
        {dialog.type === "new" ? <NewDialog dialog={dialog} returnTo={returnTo} contracts={contracts} calendars={calendars} /> : null}
      </div> : null}
    </dialog>
  </div>;
}

function LessonDialog({ dialog, returnTo, canManage }: { dialog: Extract<Dialog, { type: "lesson" }>; returnTo: string; canManage: boolean }) {
  const lesson = dialog.item;
  const moved = Boolean(dialog.date);
  const [scope, setScope] = useState<"single" | "series">("single");
  const hidden = <>
    <input type="hidden" name="returnTo" value={returnTo} />
    <input type="hidden" name="contractId" value={lesson.contractId} />
  </>;
  return <>
    <h2><GraduationCap size={18} />{moved ? "Stunde verschieben" : lesson.title}</h2>
    <p className="ms-muted">{moved ? `${lesson.title}: ` : ""}{shortDay(lesson.day)}, {timeText(lesson.start)}–{timeText(lesson.end)} Uhr{lesson.detail ? ` · ${lesson.detail}` : ""}{lesson.statusText ? ` · ${lesson.statusText}` : ""}</p>
    {canManage && !isOff(lesson) ? <form action={moveLessonAction} className="form-grid">
      {hidden}
      <input type="hidden" name="slotId" value={lesson.slotId} />
      <input type="hidden" name="originalDate" value={lesson.originalDate} />
      {!moved ? <h3 className="field-wide">Verschieben</h3> : null}
      <Field label="Tag"><input type="date" name="newDate" required defaultValue={dialog.date ?? lesson.day} /></Field>
      <Field label="Uhrzeit"><input type="time" name="newStartTime" required step={300} defaultValue={dialog.time ?? timeText(lesson.start)} /></Field>
      {lesson.status === "PLANNED" ? <fieldset className="wk-scope field-wide">
        <label><input type="radio" name="scope" value="single" checked={scope === "single"} onChange={() => setScope("single")} />Nur am {shortDay(lesson.day)}</label>
        <label><input type="radio" name="scope" value="series" checked={scope === "series"} onChange={() => setScope("series")} />Ab dann jede Woche (fester Termin)</label>
      </fieldset> : <input type="hidden" name="scope" value="single" />}
      <div className="form-actions field-wide"><SubmitButton>{moved ? "Verschieben" : "Speichern"}</SubmitButton></div>
    </form> : null}
    {canManage && lesson.status === "PLANNED" && !moved ? <form action={recordExceptionAction} className="form-grid top-gap">
      {hidden}
      <input type="hidden" name="date" value={lesson.originalDate} />
      <h3 className="field-wide">Absagen</h3>
      <Field label="Wer sagt ab?"><select name="kind" defaultValue="CANCELLED_STUDENT"><option value="CANCELLED_STUDENT">Schüler</option><option value="CANCELLED_TEACHER">Lehrkraft</option></select></Field>
      <label className="check-control compact"><input type="checkbox" name="makeUpRequired" /><span>Wird nachgeholt</span></label>
      <Field label="Notiz" wide><input name="note" placeholder="z. B. krank, Klassenfahrt" /></Field>
      <div className="form-actions field-wide"><SubmitButton className="button secondary">Absagen</SubmitButton></div>
    </form> : null}
    {canManage && lesson.status !== "PLANNED" && lesson.status !== "HOLIDAY" ? <form action={removeExceptionAction} className="top-gap">
      {hidden}
      <input type="hidden" name="date" value={lesson.originalDate} />
      <SubmitButton className="button secondary">{lesson.status === "MOVED_HERE" ? "Verlegung zurücknehmen" : "Findet doch statt"}</SubmitButton>
    </form> : null}
    <p className="wk-links top-gap">
      <Link href={`/roster/${lesson.studentPersonId}`}>Schüler öffnen</Link>
      <Link href={`/unterricht?bereich=vertraege&vertrag=${lesson.contractId}`}>Vertrag und feste Termine</Link>
    </p>
  </>;
}

function EventDialog({ dialog, returnTo, canManage }: { dialog: Extract<Dialog, { type: "event" }>; returnTo: string; canManage: boolean }) {
  const event = dialog.item;
  const moved = Boolean(dialog.date);
  const [allDay, setAllDay] = useState(event.allDay);
  const [scope, setScope] = useState<"single" | "series">("single");
  const editable = canManage && Boolean(event.href);
  const when = event.allDay
    ? (event.date === event.lastDate ? `${shortDay(event.date)}, ganztägig` : `${shortDay(event.date)} bis ${shortDay(event.lastDate)}, ganztägig`)
    : `${shortDay(event.date)}, ${event.startTime}–${event.endTime} Uhr`;
  if (!editable) return <>
    <h2><CalendarPlus size={18} />{event.title}</h2>
    <p className="ms-muted">{when}{event.location ? ` · ${event.location}` : ""} · {event.source}</p>
    <p className="ms-muted">{event.href ? "" : "Dieser Termin lässt sich hier nur ansehen."}</p>
  </>;
  const hidden = <>
    <input type="hidden" name="returnTo" value={returnTo} />
    <input type="hidden" name="sourceId" value={event.sourceId ?? ""} />
    <input type="hidden" name="href" value={event.href ?? ""} />
    <input type="hidden" name="occurrence" value={event.occurrence ?? ""} />
    <input type="hidden" name="scope" value={scope} />
  </>;
  return <>
    <h2><CalendarPlus size={18} />{moved ? "Termin verschieben" : "Termin bearbeiten"}</h2>
    <p className="ms-muted">{when} · {event.source}{event.recurring ? " · wiederholt sich" : ""}</p>
    {event.recurring ? <fieldset className="wk-scope">
      <label><input type="radio" checked={scope === "single"} onChange={() => setScope("single")} />Nur dieser Termin</label>
      <label><input type="radio" checked={scope === "series"} onChange={() => setScope("series")} disabled={moved && dialog.date !== event.date} />Alle Termine der Serie</label>
    </fieldset> : null}
    <form action={saveCalendarEventAction} className="form-grid">
      {hidden}
      <Field label="Titel" wide><input name="title" required defaultValue={event.title} /></Field>
      <Field label="Ort" wide><input name="location" defaultValue={event.location ?? ""} /></Field>
      <Field label="Tag"><input type="date" name="date" required defaultValue={dialog.date ?? event.date} /></Field>
      <label className="check-control compact"><input type="checkbox" name="allDay" checked={allDay} onChange={(change) => setAllDay(change.target.checked)} /><span>Ganztägig</span></label>
      {allDay ? <Field label="Bis einschließlich"><input type="date" name="endDate" defaultValue={event.allDay ? event.lastDate : event.date} /></Field> : <>
        <Field label="Beginn"><input type="time" name="startTime" required step={300} defaultValue={dialog.startTime ?? event.startTime} /></Field>
        <Field label="Ende"><input type="time" name="endTime" required step={300} defaultValue={dialog.endTime ?? event.endTime} /></Field>
      </>}
      <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
    </form>
    {!moved ? <form action={deleteCalendarEventAction} className="top-gap" onSubmit={(submit) => { if (!window.confirm(event.recurring && scope === "series" ? "Die ganze Serie im Kalender löschen?" : "Diesen Termin im Kalender löschen?")) submit.preventDefault(); }}>
      {hidden}
      <SubmitButton className="button secondary danger">{event.recurring && scope === "series" ? "Serie löschen" : "Termin löschen"}</SubmitButton>
    </form> : null}
    <p className="ms-muted wk-note">Änderungen werden direkt in deinem Kalender gespeichert und erscheinen auch auf deinen anderen Geräten, wenn der Kalender abgeglichen wird.</p>
  </>;
}

function NewDialog({ dialog, returnTo, contracts, calendars }: { dialog: Extract<Dialog, { type: "new" }>; returnTo: string; contracts: Props["contracts"]; calendars: Props["calendars"] }) {
  const [tab, setTab] = useState<"lesson" | "event">(contracts.length ? "lesson" : "event");
  const [contractId, setContractId] = useState(contracts[0]?.id ?? "");
  const [allDay, setAllDay] = useState(false);
  const duration = contracts.find((contract) => contract.id === contractId)?.duration ?? 45;
  const endDefault = timeText(Math.min(minutesOf(dialog.time) + 60, 23 * 60 + 55));
  return <>
    <h2><CalendarPlus size={18} />Neu am {shortDay(dialog.date)}, {dialog.time} Uhr</h2>
    <nav className="ms-tabs wk-tabs">
      <button type="button" className={tab === "lesson" ? "button small primary" : "button small secondary"} onClick={() => setTab("lesson")}><GraduationCap size={14} />Unterricht</button>
      <button type="button" className={tab === "event" ? "button small primary" : "button small secondary"} onClick={() => setTab("event")}><CalendarPlus size={14} />Kalendertermin</button>
    </nav>
    {tab === "lesson" ? (contracts.length ? <form action={addSlotOnDayAction} className="form-grid top-gap">
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="date" value={dialog.date} />
      <Field label="Schüler (Vertrag)" wide><select name="contractId" value={contractId} onChange={(change) => setContractId(change.target.value)}>{contracts.map((contract) => <option key={contract.id} value={contract.id}>{contract.label}</option>)}</select></Field>
      <Field label="Uhrzeit"><input type="time" name="startTime" required step={300} defaultValue={dialog.time} /></Field>
      <Field label="Dauer (Minuten)"><input name="durationMinutes" inputMode="numeric" key={contractId} defaultValue={duration} /></Field>
      <p className="ms-muted field-wide">Wird als fester Termin eingetragen: jede Woche ab {shortDay(dialog.date)}.</p>
      <div className="form-actions field-wide"><Link className="button secondary" href="/unterricht?bereich=vertraege">Neuer Vertrag</Link><SubmitButton>Eintragen</SubmitButton></div>
    </form> : <p className="ms-muted top-gap">Es gibt noch keinen laufenden Vertrag. <Link href="/unterricht?bereich=vertraege">Vertrag anlegen</Link></p>) : null}
    {tab === "event" ? (calendars.length ? <form action={saveCalendarEventAction} className="form-grid top-gap">
      <input type="hidden" name="returnTo" value={returnTo} />
      <Field label="Kalender" wide><select name="calendar" defaultValue={calendars[0].value}>{calendars.map((calendar) => <option key={calendar.value} value={calendar.value}>{calendar.label}</option>)}</select></Field>
      <Field label="Titel" wide><input name="title" required autoFocus /></Field>
      <Field label="Ort" wide><input name="location" /></Field>
      <Field label="Tag"><input type="date" name="date" required defaultValue={dialog.date} /></Field>
      <label className="check-control compact"><input type="checkbox" name="allDay" checked={allDay} onChange={(change) => setAllDay(change.target.checked)} /><span>Ganztägig</span></label>
      {allDay ? <Field label="Bis einschließlich"><input type="date" name="endDate" defaultValue={dialog.date} /></Field> : <>
        <Field label="Beginn"><input type="time" name="startTime" required step={300} defaultValue={dialog.time} /></Field>
        <Field label="Ende"><input type="time" name="endTime" required step={300} defaultValue={endDefault} /></Field>
      </>}
      <div className="form-actions field-wide"><SubmitButton>In den Kalender eintragen</SubmitButton></div>
    </form> : <p className="ms-muted top-gap">Noch kein Kalender verbunden. <Link href="/unterricht?bereich=kalender">Kalender verbinden</Link></p>) : null}
  </>;
}
