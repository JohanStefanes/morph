import EventKit
import Foundation

/// Writes Morph's calendar cards into the Mac's calendar store. With an Outlook account
/// (Microsoft 365 / Exchange / Outlook.com) in System Settings → Internet Accounts, the
/// store syncs them to Outlook everywhere. Pick a calendar with `defaults write
/// ch.johanstefanes.morph CalendarName "Calendar"`; otherwise the first Exchange calendar wins.
@MainActor
enum CalendarSync {
    struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    private nonisolated(unsafe) static let store = EKEventStore()
    /// Morph uid → EKEvent.eventIdentifier, so saving an edited card updates its event.
    private static let idsKey = "CalendarEventIDs"

    /// Adds or updates the event for `body["uid"]`; returns where it went, e.g. "Calendar (Outlook)".
    /// With `onlyIfAdded`, only updates an event that's already there (nil if there's none):
    /// cards go to the calendar when you click "Add to Outlook", and stay in step after that.
    static func save(_ body: [String: Any]) async throws -> String? {
        let onlyIfAdded = body["onlyIfAdded"] as? Bool == true
        if onlyIfAdded, EKEventStore.authorizationStatus(for: .event) != .fullAccess { return nil }
        try await requestAccess()
        guard let uid = body["uid"] as? String, let start = date(body["start"]) else {
            throw Failure(message: "The card has no date.")
        }
        if onlyIfAdded, existing(uid) == nil { return nil }
        let event = existing(uid) ?? EKEvent(eventStore: store)
        if event.calendar == nil { event.calendar = try targetCalendar() }

        let allDay = body["allDay"] as? Bool ?? false
        event.title = body["title"] as? String ?? "Event"
        event.isAllDay = allDay
        event.startDate = start
        if let end = date(body["end"]) {
            // The page sends an exclusive end (iCalendar); EventKit's all-day end is the last day.
            event.endDate = allDay ? end.addingTimeInterval(-1) : end
        } else {
            event.endDate = allDay ? start : start.addingTimeInterval(3600)
        }
        event.location = body["location"] as? String
        event.notes = body["description"] as? String
        event.url = (body["url"] as? String).flatMap(URL.init(string:))
        event.alarms = (body["alarmMinutes"] as? Double).map { [EKAlarm(relativeOffset: -$0 * 60)] }
        event.recurrenceRules = (body["rrule"] as? String).flatMap(recurrence).map { [$0] }

        try store.save(event, span: .futureEvents, commit: true)
        var ids = UserDefaults.standard.dictionary(forKey: idsKey) as? [String: String] ?? [:]
        // Both ids: the local one can change in a full sync with the account, the external one can't.
        ids[uid] = "\(event.eventIdentifier ?? "")|\(event.calendarItemExternalIdentifier ?? "")"
        UserDefaults.standard.set(ids, forKey: idsKey)
        logCalendars("saved \"\(event.title ?? "")\" at \(start) to \(event.calendar.calendarIdentifier)")
        return "\(event.calendar.title) (\(event.calendar.source.title))"
    }

    /// Timed events that overlap [start, end) in any calendar, for the card's clash warning.
    /// Never asks for access: until the first save grants it, there's simply nothing to report.
    static func busy(_ body: [String: Any]) -> [[String: String]] {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess,
              let start = date(body["start"]), let end = date(body["end"]), end > start else { return [] }
        let predicate = store.predicateForEvents(withStart: start, end: end, calendars: nil)
        let iso = ISO8601DateFormatter()
        return store.events(matching: predicate)
            .filter { !$0.isAllDay && $0.availability != .free && $0.status != .canceled && $0.startDate < end && $0.endDate > start }
            .sorted { $0.startDate < $1.startDate }
            .prefix(3)
            .map { ["title": $0.title ?? "Busy", "start": iso.string(from: $0.startDate), "end": iso.string(from: $0.endDate)] }
    }

    /// Removes the event Morph made for `uid`, if there is one.
    static func remove(uid: String) throws {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else { return }
        if let event = existing(uid) {
            try store.remove(event, span: .futureEvents, commit: true)
        }
        var ids = UserDefaults.standard.dictionary(forKey: idsKey) as? [String: String] ?? [:]
        ids[uid] = nil
        UserDefaults.standard.set(ids, forKey: idsKey)
    }

    /// Writes every writable calendar, and the one Morph would pick, to ~/Library/Logs/Morph/calendar.log.
    static func logCalendars(_ note: String = "") {
        let url = Config.logsDirectory.appendingPathComponent("calendar.log")
        try? FileManager.default.createDirectory(at: Config.logsDirectory, withIntermediateDirectories: true)
        var lines = ["\(Date()) \(note) | access: \(EKEventStore.authorizationStatus(for: .event).rawValue)"]
        for c in store.calendars(for: .event) {
            lines.append("  \(c.title) | account: \(c.source.title) | type: \(c.source.sourceType.rawValue) | writable: \(c.allowsContentModifications) | id: \(c.calendarIdentifier)")
        }
        lines.append("  picked: " + ((try? targetCalendar()).map { "\($0.title) (\($0.source.title)) \($0.calendarIdentifier)" } ?? "none"))
        try? (lines.joined(separator: "\n") + "\n").write(to: url, atomically: true, encoding: .utf8)
    }

    private static func requestAccess() async throws {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess:
            return
        case .notDetermined:
            if try await store.requestFullAccessToEvents() { return }
            fallthrough
        default:
            throw Failure(message: "Morph can't use your calendars. Allow it in System Settings → Privacy & Security → Calendars.")
        }
    }

    private static func existing(_ uid: String) -> EKEvent? {
        let ids = UserDefaults.standard.dictionary(forKey: idsKey) as? [String: String] ?? [:]
        guard let id = ids[uid] else { return nil }
        let parts = id.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        if let event = store.event(withIdentifier: parts[0]) { return event }
        guard parts.count == 2, !parts[1].isEmpty else { return nil }
        return store.calendarItems(withExternalIdentifier: parts[1]).compactMap { $0 as? EKEvent }.first
    }

    private static func targetCalendar() throws -> EKCalendar {
        let writable = store.calendars(for: .event).filter(\.allowsContentModifications)
        if let name = Config.calendarName {
            // Several accounts can have a "Calendar"; the Outlook (Exchange) one wins.
            let named = writable.filter { $0.title == name }
            if let match = named.first(where: { $0.source.sourceType == .exchange }) ?? named.first { return match }
        }
        let exchange = writable.filter { $0.source.sourceType == .exchange }
        if let outlook = exchange.first(where: { ["calendar", "kalender"].contains($0.title.lowercased()) }) ?? exchange.first {
            return outlook
        }
        if let fallback = store.defaultCalendarForNewEvents { return fallback }
        throw Failure(message: "No calendar to write to. Add your Outlook account in System Settings → Internet Accounts.")
    }

    private static func date(_ value: Any?) -> Date? {
        guard let string = value as? String else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: string) ?? ISO8601DateFormatter().date(from: string)
    }

    /// The subset of RRULE the page writes: FREQ, INTERVAL and BYDAY.
    private static func recurrence(_ rrule: String) -> EKRecurrenceRule? {
        var parts: [String: String] = [:]
        for pair in rrule.split(separator: ";") {
            let kv = pair.split(separator: "=", maxSplits: 1).map(String.init)
            if kv.count == 2 { parts[kv[0]] = kv[1] }
        }
        let frequency: EKRecurrenceFrequency
        switch parts["FREQ"] {
        case "DAILY": frequency = .daily
        case "WEEKLY": frequency = .weekly
        case "MONTHLY": frequency = .monthly
        case "YEARLY": frequency = .yearly
        default: return nil
        }
        let weekdays: [String: EKWeekday] = [
            "SU": .sunday, "MO": .monday, "TU": .tuesday, "WE": .wednesday, "TH": .thursday, "FR": .friday, "SA": .saturday,
        ]
        let days = parts["BYDAY"]?.split(separator: ",").compactMap { weekdays[String($0)] }.map { EKRecurrenceDayOfWeek($0) }
        return EKRecurrenceRule(
            recurrenceWith: frequency,
            interval: Int(parts["INTERVAL"] ?? "") ?? 1,
            daysOfTheWeek: days?.isEmpty == false ? days : nil,
            daysOfTheMonth: nil, monthsOfTheYear: nil, weeksOfTheYear: nil, daysOfTheYear: nil, setPositions: nil,
            end: nil
        )
    }
}
