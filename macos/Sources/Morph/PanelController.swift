import AppKit
import WebKit

/// Borderless windows can't become key by default, so they never receive keystrokes.
/// This opts in, so typing goes into the panel's text box.
final class KeyablePanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }

    /// A non-activating panel doesn't reliably reach the main menu, so the standard edit
    /// shortcuts are sent straight to the focused view (the web view's text box).
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        let key = event.charactersIgnoringModifiers?.lowercased() ?? ""
        let action: Selector?
        switch (flags, key) {
        case ([.command], "a"): action = #selector(NSText.selectAll(_:))
        case ([.command], "c"): action = #selector(NSText.copy(_:))
        case ([.command], "v"): action = #selector(NSText.paste(_:))
        case ([.command], "x"): action = #selector(NSText.cut(_:))
        case ([.command], "z"): action = Selector(("undo:"))
        case ([.command, .shift], "z"): action = Selector(("redo:"))
        default: action = nil
        }
        if let action, NSApp.sendAction(action, to: nil, from: self) { return true }
        return super.performKeyEquivalent(with: event)
    }
}

/// A borderless, floating Spotlight-style panel hosting the Morph web app.
@MainActor
final class PanelController: NSObject, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private let panel: KeyablePanel
    private let webView: WKWebView
    private let statusLabel: NSTextField
    private var retryTimer: Timer?
    private var hasLoadedOnce = false

    private static let panelSize = NSSize(width: 760, height: 560)

    override init() {
        let config = WKWebViewConfiguration()
        // Integration hook: the web app calls `window.webkit.messageHandlers.morph.postMessage(…)`
        // with "hide" to close the panel, or {type: "notify", title, body} for a native notification.
        // `morphCalendar` answers {action: "save", event, onlyIfAdded?}, {action: "remove", uid} and {action: "busy", start, end}
        // (CalendarSync), and {action: "saveReminders", uid, kind, items} / {action: "removeReminders", uid} (TaskSync: Reminders and/or TickTick),
        // and {action: "completeTasks", uid} (TickTickSync).
        let contentController = WKUserContentController()
        config.userContentController = contentController
        // The panel is hidden most of the time, and WebKit throttles hidden pages' timers by
        // default, so reminder and timer alerts came late or not at all. Keep them running.
        config.preferences.inactiveSchedulingPolicy = .none
        webView = WKWebView(frame: NSRect(origin: .zero, size: Self.panelSize), configuration: config)
        webView.setValue(false, forKey: "drawsBackground") // avoid white flash before page loads
        webView.translatesAutoresizingMaskIntoConstraints = false

        statusLabel = NSTextField(labelWithString: "Starting Morph\u{2026}")
        statusLabel.font = .systemFont(ofSize: 15, weight: .medium)
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.alignment = .center
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        panel = KeyablePanel(
            contentRect: NSRect(origin: .zero, size: Self.panelSize),
            styleMask: [.borderless, .fullSizeContentView, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        super.init()

        webView.navigationDelegate = self
        contentController.add(self, name: "morph")
        contentController.addScriptMessageHandler(self, contentWorld: .page, name: "morphCalendar")

        configurePanel()
        layoutContent()
    }

    private func configurePanel() {
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.isMovableByWindowBackground = true
        panel.hidesOnDeactivate = false
        panel.delegate = self
        panel.isReleasedWhenClosed = false

        let container = NSVisualEffectView(frame: panel.contentView!.bounds)
        container.material = .hudWindow
        container.blendingMode = .behindWindow
        container.state = .active
        container.wantsLayer = true
        container.layer?.cornerRadius = 16
        container.layer?.masksToBounds = true
        container.autoresizingMask = [.width, .height]
        panel.contentView = container
    }

    private func layoutContent() {
        guard let content = panel.contentView else { return }
        content.addSubview(statusLabel)
        content.addSubview(webView)
        webView.isHidden = true

        NSLayoutConstraint.activate([
            statusLabel.centerXAnchor.constraint(equalTo: content.centerXAnchor),
            statusLabel.centerYAnchor.constraint(equalTo: content.centerYAnchor),

            webView.topAnchor.constraint(equalTo: content.topAnchor),
            webView.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: content.trailingAnchor),
        ])
    }

    // MARK: - Show / hide

    func toggle() {
        if panel.isVisible {
            hide()
        } else {
            show()
        }
    }

    func show() {
        positionOnActiveScreen()
        loadIfNeeded()
        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
        // Keyboard focus to the web view, then to the page's text box.
        panel.makeFirstResponder(webView)
        focusInput()
        // Something checked off in TickTick on the phone shows as done when you look.
        Task { await TickTickSync.refresh(soon: true) }
    }

    /// Hands the page what changed in TickTick (see TickTickSync.onRefresh).
    func report(done: [String: [String]], mirror: [String: Any]) {
        guard hasLoadedOnce else { return }
        Task {
            let script = "window.morphTasksDone?.(done); window.morphTickTickMirror?.(mirror);"
            _ = try? await webView.callAsyncJavaScript(script, arguments: ["done": done, "mirror": mirror], contentWorld: .page)
        }
    }

    func hide() {
        retryTimer?.invalidate()
        panel.orderOut(nil)
    }

    private func positionOnActiveScreen() {
        let mouseLocation = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { $0.frame.contains(mouseLocation) } ?? NSScreen.main
        guard let frame = screen?.visibleFrame else { return }
        let size = Self.panelSize
        let origin = NSPoint(
            x: frame.midX - size.width / 2,
            y: frame.midY - size.height / 2
        )
        panel.setFrame(NSRect(origin: origin, size: size), display: true)
    }

    private func focusInput() {
        guard hasLoadedOnce else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            guard let self, self.panel.isVisible else { return }
            self.panel.makeFirstResponder(self.webView)
            self.webView.evaluateJavaScript("document.querySelector('input')?.focus();")
        }
    }

    // MARK: - Loading with a native "starting" state

    /// Saves `text` as a card through the page (see `ingest` in Morph.tsx), loading it first
    /// if it hasn't loaded yet. For the iPhone Shortcut.
    func ingest(_ text: String, writtenAt: Date? = nil) async throws -> [String: Any] {
        loadIfNeeded()
        for _ in 0..<60 where !hasLoadedOnce {
            try await Task.sleep(for: .milliseconds(500))
        }
        guard hasLoadedOnce else { throw ShortcutError(message: "Morph is still starting. Try again in a moment.") }
        let script = "if (!window.morphIngest) throw new Error('the page is still starting'); return await window.morphIngest(text, writtenAt ?? undefined);"
        let arguments: [String: Any] = ["text": text, "writtenAt": writtenAt.map { $0.timeIntervalSince1970 * 1000 } ?? NSNull()]
        let result = try await webView.callAsyncJavaScript(script, arguments: arguments, contentWorld: .page)
        return result as? [String: Any] ?? [:]
    }

    struct ShortcutError: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    /// Loads the page without showing the panel, so alerts and the Shortcut work from launch.
    func loadIfNeeded() {
        guard !hasLoadedOnce else { return }
        attemptLoad()
    }

    private func attemptLoad() {
        Task {
            let reachable = await Services.isReachable(url: Config.morphURL)
            if reachable {
                self.webView.load(URLRequest(url: Config.morphURL))
            } else {
                await MainActor.run {
                    self.scheduleRetry()
                }
            }
        }
    }

    private func scheduleRetry() {
        retryTimer?.invalidate()
        retryTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: false) { [weak self] _ in
            Task { @MainActor in self?.attemptLoad() }
        }
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        hasLoadedOnce = true
        statusLabel.isHidden = true
        webView.isHidden = false
        focusInput()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        scheduleRetry()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        scheduleRetry()
    }

    // MARK: - NSWindowDelegate

    func windowDidResignKey(_ notification: Notification) {
        hide()
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let body = message.body as? String, body == "hide" || body == "close" {
            hide()
        } else if let body = message.body as? [String: Any], body["type"] as? String == "notify" {
            // {type: "notify", title, body}: a reminder or timer came due in the page.
            Notifier.post(title: body["title"] as? String ?? "Morph", body: body["body"] as? String ?? "")
        }
    }

    // MARK: - WKScriptMessageHandlerWithReply

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard let body = message.body as? [String: Any] else { return (nil, "Unexpected message") }
        do {
            switch body["action"] as? String {
            case "save":
                var event = body["event"] as? [String: Any] ?? [:]
                event["onlyIfAdded"] = body["onlyIfAdded"]
                let calendar = try await CalendarSync.save(event)
                return (["calendar": calendar as Any? ?? NSNull()], nil)
            case "busy":
                return (["events": CalendarSync.busy(body)], nil)
            case "remove":
                try CalendarSync.remove(uid: body["uid"] as? String ?? "")
                return (["ok": true], nil)
            case "saveReminders":
                let list = try await TaskSync.save(
                    uid: body["uid"] as? String ?? "",
                    kind: body["kind"] as? String ?? "reminder",
                    items: body["items"] as? [[String: Any]] ?? [],
                    list: body["list"] as? String
                )
                return (["list": list], nil)
            case "completeTasks":
                try await TickTickSync.complete(uid: body["uid"] as? String ?? "")
                return (["ok": true], nil)
            case "removeReminders":
                try await TaskSync.remove(uid: body["uid"] as? String ?? "")
                return (["ok": true], nil)
            default:
                return (nil, "Unknown action")
            }
        } catch {
            return (nil, error.localizedDescription)
        }
    }
}
