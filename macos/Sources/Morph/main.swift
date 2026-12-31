import AppKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var panelController: PanelController?
    private var statusMenu: StatusMenu?
    private var hotKey: HotKey?
    private var shortcutServer: ShortcutServer?
    private var inbox: Inbox?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        NSApp.mainMenu = Self.makeMainMenu()

        let panel = PanelController()
        panelController = panel

        let key = HotKey { [weak panel] in
            panel?.toggle()
        }
        hotKey = key

        statusMenu = StatusMenu(hotKeyLabel: key.description) { [weak panel] in
            panel?.show()
        }

        Services.shared.startAll()
        CalendarSync.logCalendars("launch")

        // Load the page right away (it retries until Morph is up), so reminders alert and the
        // iPhone Shortcut works without opening the panel first.
        panel.loadIfNeeded()
        let inbox = Inbox { [weak panel] text, writtenAt in
            guard let panel else { return [:] }
            return try await panel.ingest(text, writtenAt: writtenAt)
        }
        inbox.start()
        self.inbox = inbox
        let server = ShortcutServer(
            ingest: { [weak inbox] text in
                guard let inbox else { return [:] }
                return try await inbox.direct(text)
            },
            call: { [weak panel] action, args in
                guard let panel else { return Data("null".utf8) }
                return try await panel.call(action, args: args)
            }
        )
        server.start()
        shortcutServer = server
        TickTickSync.onRefresh = { [weak panel] done, mirror in panel?.report(done: done, mirror: mirror) }
        TickTickSync.start()
    }

    /// A menu bar app has no menus by default, and AppKit routes ⌘A, ⌘C, ⌘V, ⌘X, ⌘Z through
    /// menu key equivalents. This invisible main menu gives the panel the standard edit shortcuts.
    private static func makeMainMenu() -> NSMenu {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Hide Morph", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit Morph", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)

        return main
    }

    func applicationWillTerminate(_ notification: Notification) {
        shortcutServer?.stop()
        Services.shared.stopAll()
    }

    /// Opening Morph while it's already running (Finder, Spotlight, `open -a Morph`) shows the panel.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        panelController?.show()
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
