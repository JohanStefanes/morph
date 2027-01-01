import EventKit
import Foundation

/// The offline path for the iPhone Shortcut. The Shortcut always adds what you said to the
/// "Morph Inbox" Reminders list first, which works with no signal and syncs through iCloud
/// once there is one, and then tries to reach the Mac directly. Morph files every inbox item
/// as the card it stands for and deletes it from the inbox. Text that already came in directly
/// isn't filed twice.
@MainActor
final class Inbox {
    typealias Ingest = (_ text: String, _ writtenAt: Date?) async throws -> [String: Any]

    private let store = EKEventStore()
    private let ingest: Ingest
    private var running = false
    private var again = false
    private var timer: Timer?
    /// Normalized text → when it was last filed, what it became, and how many copies are still
    /// on their way: above zero, filed directly and the inbox copy hasn't come; below, the reverse.
    /// So the same text said twice ("coffee 5", twice a morning) is filed twice.
    /// shortcut: a text filed from the inbox whose direct send never arrived swallows one identical direct send within the window.
    private var recent: [String: (at: Date, reply: [String: Any], owed: Int)] = [:]
    /// Inbox items already filed that couldn't be deleted yet, so they aren't filed again every round.
    private var filed: Set<String> = []
    private static let window: TimeInterval = 30 * 60

    init(ingest: @escaping Ingest) {
        self.ingest = ingest
    }

    func start() {
        NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: store, queue: .main) { [weak self] _ in
            Task { @MainActor in await self?.process() }
        }
        // iCloud usually announces changes, but not always right away.
        timer = Timer.scheduledTimer(withTimeInterval: 120, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.process() }
        }
        Task { await prepare() }
    }

    /// Files `text` sent directly by the Shortcut, unless the inbox already filed it (then its
    /// earlier result is returned). Either way the inbox copy is skipped when it arrives.
    func direct(_ text: String) async throws -> [String: Any] {
        prune()
        let key = Self.normalize(text)
        if let seen = recent[key], seen.owed < 0 {
            recent[key]?.owed += 1
            return seen.reply
        }
        let reply = try await ingest(text, nil)
        recent[key] = (Date(), reply, (recent[key]?.owed ?? 0) + 1)
        return reply
    }

    /// Files every open item in the inbox list, oldest first.
    func process() async {
        guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else { return }
        if running {
            again = true
            return
        }
        running = true
        defer { running = false }
        repeat {
            again = false
            guard let list = try? inboxList() else { return }
            let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: [list])
            // EKReminder isn't Sendable: carry identifiers out of the callback, look them up here.
            let ids = await withCheckedContinuation { continuation in
                store.fetchReminders(matching: predicate) { continuation.resume(returning: ($0 ?? []).map(\.calendarItemIdentifier)) }
            }
            let items = ids.compactMap { store.calendarItem(withIdentifier: $0) as? EKReminder }
            prune()
            for reminder in items.sorted(by: { ($0.creationDate ?? .distantPast) < ($1.creationDate ?? .distantPast) }) {
                let text = [reminder.title, reminder.notes].compactMap { $0 }.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
                let key = Self.normalize(text)
                do {
                    if filed.contains(reminder.calendarItemIdentifier) {
                        // Only the delete is left to do.
                    } else if let seen = recent[key], seen.owed > 0 {
                        recent[key]?.owed -= 1
                    } else if !text.isEmpty {
                        let reply = try await ingest(text, reminder.creationDate)
                        recent[key] = (Date(), reply, (recent[key]?.owed ?? 0) - 1)
                        Self.log("filed \"\(text.prefix(60))\" from the inbox → \(reply["card"] ?? "?")")
                    }
                    filed.insert(reminder.calendarItemIdentifier)
                    try store.remove(reminder, commit: true)
                    filed.remove(reminder.calendarItemIdentifier)
                } catch {
                    // Morph isn't ready (still starting, page reloading): leave it for next time.
                    Self.log("couldn't file \"\(text.prefix(60))\": \(error.localizedDescription)")
                    return
                }
            }
        } while again
    }

    /// The inbox list, created next to the default Reminders list (iCloud) if it doesn't exist,
    /// so it's there on the iPhone for the Shortcut to write into.
    @discardableResult
    func inboxList() throws -> EKCalendar {
        let name = Config.inboxList
        if let list = store.calendars(for: .reminder).first(where: { $0.title == name && $0.allowsContentModifications }) {
            return list
        }
        guard let source = store.defaultCalendarForNewReminders()?.source else {
            throw CalendarSync.Failure(message: "No iCloud Reminders to put the inbox in.")
        }
        let list = EKCalendar(for: .reminder, eventStore: store)
        list.title = name
        list.source = source
        try store.saveCalendar(list, commit: true)
        Self.log("created the \"\(name)\" list")
        return list
    }

    /// Asks for Reminders access if it hasn't been decided, then makes sure the inbox exists.
    func prepare() async {
        if EKEventStore.authorizationStatus(for: .reminder) == .notDetermined {
            _ = try? await store.requestFullAccessToReminders()
        }
        guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else { return }
        _ = try? inboxList()
        await process()
    }

    private func prune() {
        recent = recent.filter { Date().timeIntervalSince($0.value.at) < Self.window }
    }

    private static func normalize(_ text: String) -> String {
        text.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    private static func log(_ line: String) {
        let url = Config.logsDirectory.appendingPathComponent("shortcut.log")
        let entry = Data("\(Date()) inbox: \(line)\n".utf8)
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile()
            handle.write(entry)
            try? handle.close()
        } else {
            try? entry.write(to: url)
        }
    }
}
