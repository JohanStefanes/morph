import EventKit
import Foundation

/// Writes reminder and checklist cards into Apple Reminders, which syncs them through iCloud
/// to the iPhone (and alerts there). Reminder cards go to `RemindersList` (default: the
/// default Reminders list); checklist items go to `ChecklistList` (default "Morph"), which is
/// created next to the default list if it doesn't exist.
@MainActor
enum RemindersSync {
    private nonisolated(unsafe) static let store = EKEventStore()
    /// Morph uid → the EKReminder identifiers made for it, so edits update instead of duplicating.
    private static let idsKey = "ReminderIDs"

    /// Makes the reminders for `uid` match `items` ([{title, due?, hasTime}]); returns the list's name.
    /// Items keep their reminder (and whether it's checked off) as long as the title stays the same.
    /// `reopen`: the card was checked off and has been rewritten, so its reminders are open again.
    static func save(uid: String, kind: String, items: [[String: Any]], reopen: Bool = false) async throws -> String {
        try await requestAccess()
        let list = try targetList(kind)
        var old = existing(uid)
        var saved: [EKReminder] = []
        for item in items {
            guard let title = item["title"] as? String, !title.isEmpty else { continue }
            let reminder: EKReminder
            if let index = old.firstIndex(where: { $0.title == title }) {
                reminder = old.remove(at: index)
            } else {
                reminder = EKReminder(eventStore: store)
                reminder.title = title
                reminder.calendar = list
            }
            setDue(reminder, date(item["due"]), hasTime: item["hasTime"] as? Bool ?? false)
            if reopen { reminder.isCompleted = false }
            try store.save(reminder, commit: false)
            saved.append(reminder)
        }
        for gone in old { try store.remove(gone, commit: false) }
        try store.commit()
        // Both ids, read after the commit: the local one can change in a full iCloud sync, the external one can't.
        remember(uid, saved.map { "\($0.calendarItemIdentifier)|\($0.calendarItemExternalIdentifier ?? "")" })
        return "\(list.title) (\(list.source.title))"
    }

    /// Removes the reminders Morph made for `uid`, if there are any.
    static func remove(uid: String) throws {
        guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else { return }
        for reminder in existing(uid) { try store.remove(reminder, commit: false) }
        try store.commit()
        remember(uid, nil)
    }

    /// Checks off the reminders Morph made for `uid`, if there are any.
    static func complete(uid: String) throws {
        guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else { return }
        for reminder in existing(uid) where !reminder.isCompleted {
            reminder.isCompleted = true
            try store.save(reminder, commit: false)
        }
        try store.commit()
    }

    private static func setDue(_ reminder: EKReminder, _ due: Date?, hasTime: Bool) {
        guard let due else {
            reminder.dueDateComponents = nil
            reminder.alarms = nil
            return
        }
        // Date-only reminders are all-day; Reminders alerts those at the time set on the phone.
        let units: Set<Calendar.Component> = hasTime ? [.year, .month, .day, .hour, .minute] : [.year, .month, .day]
        reminder.dueDateComponents = Calendar.current.dateComponents(units, from: due)
        reminder.alarms = hasTime ? [EKAlarm(absoluteDate: due)] : nil
    }

    private static func requestAccess() async throws {
        switch EKEventStore.authorizationStatus(for: .reminder) {
        case .fullAccess:
            return
        case .notDetermined:
            if try await store.requestFullAccessToReminders() { return }
            fallthrough
        default:
            throw CalendarSync.Failure(message: "Morph can't use your reminders. Allow it in System Settings → Privacy & Security → Reminders.")
        }
    }

    private static func existing(_ uid: String) -> [EKReminder] {
        let all = UserDefaults.standard.dictionary(forKey: idsKey) as? [String: [String]] ?? [:]
        return (all[uid] ?? []).compactMap { id in
            let parts = id.split(separator: "|", maxSplits: 1).map(String.init)
            if let local = parts.first, let reminder = store.calendarItem(withIdentifier: local) as? EKReminder { return reminder }
            guard parts.count == 2, !parts[1].isEmpty else { return nil }
            return store.calendarItems(withExternalIdentifier: parts[1]).compactMap { $0 as? EKReminder }.first
        }
    }

    private static func remember(_ uid: String, _ ids: [String]?) {
        var all = UserDefaults.standard.dictionary(forKey: idsKey) as? [String: [String]] ?? [:]
        all[uid] = ids
        UserDefaults.standard.set(all, forKey: idsKey)
    }

    private static func targetList(_ kind: String) throws -> EKCalendar {
        let writable = store.calendars(for: .reminder).filter(\.allowsContentModifications)
        let fallback = store.defaultCalendarForNewReminders()
        if kind == "checklist" {
            let name = Config.checklistList
            if let match = writable.first(where: { $0.title == name }) { return match }
            guard let source = fallback?.source else { throw noList }
            let list = EKCalendar(for: .reminder, eventStore: store)
            list.title = name
            list.source = source
            try store.saveCalendar(list, commit: true)
            return list
        }
        if let name = Config.remindersList, let match = writable.first(where: { $0.title == name }) { return match }
        if let fallback { return fallback }
        throw noList
    }

    private static var noList: CalendarSync.Failure {
        CalendarSync.Failure(message: "No Reminders list to write to. Turn on Reminders for iCloud in System Settings → Apple Account → iCloud.")
    }

    private static func date(_ value: Any?) -> Date? {
        guard let string = value as? String else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: string) ?? ISO8601DateFormatter().date(from: string)
    }
}
