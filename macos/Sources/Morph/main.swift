import AppKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var panelController: PanelController?
    private var statusMenu: StatusMenu?
    private var hotKey: HotKey?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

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
    }

    func applicationWillTerminate(_ notification: Notification) {
        Services.shared.stopAll()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
