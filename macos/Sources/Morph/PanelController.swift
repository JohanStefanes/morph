import AppKit
import WebKit

/// Borderless windows can't become key by default, so they never receive keystrokes.
/// This opts in, so typing goes into the panel's text box.
final class KeyablePanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }

    /// The window hugs the island exactly where PanelController puts it; don't let AppKit nudge it.
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect { frameRect }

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

/// A borderless panel hosting the Morph web app as a liquid island in the middle of the screen.
/// The page draws the island and animates it (MorphIsland.tsx); this window only hugs it:
/// centred, its top fixed in the upper part of the screen, as tall as the page says.
@MainActor
final class PanelController: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private let panel: KeyablePanel
    private let webView: WKWebView
    private let statusLabel: NSTextField
    private var retryTimer: Timer?
    private var hasLoadedOnce = false
    /// While the file picker is open the panel loses key, which would otherwise hide it.
    private var pickingFile = false
    /// The page is folding the island back into the notch; the window orders out when it's done.
    private var closing = false
    private var activeScreen: NSScreen?

    private static let panelSize = NSSize(width: 760, height: 560)
    /// Island width (620) plus room on both sides for its shadow and its bouncy overshoot.
    private static let islandWindowWidth: CGFloat = 840

    override init() {
        let config = WKWebViewConfiguration()
        // Integration hook: the web app calls `window.webkit.messageHandlers.morph.postMessage(…)`
        // with "hide" to close the panel, or {type: "notify", title, body} for a native notification.
        // `morphCalendar` answers {action: "save", event, onlyIfAdded?}, {action: "remove", uid} and {action: "busy", start, end}
        // (CalendarSync), and {action: "saveReminders", uid, kind, items} / {action: "removeReminders", uid} (TaskSync: Reminders and/or TickTick),
        // and {action: "completeTasks", uid} (TaskSync: Reminders and/or TickTick).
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
        webView.uiDelegate = self
        contentController.add(self, name: "morph")
        contentController.addScriptMessageHandler(self, contentWorld: .page, name: "morphCalendar")

        configurePanel()
        layoutContent()
    }

    private func configurePanel() {
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.isMovableByWindowBackground = false
        panel.hidesOnDeactivate = false
        panel.delegate = self
        panel.isReleasedWhenClosed = false

        // No frame, material or shadow: the page fades its own edges into the desktop.
        let container = NSView(frame: panel.contentView!.bounds)
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor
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
        closing = false
        positionOnActiveScreen()
        loadIfNeeded()
        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
        // Keyboard focus to the web view, then to the page's text box.
        panel.makeFirstResponder(webView)
        openIsland()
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

    /// Asks the page to fold the island back into the notch; the window orders out once it has
    /// (the page posts "closed"), or after a moment if the page doesn't answer.
    func hide() {
        retryTimer?.invalidate()
        guard panel.isVisible, !closing else { return }
        guard hasLoadedOnce else { panel.orderOut(nil); return }
        closing = true
        webView.evaluateJavaScript("window.morphPanel ? window.morphPanel.close() : window.webkit.messageHandlers.morph.postMessage('closed')")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { [weak self] in self?.finishClose() }
    }

    private func finishClose() {
        guard closing else { return }
        closing = false
        panel.orderOut(nil)
    }

    private func positionOnActiveScreen() {
        let mouseLocation = NSEvent.mouseLocation
        guard let screen = NSScreen.screens.first(where: { $0.frame.contains(mouseLocation) }) ?? NSScreen.main else { return }
        activeScreen = screen
        // Full height while opening; the page shrinks it to the island once it has settled.
        setIslandFrame(height: maxWindowHeight(for: screen))
    }

    private func maxWindowHeight(for screen: NSScreen) -> CGFloat {
        min(windowTop(for: screen) - screen.visibleFrame.minY, 760)
    }

    private func setIslandFrame(height: CGFloat) {
        guard let screen = activeScreen else { return }
        let h = min(height, maxWindowHeight(for: screen))
        let w = Self.islandWindowWidth
        panel.setFrame(NSRect(x: screen.visibleFrame.midX - w / 2, y: windowTop(for: screen) - h, width: w, height: h), display: true)
    }

    /// The window's top edge stays put, so the input never moves while cards come and go.
    private func windowTop(for screen: NSScreen) -> CGFloat {
        screen.visibleFrame.maxY - screen.visibleFrame.height * 0.14
    }

    private func openIsland() {
        guard hasLoadedOnce, panel.isVisible, let screen = activeScreen else { return }
        webView.evaluateJavaScript("window.morphPanel?.open({maxHeight: \(Int(maxWindowHeight(for: screen)))})")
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
        try await waitForPage()
        let script = "if (!window.morphIngest) throw new Error('the page is still starting'); return await window.morphIngest(text, writtenAt ?? undefined);"
        let arguments: [String: Any] = ["text": text, "writtenAt": writtenAt.map { $0.timeIntervalSince1970 * 1000 } ?? NSNull()]
        let result = try await webView.callAsyncJavaScript(script, arguments: arguments, contentWorld: .page)
        return result as? [String: Any] ?? [:]
    }

    /// Runs `action` on the saved list through the page (`window.morphApi` in Morph.tsx), for the
    /// Morph MCP server. Answers with the JSON the page returns.
    func call(_ action: String, args: String) async throws -> Data {
        try await waitForPage()
        let script = "if (!window.morphApi) throw new Error('the page is still starting'); return JSON.stringify(await window.morphApi(action, JSON.parse(args)) ?? null);"
        let result = try await webView.callAsyncJavaScript(script, arguments: ["action": action, "args": args], contentWorld: .page)
        return Data((result as? String ?? "null").utf8)
    }

    private func waitForPage() async throws {
        loadIfNeeded()
        for _ in 0..<60 where !hasLoadedOnce {
            try await Task.sleep(for: .milliseconds(500))
        }
        guard hasLoadedOnce else { throw ShortcutError(message: "Morph is still starting. Try again in a moment.") }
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
            switch await Services.morphPage(at: Config.morphURL) {
            case .morph:
                self.webView.load(URLRequest(url: Config.morphURL))
            case .somethingElse:
                // Another project's dev server on Morph's port: don't show it in the panel.
                self.statusLabel.stringValue = "Port \(Config.morphPort) is used by another app. Stop it, or set MorphPort."
                self.scheduleRetry()
            case .nothing:
                self.scheduleRetry()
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
        openIsland()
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
        if !pickingFile { hide() }
    }

    // MARK: - WKUIDelegate

    /// `<input type="file">` (Import cards): WebKit leaves the picker to the app.
    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor ([URL]?) -> Void
    ) {
        let picker = NSOpenPanel()
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.canChooseDirectories = parameters.allowsDirectories
        picker.canChooseFiles = true
        picker.level = .modalPanel
        pickingFile = true
        NSApp.activate(ignoringOtherApps: true)
        picker.begin { [weak self] response in
            completionHandler(response == .OK ? picker.urls : nil)
            guard let self else { return }
            self.pickingFile = false
            self.panel.makeKeyAndOrderFront(nil)
        }
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let body = message.body as? String, body == "hide" || body == "close" {
            hide()
        } else if let body = message.body as? String, body == "closed" {
            finishClose()
        } else if let body = message.body as? [String: Any], body["type"] as? String == "island",
                  let height = body["height"] as? Double {
            // {type: "island", height}: the island's current height plus its shadow room.
            if !closing { setIslandFrame(height: height) }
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
                    list: body["list"] as? String,
                    reopen: body["reopen"] as? Bool == true
                )
                return (["list": list], nil)
            case "completeTasks":
                try await TaskSync.complete(uid: body["uid"] as? String ?? "")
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
