import Foundation

/// Central place for all user-configurable values. Reads from environment
/// variables first (useful for development / launch agents), then falls back
/// to `UserDefaults`, then to a hard-coded default.
enum Config {
    static var morphURL: URL {
        URL(string: value(envKey: "MORPH_URL", defaultsKey: "MorphURL", default: "http://localhost:\(morphPort)"))!
    }

    static var layaMCPDir: URL {
        expand(value(envKey: "LAYA_MCP_DIR", defaultsKey: "LayaMCPDir", default: "~/Documents/dev/Johan/laya-mcp"))
    }

    static var morphDir: URL {
        expand(value(envKey: "MORPH_DIR", defaultsKey: "MorphDir", default: "~/Documents/dev/Johan/morph"))
    }

    /// The calendar Morph writes events to, by name; nil picks the first Outlook (Exchange) calendar.
    static var calendarName: String? {
        let name = value(envKey: "MORPH_CALENDAR", defaultsKey: "CalendarName", default: "")
        return name.isEmpty ? nil : name
    }

    /// The Reminders list for reminder cards, by name; nil uses the default list.
    static var remindersList: String? {
        let name = value(envKey: "MORPH_REMINDERS_LIST", defaultsKey: "RemindersList", default: "")
        return name.isEmpty ? nil : name
    }

    /// The Reminders (or TickTick) list checklist items go to; Morph creates it if it doesn't exist.
    static var checklistList: String {
        value(envKey: "MORPH_CHECKLIST_LIST", defaultsKey: "ChecklistList", default: "Morph")
    }

    /// Where reminder and checklist cards go: "auto" (TickTick once connected, else Reminders),
    /// "reminders", "ticktick" or "both".
    static var tasksTo: String {
        value(envKey: "MORPH_TASKS_TO", defaultsKey: "TasksTo", default: "auto").lowercased()
    }

    /// The TickTick list for reminder cards, by name; nil uses the Inbox. Checklists go to
    /// `checklistList` there too.
    static var tickTickList: String? {
        let name = value(envKey: "MORPH_TICKTICK_LIST", defaultsKey: "TickTickList", default: "")
        return name.isEmpty ? nil : name
    }

    /// The client ID of the app registered at developer.ticktick.com (its secret is in the keychain).
    static var tickTickClientID: String? {
        let id = value(envKey: "TICKTICK_CLIENT_ID", defaultsKey: "TickTickClientID", default: "")
        return id.isEmpty ? nil : id
    }

    /// The Reminders list the iPhone Shortcut drops text into; Morph files and empties it.
    static var inboxList: String {
        value(envKey: "MORPH_INBOX_LIST", defaultsKey: "InboxList", default: "Morph Inbox")
    }

    static var layaPort: UInt16 { port(envKey: "LAYA_PORT", defaultsKey: "LayaPort", default: 8766) }
    /// Where the iPhone Shortcut reaches the Mac app (ShortcutServer).
    static var shortcutPort: UInt16 { port(envKey: "MORPH_SHORTCUT_PORT", defaultsKey: "ShortcutPort", default: 3939) }
    static var morphPort: UInt16 { port(envKey: "MORPH_PORT", defaultsKey: "MorphPort", default: 3000) }

    private static func port(envKey: String, defaultsKey: String, default fallback: UInt16) -> UInt16 {
        UInt16(value(envKey: envKey, defaultsKey: defaultsKey, default: String(fallback))) ?? fallback
    }

    static var layaStatusURL: URL {
        URL(string: "http://127.0.0.1:\(layaPort)/status")!
    }

    static var logsDirectory: URL {
        let base = FileManager.default.homeDirectoryForCurrentUser
        return base.appendingPathComponent("Library/Logs/Morph", isDirectory: true)
    }

    private static func value(envKey: String, defaultsKey: String, default fallback: String) -> String {
        if let env = ProcessInfo.processInfo.environment[envKey], !env.isEmpty {
            return env
        }
        if let stored = UserDefaults.standard.string(forKey: defaultsKey), !stored.isEmpty {
            return stored
        }
        return fallback
    }

    private static func expand(_ path: String) -> URL {
        URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
    }
}
