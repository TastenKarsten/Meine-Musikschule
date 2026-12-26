// Musikschule: kleines Hilfsprogramm, das für die App Termine aus der Kalender-App von macOS liest und ändert.
// Aufruf durch die App: open -W -n "Musikschule Kalender.app" --args <Anfrage.json> <Antwort.json>
// Eigenes Programm, weil macOS den Kalenderzugriff je Programm erlaubt. Es öffnet keine Netzwerkverbindung.
import AppKit
import EventKit

struct Problem: Error {
  let message: String
  init(_ message: String) { self.message = message }
}

let store = EKEventStore()
var berlin = Calendar(identifier: .gregorian)
berlin.timeZone = TimeZone(identifier: "Europe/Berlin")!
// Ganztägige Termine haben keine Zeitzone; EventKit liefert sie in der Zeitzone des Macs.
var local = Calendar(identifier: .gregorian)
local.timeZone = .current

let iso: ISO8601DateFormatter = {
  let formatter = ISO8601DateFormatter()
  formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return formatter
}()

func dayKey(_ date: Date) -> String {
  let parts = local.dateComponents([.year, .month, .day], from: date)
  return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
}

func day(_ key: String) throws -> Date {
  let parts = key.split(separator: "-").compactMap { Int($0) }
  guard parts.count == 3, let date = local.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { throw Problem("Gültigen Tag angeben.") }
  return date
}

func text(_ request: [String: Any], _ key: String) throws -> String {
  guard let value = request[key] as? String, !value.isEmpty else { throw Problem("Angabe fehlt: \(key)") }
  return value
}

func instant(_ request: [String: Any], _ key: String) throws -> Date {
  guard let date = iso.date(from: try text(request, key)) else { throw Problem("Zeitangabe ungültig: \(key)") }
  return date
}

func same(_ a: String, _ b: String) -> Bool {
  func plain(_ value: String) -> String {
    value.precomposedStringWithCanonicalMapping.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(with: Locale(identifier: "de"))
  }
  return plain(a) == plain(b)
}

func calendars(_ names: [String]) throws -> [EKCalendar] {
  let all = store.calendars(for: .event)
  let missing = names.filter { name in !all.contains { same($0.title, name) } }
  if !missing.isEmpty {
    let available = Array(Set(all.map(\.title))).sorted().joined(separator: ", ")
    throw Problem("Kalender „\(missing.joined(separator: "“, „"))“ nicht gefunden. Vorhanden: \(available.isEmpty ? "keine" : available).")
  }
  return all.filter { calendar in names.contains { same($0, calendar.title) } }
}

func describe(_ event: EKEvent) -> [String: Any] {
  let recurring = event.hasRecurrenceRules || event.isDetached
  var result: [String: Any] = [
    "id": event.eventIdentifier ?? "",
    "uid": event.calendarItemExternalIdentifier ?? event.calendarItemIdentifier,
    "title": event.title ?? "",
    "allDay": event.isAllDay,
    "calendar": event.calendar.title,
    "start": iso.string(from: event.startDate),
    "end": iso.string(from: event.endDate),
    "recurring": recurring,
    "editable": event.calendar.allowsContentModifications && !event.hasAttendees && event.eventIdentifier != nil,
  ]
  if event.isAllDay {
    result["startDay"] = dayKey(event.startDate)
    result["endDay"] = dayKey(max(event.startDate, event.endDate.addingTimeInterval(-1)))
  }
  if let location = event.location, !location.isEmpty { result["location"] = location }
  if recurring, let occurrence = event.occurrenceDate {
    result["occurrence"] = event.isAllDay ? "\(dayKey(occurrence))T00:00:00.000Z" : iso.string(from: occurrence)
  }
  if let modified = event.lastModifiedDate { result["modified"] = iso.string(from: modified) }
  return result
}

func list(_ request: [String: Any]) throws -> [[String: Any]] {
  let chosen = try calendars(request["calendars"] as? [String] ?? [])
  // Eine leere Auswahl würde EventKit als „alle Kalender“ verstehen.
  guard !chosen.isEmpty else { return [] }
  let predicate = store.predicateForEvents(withStart: try instant(request, "from"), end: try instant(request, "to"), calendars: chosen)
  return store.events(matching: predicate).filter { $0.status != .canceled }.map(describe)
}

/// Sucht genau das Vorkommen, das die App beim letzten Abruf gesehen hat, und nur in den verbundenen Kalendern.
func find(_ request: [String: Any]) throws -> EKEvent {
  let id = try text(request, "id")
  let start = try instant(request, "start")
  let chosen = try calendars(request["calendars"] as? [String] ?? [])
  guard !chosen.isEmpty else { throw Problem("Kalender nicht gefunden.") }
  let predicate = store.predicateForEvents(withStart: start.addingTimeInterval(-60), end: start.addingTimeInterval(86_400), calendars: chosen)
  guard let event = store.events(matching: predicate).first(where: { $0.eventIdentifier == id && abs($0.startDate.timeIntervalSince(start)) < 1 }) else {
    throw Problem("Der Termin wurde inzwischen geändert oder gelöscht. Bitte noch einmal versuchen.")
  }
  if let seen = request["modified"] as? String, let modified = event.lastModifiedDate, iso.string(from: modified) != seen {
    throw Problem("Der Termin wurde inzwischen geändert. Bitte noch einmal versuchen.")
  }
  guard event.calendar.allowsContentModifications else { throw Problem("Der Kalender „\(event.calendar.title)“ lässt sich nur ansehen.") }
  // Bei Terminen mit Eingeladenen würde der Kalenderdienst Nachrichten verschicken.
  guard !event.hasAttendees else { throw Problem("Termine mit Eingeladenen bitte in der Kalender-App ändern.") }
  return event
}

/// Erstes Vorkommen einer Serie; Änderungen daran gelten für die ganze Serie. Bei Einzelterminen nil.
func seriesStart(_ event: EKEvent) throws -> EKEvent? {
  if event.isDetached { throw Problem("Dieser Termin weicht von der Serie ab. Bitte die Serie über einen anderen Termin ändern.") }
  guard event.hasRecurrenceRules else { return nil }
  guard let first = store.event(withIdentifier: event.eventIdentifier), first.hasRecurrenceRules, !first.isDetached else { throw Problem("Die Serie wurde nicht gefunden.") }
  return first
}

func applyTexts(_ event: EKEvent, _ request: [String: Any]) throws {
  event.title = try text(request, "title")
  let location = request["location"] as? String ?? ""
  if (event.location ?? "") != location { event.location = location.isEmpty ? nil : location }
}

func applyTimes(_ event: EKEvent, _ request: [String: Any]) throws {
  let allDay = request["allDay"] as? Bool ?? false
  event.isAllDay = allDay
  if allDay {
    event.startDate = try day(try text(request, "startDay"))
    event.endDate = try day(try text(request, "endDay"))
  } else {
    if event.timeZone == nil { event.timeZone = berlin.timeZone }
    event.startDate = try instant(request, "newStart")
    event.endDate = try instant(request, "newEnd")
  }
}

/// Serie: Der Tag bleibt, geändert werden nur Uhrzeit bzw. Dauer.
func applySeriesTimes(_ event: EKEvent, _ request: [String: Any]) throws {
  let allDay = request["allDay"] as? Bool ?? false
  guard event.isAllDay == allDay else { throw Problem("Eine Serie kann hier nicht zwischen ganztägig und mit Uhrzeit wechseln.") }
  if allDay {
    let days = local.dateComponents([.day], from: try day(try text(request, "startDay")), to: try day(try text(request, "endDay"))).day ?? 0
    let first = local.startOfDay(for: event.startDate)
    event.startDate = first
    event.endDate = local.date(byAdding: .day, value: days, to: first)!
    return
  }
  let first: Date = event.startDate
  func at(_ key: String) throws -> Date {
    let parts = try text(request, key).split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2, let date = berlin.date(bySettingHour: parts[0], minute: parts[1], second: 0, of: first) else { throw Problem("Uhrzeiten im Format HH:MM angeben.") }
    return date
  }
  let start = try at("startTime")
  let end = try at("endTime")
  event.startDate = start
  event.endDate = end
}

func handle(_ request: [String: Any]) throws -> [String: Any] {
  let wholeSeries = request["scope"] as? String == "series"
  switch request["action"] as? String {
  case "events":
    return ["events": try list(request)]
  case "create":
    guard let calendar = try calendars([try text(request, "calendar")]).first(where: { $0.allowsContentModifications }) else { throw Problem("Dieser Kalender lässt sich nur ansehen.") }
    let event = EKEvent(eventStore: store)
    event.calendar = calendar
    try applyTexts(event, request)
    try applyTimes(event, request)
    try store.save(event, span: .thisEvent, commit: true)
    return [:]
  case "update":
    let event = try find(request)
    if wholeSeries, let first = try seriesStart(event) {
      try applyTexts(first, request)
      try applySeriesTimes(first, request)
      try store.save(first, span: .futureEvents, commit: true)
    } else {
      try applyTexts(event, request)
      try applyTimes(event, request)
      try store.save(event, span: .thisEvent, commit: true)
    }
    return [:]
  case "delete":
    let event = try find(request)
    if wholeSeries, let first = try seriesStart(event) {
      try store.remove(first, span: .futureEvents, commit: true)
    } else {
      try store.remove(event, span: .thisEvent, commit: true)
    }
    return [:]
  default:
    throw Problem("Unbekannte Anfrage.")
  }
}

func allowed() -> Bool {
  let status = EKEventStore.authorizationStatus(for: .event)
  if #available(macOS 14.0, *) { return status == .fullAccess }
  return status == .authorized
}

let arguments = CommandLine.arguments
guard arguments.count >= 3 else {
  FileHandle.standardError.write("Aufruf nur durch die Mobile Musikschule.\n".data(using: .utf8)!)
  exit(2)
}

func finish(_ answer: [String: Any]) -> Never {
  if let data = try? JSONSerialization.data(withJSONObject: answer) { try? data.write(to: URL(fileURLWithPath: arguments[2])) }
  exit(0)
}

func work(_ request: [String: Any]) -> Never {
  do {
    var answer = try handle(request)
    answer["ok"] = true
    finish(answer)
  } catch let problem as Problem {
    finish(["ok": false, "error": problem.message])
  } catch {
    finish(["ok": false, "error": "Die Kalender-App meldet: \(error.localizedDescription)"])
  }
}

let denied = "Die Musikschule darf deinen Kalender nicht benutzen. Bitte in den Systemeinstellungen unter Datenschutz & Sicherheit → Kalender bei „Musikschule Kalender“ den vollen Zugriff erlauben."

guard let data = FileManager.default.contents(atPath: arguments[1]), let request = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
  finish(["ok": false, "error": "Anfrage nicht lesbar."])
}
if allowed() { work(request) }
let undecided = EKEventStore.authorizationStatus(for: .event) == .notDetermined
guard undecided else { finish(["ok": false, "error": denied]) }
guard request["ask"] as? Bool == true else {
  finish(["ok": false, "error": "Der Kalenderzugriff ist noch nicht erlaubt. Bitte unter Unterricht → Kalender auf „Jetzt aktualisieren“ klicken und die Frage des Macs mit „Erlauben“ beantworten."])
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
app.activate(ignoringOtherApps: true)
let answered: (Bool, Error?) -> Void = { _, _ in
  DispatchQueue.main.async {
    guard allowed() else { finish(["ok": false, "error": denied]) }
    store.reset()
    work(request)
  }
}
if #available(macOS 14.0, *) {
  store.requestFullAccessToEvents(completion: answered)
} else {
  store.requestAccess(to: .event, completion: answered)
}
app.run()
