import AppKit
import Foundation

/// Where reminder and checklist cards go, by `TasksTo`: "auto" (TickTick once it's connected,
/// otherwise Reminders), "reminders", "ticktick" or "both". Event cards go to TickTick only
/// (never Reminders). A card leaves whichever one it no longer goes to, so switching doesn't
/// leave copies behind.
@MainActor
enum TaskSync {
    /// Saves the card's items; returns where they went, e.g. "TickTick (Inbox)".
    /// `list` is the TickTick list a card came from (a mirrored task), so it goes back there.
    static func save(uid: String, kind: String, items: [[String: Any]], list: String? = nil, reopen: Bool = false) async throws -> String {
        var (toReminders, toTickTick) = targets
        if kind == "event" { (toReminders, toTickTick) = (false, TickTickSync.isConnected) }
        var places: [String] = []
        if toTickTick {
            places.append(try await TickTickSync.save(uid: uid, kind: kind, items: items, list: list, reopen: reopen))
        } else {
            try await TickTickSync.remove(uid: uid)
        }
        if toReminders {
            places.append(try await RemindersSync.save(uid: uid, kind: kind, items: items, reopen: reopen))
        } else {
            try RemindersSync.remove(uid: uid)
        }
        return places.joined(separator: ", ")
    }

    static func remove(uid: String) async throws {
        try RemindersSync.remove(uid: uid)
        try await TickTickSync.remove(uid: uid)
    }

    /// Checks the card's tasks off wherever they are: Apple Reminders and/or TickTick.
    static func complete(uid: String) async throws {
        // TickTick first: it's the one that can fail, and then nothing is checked off anywhere.
        if TickTickSync.isConnected { try await TickTickSync.complete(uid: uid) }
        try RemindersSync.complete(uid: uid)
    }

    private static var targets: (reminders: Bool, tickTick: Bool) {
        switch Config.tasksTo {
        case "reminders": return (true, false)
        case "ticktick": return (false, true)
        case "both": return (true, true)
        default: return TickTickSync.isConnected ? (false, true) : (true, false)
        }
    }
}

/// Writes reminder and checklist cards into TickTick through its Open API, so they show up (and
/// alert) in TickTick on the iPhone. A reminder card is one task in `TickTickList` (default: the
/// Inbox) that alerts at its time; a checklist is one task per item in `ChecklistList` (default
/// "Morph", created if missing). Editing a card updates its tasks (a task keeps being the same
/// task, checked off or not, as long as its title stays the same); deleting a card deletes them.
/// When TickTick can't be reached, the change waits and goes out once it can.
@MainActor
enum TickTickSync {
    static var redirectURI: String { "http://localhost:\(Config.shortcutPort)/ticktick/callback" }
    private static let api = URL(string: "https://api.ticktick.com/open/v1")!
    private static let tokenURL = URL(string: "https://ticktick.com/oauth/token")!
    private static let scope = "tasks:read tasks:write"

    /// Keychain accounts.
    private static let tokenAccount = "TickTickToken"
    private static let refreshAccount = "TickTickRefreshToken"
    private static let secretAccount = "TickTickClientSecret"
    /// UserDefaults: Morph uid → the tasks made for it; uid → the change still to send.
    private static let tasksKey = "TickTickTasks"
    private static let pendingKey = "TickTickPending"

    private static var signInState: String?
    private static var projectIDs: [String: String] = [:]
    private static var retryTimer: Timer?

    static var isConnected: Bool { Keychain.get(tokenAccount) != nil }

    // MARK: - Tasks

    private struct Item: Codable {
        let title: String
        let due: Date?
        let hasTime: Bool
        /// How long before a timed task TickTick alerts; nil is at the time.
        var alertMinutes: Int? = nil
    }

    private struct Stored: Codable {
        let id: String
        let projectId: String
        let title: String
        /// The due date as sent (plus whether it had a time), to tell when it changed.
        let due: String?
        /// "done" once it's checked off in TickTick, "gone" if it was deleted there; nil while open.
        var state: String? = nil
        /// The kind of card it was made for ("reminder", "checklist", "event"); nil for older entries.
        var kind: String? = nil
    }

    /// items nil: remove the card's tasks.
    private struct Pending: Codable {
        let kind: String
        let items: [Item]?
        var list: String? = nil
        var reopen: Bool? = nil
    }

    /// One at a time. The sync reads what Morph remembers, waits on the network and writes it
    /// back; a save that slipped in between would be overwritten, and its task forgotten.
    private static var turn: Task<Void, Never>?

    private static func inTurn<T: Sendable>(_ work: @escaping @MainActor () async throws -> T) async throws -> T {
        let before = turn
        let task = Task { @MainActor () throws -> T in
            await before?.value
            return try await work()
        }
        turn = Task { @MainActor in _ = try? await task.value }
        return try await task.value
    }

    /// `reopen`: the card was checked off and has been rewritten, so its tasks are open again.
    static func save(uid: String, kind: String, items: [[String: Any]], list: String? = nil, reopen: Bool = false) async throws -> String {
        guard isConnected else { throw notConnected }
        let items = items.compactMap { raw -> Item? in
            guard let title = raw["title"] as? String, !title.isEmpty else { return nil }
            return Item(title: title, due: date(raw["due"]), hasTime: raw["hasTime"] as? Bool ?? false, alertMinutes: raw["alertMinutes"] as? Int)
        }
        return try await inTurn {
            do {
                try await flush()
                return try await apply(uid: uid, kind: kind, items: items, list: list, reopen: reopen)
            } catch where isOffline(error) {
                queue(uid, Pending(kind: kind, items: items, list: list, reopen: reopen))
                return "TickTick (sends when online)"
            }
        }
    }

    static func remove(uid: String) async throws {
        // Signed out: the card lives in Reminders now, so a change still waiting for TickTick is moot.
        guard isConnected else { return pending[uid] = nil }
        try await inTurn {
            guard !stored(uid).isEmpty || pending[uid] != nil else { return }
            do {
                try await flush()
                try await deleteAll(uid)
            } catch where isOffline(error) {
                queue(uid, Pending(kind: "", items: nil))
            }
        }
    }

    /// Checks off the card's tasks in TickTick (the page's "Mark done").
    static func complete(uid: String) async throws {
        guard isConnected else { throw notConnected }
        try await inTurn { try await completeNow(uid) }
    }

    private static func completeNow(_ uid: String) async throws {
        var tasks = stored(uid)
        defer { remember(uid, tasks) }
        do {
            for (i, task) in tasks.enumerated() where task.state == nil {
                do {
                    _ = try await call("POST", "project/\(task.projectId)/task/\(task.id)/complete")
                    tasks[i].state = "done"
                } catch is NotFound {
                    tasks[i].state = "gone"
                }
            }
        } catch where isOffline(error) {
            throw CalendarSync.Failure(message: "TickTick can't be reached right now. Try again when you're online.")
        }
    }

    /// Makes the card's tasks match `items`; returns the list's name. New tasks go where the
    /// card's tasks already are (or `list`), otherwise to the list for this kind of card.
    private static func apply(uid: String, kind: String, items: [Item], list: String? = nil, reopen: Bool = false) async throws -> String {
        var old = stored(uid)
        let (project, listName): (String?, String)
        if let existing = old.first?.projectId ?? list {
            (project, listName) = (existing, projectNames[existing] ?? (existing.hasPrefix("inbox") ? "Inbox" : "TickTick"))
        } else {
            (project, listName) = try await self.project(for: kind)
        }
        var kept: [Stored] = []
        // Remember what exists even if TickTick stops answering halfway, so a retry doesn't duplicate.
        defer { remember(uid, (kept + old).map { var task = $0; task.kind = kind; return task }) }
        // A card with one task keeps it through a new title, so its notes and list in TickTick stay.
        let single = items.count == 1 && old.count == 1
        for item in items {
            let due = signature(item)
            if let index = single ? 0 : old.firstIndex(where: { $0.title == item.title }) {
                // Leaves `old` only once TickTick has it, so a failure halfway loses nothing.
                let task = old[index]
                let result: Stored
                if task.title == item.title && task.due == due && !(reopen && task.state == "done") {
                    result = task
                } else if task.state == "gone" {
                    // Deleted in TickTick: make it again rather than update nothing.
                    result = try await create(item, in: project)
                } else if item.due != nil || task.due == nil, let updated = try await update(task, item, reopen: reopen) {
                    result = updated
                } else {
                    // Clearing a date, or the task was deleted in TickTick: start it over.
                    try await delete(task)
                    result = try await create(item, in: project)
                }
                old.remove(at: index)
                kept.append(result)
            } else {
                kept.append(try await create(item, in: project))
            }
        }
        while let task = old.first {
            try await delete(task)
            old.removeFirst()
        }
        pending[uid] = nil
        return "TickTick (\(listName))"
    }

    private static func deleteAll(_ uid: String) async throws {
        var old = stored(uid)
        defer { remember(uid, old) }
        while let task = old.first {
            try await delete(task)
            old.removeFirst()
        }
        pending[uid] = nil
    }

    private static func create(_ item: Item, in project: String?) async throws -> Stored {
        var body = fields(item)
        body["title"] = item.title
        if let project { body["projectId"] = project }
        let reply = try await call("POST", "task", body) as? [String: Any]
        guard let id = reply?["id"] as? String, let projectId = reply?["projectId"] as? String else {
            throw CalendarSync.Failure(message: "TickTick didn't make the task \"\(item.title)\".")
        }
        return Stored(id: id, projectId: projectId, title: item.title, due: signature(item))
    }

    /// Changes the title and date and keeps everything else (notes, subtasks, priority, done or
    /// not): TickTick's update takes the whole task, so it's read first. Nil if it's gone.
    private static func update(_ task: Stored, _ item: Item, reopen: Bool = false) async throws -> Stored? {
        do {
            var body = try await call("GET", "project/\(task.projectId)/task/\(task.id)") as? [String: Any] ?? [:]
            var dates = fields(item)
            // Alerts set in TickTick stay, unless the card asks for its own (an event's 15 minutes).
            if item.hasTime, item.alertMinutes == nil, let own = body["reminders"] as? [Any], !own.isEmpty { dates["reminders"] = own }
            body.merge(dates) { $1 }
            body["id"] = task.id
            body["projectId"] = task.projectId
            body["title"] = item.title
            if reopen { body["status"] = 0 }
            _ = try await call("POST", "task/\(task.id)", body)
        } catch is NotFound {
            return nil
        }
        return Stored(id: task.id, projectId: task.projectId, title: item.title, due: signature(item), state: reopen ? nil : task.state)
    }

    private static func delete(_ task: Stored) async throws {
        do {
            _ = try await call("DELETE", "project/\(task.projectId)/task/\(task.id)")
        } catch is NotFound {}
    }

    /// Date fields: a time alerts at that time; a date alone is an all-day task.
    private static func fields(_ item: Item) -> [String: Any] {
        guard let due = item.due else { return [:] }
        let at = format(item.hasTime ? due : Calendar.current.startOfDay(for: due))
        return [
            "startDate": at,
            "dueDate": at,
            "isAllDay": !item.hasTime,
            "timeZone": TimeZone.current.identifier,
            "reminders": item.hasTime ? [(item.alertMinutes ?? 0) > 0 ? "TRIGGER:-PT\(item.alertMinutes!)M" : "TRIGGER:PT0S"] : [],
        ]
    }

    private static func signature(_ item: Item) -> String? {
        item.due.map { "\(format(item.hasTime ? $0 : Calendar.current.startOfDay(for: $0)))|\(item.hasTime)" }
    }

    /// The project for this kind of card and its name; a nil id is the Inbox.
    private static func project(for kind: String) async throws -> (String?, String) {
        let name = kind == "checklist" ? Config.checklistList : Config.tickTickList
        guard let name else { return (nil, "Inbox") }
        if let id = projectIDs[name] { return (id, name) }
        let projects = try await call("GET", "project") as? [[String: Any]] ?? []
        let id: String
        if let match = projects.first(where: { $0["name"] as? String == name }), let existing = match["id"] as? String {
            id = existing
        } else {
            let made = try await call("POST", "project", ["name": name, "kind": "TASK", "viewMode": "list"]) as? [String: Any]
            guard let new = made?["id"] as? String else {
                throw CalendarSync.Failure(message: "TickTick didn't make the list \"\(name)\".")
            }
            id = new
        }
        projectIDs[name] = id
        return (id, name)
    }

    // MARK: - Mirroring TickTick into Morph

    /// Hands the page what changed in TickTick (PanelController.report): `done` is Morph uid →
    /// titles of its tasks that are checked off; `mirror` is {tasks, gone}, the open tasks that
    /// came from TickTick (each with the uid Morph knows it by) and the uids of ones that left.
    static var onRefresh: ((_ done: [String: [String]], _ mirror: [String: Any]) -> Void)?
    private static var lastRefresh = Date.distantPast
    private static var projectNames: [String: String] = [:]
    /// Uids Morph made for tasks that came from TickTick (not from a card typed in Morph).
    private static let importedKey = "TickTickImported"
    /// Uids of mirrored tasks that left TickTick, so their cards leave Morph.
    private static let goneKey = "TickTickGone"

    /// Reads every open task in TickTick: tasks that are new there become cards, changed ones
    /// update theirs, finished or deleted ones leave, and Morph's own cards learn what's checked
    /// off. Runs on the timer and when the panel opens; `soon` skips it if it ran in the last 20 s.
    static func refresh(soon: Bool = false) async {
        guard isConnected, !(soon && Date().timeIntervalSince(lastRefresh) < 20) else { return }
        lastRefresh = Date()
        try? await inTurn { await refreshNow() }
    }

    private static func refreshNow() async {
        guard isConnected, let onRefresh else { return }
        try? await flush()
        var all: [String: [Stored]] = decode(UserDefaults.standard.data(forKey: tasksKey)) ?? [:]
        var imported = Set(UserDefaults.standard.stringArray(forKey: importedKey) ?? [])
        var gone: [String] = []
        do {
            // One call per list; a list that fails is skipped, and nothing in it counts as gone.
            var open: [String: [String: Any]] = [:]
            var fetched: Set<String> = []
            var names: [String: String] = [:]
            let projects = try await call("GET", "project") as? [[String: Any]] ?? []
            for project in projects where project["closed"] as? Bool != true {
                guard let id = project["id"] as? String else { continue }
                let tasks: [[String: Any]]
                do {
                    tasks = try await self.tasks(in: id)
                } catch {
                    log("couldn't read list \"\(project["name"] as? String ?? id)\": \(error.localizedDescription)")
                    continue
                }
                names[id] = project["name"] as? String ?? "TickTick"
                fetched.insert(id)
                for task in tasks { if let taskID = task["id"] as? String { open[taskID] = task } }
            }
            // The Inbox isn't in the list of lists; its real id ("inbox123…") shows on its tasks.
            let knownInbox = Set(all.values.flatMap { $0.map(\.projectId) }.filter { $0.hasPrefix("inbox") })
            for id in ["inbox"] + knownInbox.sorted() {
                guard let tasks = try? await tasks(in: id) else { continue }
                for inbox in knownInbox.union([id]).union(tasks.compactMap { $0["projectId"] as? String }) where inbox.hasPrefix("inbox") {
                    names[inbox] = "Inbox"
                    fetched.insert(inbox)
                }
                for task in tasks { if let taskID = task["id"] as? String { open[taskID] = task } }
                break
            }
            projectNames = names

            var owned: Set<String> = []
            for (uid, tasks) in all {
                for (i, task) in tasks.enumerated() {
                    owned.insert(task.id)
                    if let now = open[task.id] {
                        // A reminder typed in Morph and then given a new date or title in TickTick
                        // is TickTick's from here on, like a task that came from there.
                        if !imported.contains(uid), tasks.count == 1, task.kind == "reminder", let fresh = stored(from: now),
                           fresh.title != task.title || !sameMoment(fresh.due, task.due) {
                            imported.insert(uid)
                        }
                        // Changed in TickTick: remember it as it is now, so Morph doesn't undo it.
                        if imported.contains(uid) {
                            all[uid]?[i] = stored(from: now) ?? task
                        } else if let moved = now["projectId"] as? String, moved != task.projectId {
                            // Moved to another list there: follow it, or the next edit would miss it and make a second task.
                            all[uid]?[i] = Stored(id: task.id, projectId: moved, title: task.title, due: task.due, kind: task.kind)
                        }
                        all[uid]?[i].kind = task.kind
                        all[uid]?[i].state = nil
                    } else if !fetched.contains(task.projectId) {
                        continue
                    } else if imported.contains(uid) {
                        all[uid]?[i].state = "gone"
                    } else if task.state == nil {
                        all[uid]?[i].state = try await state(of: task)
                    }
                }
                if imported.contains(uid), let tasks = all[uid], tasks.allSatisfy({ $0.state != nil }) {
                    all[uid] = nil
                    gone.append(uid)
                }
            }
            // New in TickTick: a card for each (notes aren't tasks). Negative ids never meet the page's.
            var next = -Int(Date().timeIntervalSince1970 * 1000)
            for (taskID, task) in open where !owned.contains(taskID) && task["kind"] as? String != "NOTE" {
                guard let entry = stored(from: task) else { continue }
                while all["\(next)@morph"] != nil || imported.contains("\(next)@morph") { next -= 1 }
                all["\(next)@morph"] = [entry]
                imported.insert("\(next)@morph")
            }

            UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: tasksKey)
            imported.subtract(gone)
            UserDefaults.standard.set(Array(imported), forKey: importedKey)
            // Kept (the last 500), so a card still leaves if the page wasn't listening this time.
            gone = Array(((UserDefaults.standard.stringArray(forKey: goneKey) ?? []) + gone).suffix(500))
            UserDefaults.standard.set(gone, forKey: goneKey)
            let mirrored: [[String: Any]] = all.compactMap { uid, tasks in
                guard imported.contains(uid), let task = tasks.first, let now = open[task.id] else { return nil }
                let due = dueDate(of: now)
                return [
                    "uid": uid,
                    "title": task.title,
                    "due": due.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull(),
                    "hasTime": due != nil && now["isAllDay"] as? Bool != true,
                    "list": names[task.projectId] ?? "TickTick",
                    "projectId": task.projectId,
                ]
            }
            let done = all.filter { !imported.contains($0.key) }.mapValues { $0.filter { $0.state == "done" }.map(\.title) }
            log("synced \(projects.count) lists + Inbox: \(open.count) open tasks, \(mirrored.count) shown in Morph, \(gone.count) removed so far")
            onRefresh(done, ["tasks": mirrored, "gone": gone])
        } catch {
            // Offline, or TickTick is having a moment: try again next time.
            log("sync skipped: \(error.localizedDescription)")
        }
    }

    /// ~/Library/Logs/Morph/ticktick.log
    private static func log(_ line: String) {
        let url = Config.logsDirectory.appendingPathComponent("ticktick.log")
        try? FileManager.default.createDirectory(at: Config.logsDirectory, withIntermediateDirectories: true)
        let entry = Data("\(Date()) \(line)\n".utf8)
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile()
            handle.write(entry)
            try? handle.close()
        } else {
            try? entry.write(to: url)
        }
    }

    private static func tasks(in project: String) async throws -> [[String: Any]] {
        let data = try await call("GET", "project/\(project)/data") as? [String: Any]
        guard let tasks = data?["tasks"] as? [[String: Any]] else { throw NotFound() }
        return tasks
    }

    /// A task as Morph remembers it, from TickTick's JSON.
    private static func stored(from task: [String: Any]) -> Stored? {
        guard let id = task["id"] as? String, let projectId = task["projectId"] as? String else { return nil }
        let title = (task["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Untitled"
        let item = Item(title: title, due: dueDate(of: task), hasTime: task["isAllDay"] as? Bool != true)
        return Stored(id: id, projectId: projectId, title: title, due: signature(item))
    }

    /// Whether two due signatures mean the same: the same minute with a time, the same day without.
    /// (TickTick may hand an all-day date back at another hour than it was sent.)
    private static func sameMoment(_ a: String?, _ b: String?) -> Bool {
        guard let a, let b else { return a == b }
        let (x, y) = (a.split(separator: "|"), b.split(separator: "|"))
        guard x.count == 2, y.count == 2, x[1] == y[1], let p = parseTickTickDate(String(x[0])), let q = parseTickTickDate(String(y[0])) else { return a == b }
        return x[1] == "true" ? abs(p.timeIntervalSince(q)) < 60 : Calendar.current.isDate(p, inSameDayAs: q)
    }

    private static func dueDate(of task: [String: Any]) -> Date? {
        parseTickTickDate(task["dueDate"]) ?? parseTickTickDate(task["startDate"])
    }

    /// "done" (status 2), "gone" (deleted) or nil (open).
    private static func state(of task: Stored) async throws -> String? {
        do {
            let reply = try await call("GET", "project/\(task.projectId)/task/\(task.id)") as? [String: Any]
            if reply?["deleted"] as? Int == 1 { return "gone" }
            return reply?["status"] as? Int == 2 ? "done" : nil
        } catch is NotFound {
            return "gone"
        }
    }

    // MARK: - Waiting for the network

    /// Every two minutes: sends changes that couldn't be sent, then mirrors TickTick (`refresh`).
    static func start() {
        retryTimer?.invalidate()
        retryTimer = Timer.scheduledTimer(withTimeInterval: 120, repeats: true) { _ in
            Task { @MainActor in await refresh() }
        }
        // Once soon after launch too, when the page has had time to load.
        Task {
            try? await Task.sleep(for: .seconds(15))
            await refresh()
        }
    }

    /// Sends what's waiting, oldest first. Throws only when TickTick still can't be reached;
    /// a change TickTick refuses is logged and dropped, so it doesn't block the rest.
    private static func flush() async throws {
        for (uid, change) in pending {
            do {
                if let items = change.items {
                    _ = try await apply(uid: uid, kind: change.kind, items: items, list: change.list, reopen: change.reopen ?? false)
                } else {
                    try await deleteAll(uid)
                }
            } catch where isOffline(error) || !isConnected {
                // Signed out counts as unreachable: the change waits until TickTick is connected again.
                throw error
            } catch {
                NSLog("Morph: TickTick dropped a waiting change: \(error.localizedDescription)")
                // Morph believes this card is in TickTick; say that it isn't.
                let what = change.items?.first?.title ?? "A deleted card"
                Notifier.post(title: "TickTick didn't take a change", body: "\(what): \(error.localizedDescription)")
                pending[uid] = nil
            }
        }
    }

    private static func queue(_ uid: String, _ change: Pending) {
        pending[uid] = change
    }

    private static var pending: [String: Pending] {
        get { decode(UserDefaults.standard.data(forKey: pendingKey)) ?? [:] }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: pendingKey) }
    }

    private static func isOffline(_ error: Error) -> Bool {
        if error is Busy { return true }
        guard let error = error as? URLError else { return false }
        return [.notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed]
            .contains(error.code)
    }

    private static func stored(_ uid: String) -> [Stored] {
        let all: [String: [Stored]] = decode(UserDefaults.standard.data(forKey: tasksKey)) ?? [:]
        return all[uid] ?? []
    }

    private static func remember(_ uid: String, _ tasks: [Stored]) {
        var all: [String: [Stored]] = decode(UserDefaults.standard.data(forKey: tasksKey)) ?? [:]
        all[uid] = tasks.isEmpty ? nil : tasks
        UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: tasksKey)
    }

    private static func decode<T: Decodable>(_ data: Data?) -> T? {
        data.flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    // MARK: - HTTP

    private struct NotFound: Error {}

    /// TickTick is overloaded or down (429, 5xx): like being offline, the change waits.
    private struct Busy: LocalizedError {
        let status: Int
        var errorDescription: String? { "TickTick is busy right now (\(status)). Morph will try again." }
    }

    private static var notConnected: CalendarSync.Failure {
        CalendarSync.Failure(message: "TickTick isn't connected. Connect it from Morph's menu → Connect TickTick…")
    }

    private static func call(_ method: String, _ path: String, _ body: [String: Any]? = nil, retried: Bool = false) async throws -> Any? {
        guard let token = Keychain.get(tokenAccount) else { throw notConnected }
        var request = URLRequest(url: api.appendingPathComponent(path), timeoutInterval: 15)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
        case 200..<300:
            return data.isEmpty ? nil : try? JSONSerialization.jsonObject(with: data)
        case 401:
            if !retried, try await refreshToken() { return try await call(method, path, body, retried: true) }
            Keychain.set(tokenAccount, nil)
            // This can happen in the background sync, where nobody reads the error.
            Notifier.post(title: "TickTick signed Morph out", body: "Reminders go to Apple Reminders until you connect it again from Morph's menu.")
            throw CalendarSync.Failure(message: "TickTick signed Morph out. Connect it again from Morph's menu → Connect TickTick…")
        case 404:
            throw NotFound()
        case let status where status == 429 || status >= 500:
            throw Busy(status: status)
        case let status:
            let detail = String(data: data.prefix(200), encoding: .utf8) ?? ""
            throw CalendarSync.Failure(message: "TickTick answered \(status). \(detail)")
        }
    }

    // MARK: - Connecting (OAuth)

    /// From the menu: asks for the app's client ID and secret the first time, then opens
    /// TickTick's sign-in in the browser. TickTick sends the browser back to ShortcutServer,
    /// which hands the code to `finishSignIn`.
    static func connect() {
        guard let clientID = Config.tickTickClientID ?? askForCredentials() else { return }
        let state = UUID().uuidString
        signInState = state
        var url = URLComponents(string: "https://ticktick.com/oauth/authorize")!
        url.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "scope", value: scope),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "response_type", value: "code"),
        ]
        NSWorkspace.shared.open(url.url!)
    }

    static func disconnect() {
        Keychain.set(tokenAccount, nil)
        Keychain.set(refreshAccount, nil)
        projectIDs = [:]
    }

    /// The browser's return from TickTick; answers with the text for the page it shows.
    static func finishSignIn(_ query: [String: String]) async -> String {
        guard let state = signInState, query["state"] == state else {
            return "This sign-in link is old. Start again from Morph's menu → Connect TickTick…"
        }
        guard let code = query["code"] else {
            return "TickTick didn't let Morph in (\(query["error"] ?? "no code")). Try again from Morph's menu."
        }
        do {
            try await requestToken(["grant_type": "authorization_code", "code": code, "redirect_uri": redirectURI, "scope": scope])
            signInState = nil
            Notifier.post(title: "TickTick connected", body: "Reminders and checklists you save in Morph now go to TickTick.")
            return "TickTick is connected. Reminders and checklists you save in Morph now go to TickTick. You can close this tab."
        } catch {
            return "Morph couldn't finish connecting TickTick: \(error.localizedDescription)"
        }
    }

    /// Uses the refresh token, if TickTick gave one; false if there's none or it didn't work.
    private static func refreshToken() async throws -> Bool {
        guard let refreshToken = Keychain.get(refreshAccount) else { return false }
        do {
            try await requestToken(["grant_type": "refresh_token", "refresh_token": refreshToken])
            return true
        } catch where !isOffline(error) {
            return false
        }
    }

    private static func requestToken(_ form: [String: String]) async throws {
        guard let clientID = Config.tickTickClientID, let secret = clientSecret else {
            throw CalendarSync.Failure(message: "The TickTick client ID or secret is missing.")
        }
        var request = URLRequest(url: tokenURL, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Basic \(Data("\(clientID):\(secret)".utf8).base64EncodedString())", forHTTPHeaderField: "Authorization")
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var body = URLComponents()
        body.queryItems = form.map { URLQueryItem(name: $0.key, value: $0.value) }
        // A form body reads "+" as a space, and URLComponents leaves it as is.
        request.httpBody = Data((body.percentEncodedQuery ?? "").replacingOccurrences(of: "+", with: "%2B").utf8)
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard status == 200, let token = json?["access_token"] as? String else {
            let detail = json?["error_description"] as? String ?? json?["error"] as? String ?? "status \(status)"
            throw CalendarSync.Failure(message: "TickTick refused the sign-in (\(detail)). Check the client ID, secret and redirect URL.")
        }
        Keychain.set(tokenAccount, token)
        if let refreshToken = json?["refresh_token"] as? String { Keychain.set(refreshAccount, refreshToken) }
    }

    private static var clientSecret: String? {
        if let env = ProcessInfo.processInfo.environment["TICKTICK_CLIENT_SECRET"], !env.isEmpty { return env }
        return Keychain.get(secretAccount)
    }

    /// Asks for the client ID and secret of the app registered at developer.ticktick.com.
    private static func askForCredentials() -> String? {
        let id = NSTextField(frame: NSRect(x: 0, y: 30, width: 320, height: 24))
        id.placeholderString = "Client ID"
        let secret = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24))
        secret.placeholderString = "Client Secret"
        let fields = NSView(frame: NSRect(x: 0, y: 0, width: 320, height: 54))
        fields.addSubview(id)
        fields.addSubview(secret)

        let alert = NSAlert()
        alert.messageText = "Connect TickTick"
        alert.informativeText = """
        TickTick lets apps in through an app you register once:

        1. Open developer.ticktick.com, sign in, and go to Manage Apps → + App Name (call it Morph).
        2. Edit it and set OAuth redirect URL to:
           \(redirectURI)
        3. Paste its Client ID and Client Secret here.
        """
        alert.accessoryView = fields
        alert.addButton(withTitle: "Connect")
        alert.addButton(withTitle: "Open Developer Site")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = id
        NSApp.activate(ignoringOtherApps: true)
        while true {
            switch alert.runModal() {
            case .alertFirstButtonReturn:
                let clientID = id.stringValue.trimmingCharacters(in: .whitespaces)
                let clientSecret = secret.stringValue.trimmingCharacters(in: .whitespaces)
                guard !clientID.isEmpty, !clientSecret.isEmpty else { continue }
                UserDefaults.standard.set(clientID, forKey: "TickTickClientID")
                Keychain.set(secretAccount, clientSecret)
                return clientID
            case .alertSecondButtonReturn:
                NSWorkspace.shared.open(URL(string: "https://developer.ticktick.com/manage")!)
            default:
                return nil
            }
        }
    }

    // MARK: - Dates

    /// "2026-09-26T09:00:00+0200", the format TickTick's API takes.
    private static func format(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ssZ"
        return formatter.string(from: date)
    }

    /// TickTick's own dates: "2026-09-27T15:00:00.000+0000".
    private static func parseTickTickDate(_ value: Any?) -> Date? {
        guard let string = value as? String else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        for pattern in ["yyyy-MM-dd'T'HH:mm:ss.SSSZ", "yyyy-MM-dd'T'HH:mm:ssZ"] {
            formatter.dateFormat = pattern
            if let date = formatter.date(from: string) { return date }
        }
        return nil
    }

    private static func date(_ value: Any?) -> Date? {
        guard let string = value as? String else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: string) ?? ISO8601DateFormatter().date(from: string)
    }
}
