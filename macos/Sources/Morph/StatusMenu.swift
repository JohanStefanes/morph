import AppKit
import ServiceManagement
import Combine

/// Builds and maintains the menu bar item and its dropdown menu.
@MainActor
final class StatusMenu: NSObject, NSMenuDelegate {
    private let statusItem: NSStatusItem
    private let menu = NSMenu()

    private let layaItem = NSMenuItem(title: "Laya: \u{2026}", action: nil, keyEquivalent: "")
    private let morphItem = NSMenuItem(title: "Morph: \u{2026}", action: nil, keyEquivalent: "")
    private let tickTickItem = NSMenuItem(title: "Connect TickTick\u{2026}", action: #selector(toggleTickTick), keyEquivalent: "")
    private let launchAtLoginItem = NSMenuItem(title: "Launch at Login", action: #selector(toggleLaunchAtLogin), keyEquivalent: "")
    private let openItem: NSMenuItem

    private let services = Services.shared
    private var cancellables = Set<AnyCancellable>()

    private let onOpen: () -> Void

    init(hotKeyLabel: String, onOpen: @escaping () -> Void) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        openItem = NSMenuItem(title: "Open Morph  \(hotKeyLabel)", action: #selector(openMorph), keyEquivalent: "")
        self.onOpen = onOpen
        super.init()

        if let button = statusItem.button {
            button.image = NSImage(systemSymbolName: "sparkles.rectangle.stack", accessibilityDescription: "Morph")
        }

        buildMenu()
        statusItem.menu = menu
        menu.delegate = self

        observeServices()
        syncLaunchAtLoginState()
    }

    private func buildMenu() {
        openItem.target = self
        menu.addItem(openItem)

        menu.addItem(.separator())

        layaItem.isEnabled = false
        morphItem.isEnabled = false
        menu.addItem(layaItem)
        menu.addItem(morphItem)

        menu.addItem(.separator())

        let restart = NSMenuItem(title: "Restart Services", action: #selector(restartServices), keyEquivalent: "")
        restart.target = self
        menu.addItem(restart)

        let openBrowser = NSMenuItem(title: "Open in Browser", action: #selector(openInBrowser), keyEquivalent: "")
        openBrowser.target = self
        menu.addItem(openBrowser)

        let openLogs = NSMenuItem(title: "Open Logs Folder", action: #selector(openLogsFolder), keyEquivalent: "")
        openLogs.target = self
        menu.addItem(openLogs)

        let shortcut = NSMenuItem(title: "iPhone Shortcut\u{2026}", action: #selector(showShortcutSetup), keyEquivalent: "")
        shortcut.target = self
        menu.addItem(shortcut)

        tickTickItem.target = self
        menu.addItem(tickTickItem)

        menu.addItem(.separator())

        launchAtLoginItem.target = self
        menu.addItem(launchAtLoginItem)

        menu.addItem(.separator())

        let quit = NSMenuItem(title: "Quit Morph", action: #selector(quit), keyEquivalent: "q")
        quit.target = self
        menu.addItem(quit)
    }

    private func observeServices() {
        services.$layaState
            .combineLatest(services.$morphState)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] laya, morph in
                self?.layaItem.title = "Laya: \(Self.label(for: laya))"
                self?.morphItem.title = "Morph: \(Self.label(for: morph))"
            }
            .store(in: &cancellables)
    }

    private static func label(for state: ServiceState) -> String {
        switch state {
        case .stopped: return "stopped"
        case .starting: return "starting\u{2026}"
        case .ready: return "ready"
        }
    }

    private func syncLaunchAtLoginState() {
        launchAtLoginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    }

    // MARK: - Actions

    @objc private func openMorph() {
        onOpen()
    }

    @objc private func restartServices() {
        services.restartAll()
    }

    @objc private func openInBrowser() {
        NSWorkspace.shared.open(Config.morphURL)
    }

    /// The address and key the iPhone Shortcut needs; "Copy Key" puts the key on the clipboard,
    /// which reaches the iPhone through Universal Clipboard.
    @objc private func showShortcutSetup() {
        let alert = NSAlert()
        alert.messageText = "iPhone Shortcut"
        alert.informativeText = """
        The Shortcut sends text to this Mac, and Morph saves it like something you typed. \
        Your iPhone needs to be on the same Wi-Fi, and this Mac needs to be awake.

        Address: \(ShortcutServer.address)
        Key: \(ShortcutServer.key)
        """
        alert.addButton(withTitle: "Copy Key")
        alert.addButton(withTitle: "Copy Address")
        alert.addButton(withTitle: "Done")
        NSApp.activate(ignoringOtherApps: true)
        let value: String
        switch alert.runModal() {
        case .alertFirstButtonReturn: value = ShortcutServer.key
        case .alertSecondButtonReturn: value = ShortcutServer.address
        default: return
        }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(value, forType: .string)
    }

    /// Connects TickTick (reminders and checklists then go there), or disconnects it.
    @objc private func toggleTickTick() {
        if TickTickSync.isConnected {
            TickTickSync.disconnect()
        } else {
            TickTickSync.connect()
        }
    }

    private func syncTickTickItem() {
        tickTickItem.title = TickTickSync.isConnected ? "Disconnect TickTick" : "Connect TickTick\u{2026}"
    }

    @objc private func openLogsFolder() {
        NSWorkspace.shared.open(Config.logsDirectory)
    }

    @objc private func toggleLaunchAtLogin() {
        do {
            if SMAppService.mainApp.status == .enabled {
                try SMAppService.mainApp.unregister()
            } else {
                try SMAppService.mainApp.register()
            }
        } catch {
            NSLog("Morph: Launch at Login toggle failed: \(error)")
        }
        syncLaunchAtLoginState()
    }

    @objc private func quit() {
        services.stopAll()
        NSApp.terminate(nil)
    }

    // MARK: - NSMenuDelegate

    func menuWillOpen(_ menu: NSMenu) {
        syncLaunchAtLoginState()
        syncTickTickItem()
    }
}
