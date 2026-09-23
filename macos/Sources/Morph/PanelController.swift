import AppKit
import WebKit

/// A borderless, floating Spotlight-style panel hosting the Morph web app.
@MainActor
final class PanelController: NSObject, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private let panel: NSPanel
    private let webView: WKWebView
    private let statusLabel: NSTextField
    private var retryTimer: Timer?
    private var hasLoadedOnce = false

    private static let panelSize = NSSize(width: 760, height: 560)

    override init() {
        let config = WKWebViewConfiguration()
        // Integration hook: the web app calls `window.webkit.messageHandlers.morph.postMessage(…)`
        // with "hide" to close the panel, or {type: "notify", title, body} for a native notification.
        let contentController = WKUserContentController()
        config.userContentController = contentController
        webView = WKWebView(frame: NSRect(origin: .zero, size: Self.panelSize), configuration: config)
        webView.setValue(false, forKey: "drawsBackground") // avoid white flash before page loads
        webView.translatesAutoresizingMaskIntoConstraints = false

        statusLabel = NSTextField(labelWithString: "Starting Morph\u{2026}")
        statusLabel.font = .systemFont(ofSize: 15, weight: .medium)
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.alignment = .center
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        panel = NSPanel(
            contentRect: NSRect(origin: .zero, size: Self.panelSize),
            styleMask: [.borderless, .fullSizeContentView, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        super.init()

        webView.navigationDelegate = self
        contentController.add(self, name: "morph")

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
        panel.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        focusInput()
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
            self?.webView.evaluateJavaScript("document.querySelector('input')?.focus();")
        }
    }

    // MARK: - Loading with a native "starting" state

    private func loadIfNeeded() {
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
}
