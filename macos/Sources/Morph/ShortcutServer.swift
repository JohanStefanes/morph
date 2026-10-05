import Foundation
import SystemConfiguration

/// A tiny HTTP server for the iPhone Shortcut: `POST /add` with `{"text": "…"}` and the header
/// `Authorization: Bearer <key>` saves the text as the card Morph would pick, exactly as if it
/// had been typed into the panel, and answers `{"message": "Reminder: Call the bank · …"}`.
/// `POST /api` with `{"action": "list", "args": {…}}` and the same key is for the Morph MCP server
/// (mcp/): it runs the action on the saved list and answers `{"ok": true, "result": …}`.
/// `GET /ping` answers without a key, and `GET /ticktick/callback` finishes connecting TickTick.
/// Listens on `ShortcutPort` (3939) on the local network.
@MainActor
final class ShortcutServer {
    typealias Ingest = (String) async throws -> [String: Any]
    typealias Call = (String, String) async throws -> Data

    private let ingest: Ingest
    private let call: Call
    private var listener: Int32 = -1
    private var source: DispatchSourceRead?
    private static let queue = DispatchQueue(label: "morph.shortcut-server", attributes: .concurrent)

    init(ingest: @escaping Ingest, call: @escaping Call) {
        self.ingest = ingest
        self.call = call
    }

    /// The secret the Shortcut sends; made once and kept in UserDefaults.
    static var key: String {
        if let key = UserDefaults.standard.string(forKey: "ShortcutKey"), !key.isEmpty { return key }
        var bytes = [UInt8](repeating: 0, count: 24)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let key = Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        UserDefaults.standard.set(key, forKey: "ShortcutKey")
        return key
    }

    /// Where the iPhone reaches this Mac on the local network, e.g. http://macjko.local:3939.
    static var address: String {
        let name = (SCDynamicStoreCopyLocalHostName(nil) as String?) ?? "localhost"
        return "http://\(name).local:\(Config.shortcutPort)"
    }

    /// A plain BSD socket on every interface, IPv4 and IPv6. (Network.framework's NWListener
    /// never sees connections that arrive over Tailscale, so it can't be used here.)
    func start() {
        let fd = socket(AF_INET6, SOCK_STREAM, 0)
        guard fd >= 0 else { return Self.log("socket failed: \(errno)") }
        var on: Int32 = 1, off: Int32 = 0
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, IPPROTO_IPV6, IPV6_V6ONLY, &off, socklen_t(MemoryLayout<Int32>.size))
        var addr = sockaddr_in6()
        addr.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size)
        addr.sin6_family = sa_family_t(AF_INET6)
        addr.sin6_port = Config.shortcutPort.bigEndian
        addr.sin6_addr = in6addr_any
        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in6>.size)) }
        }
        guard bound == 0, listen(fd, 16) == 0 else {
            close(fd)
            return Self.log("could not listen on \(Config.shortcutPort): errno \(errno)")
        }
        listener = fd
        let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: Self.queue)
        // The server lives as long as the app, so holding it strongly here is fine.
        let server = self
        source.setEventHandler {
            let client = accept(fd, nil, nil)
            guard client >= 0 else { return }
            Self.queue.async { server.serve(client) }
        }
        source.setCancelHandler { close(fd) }
        source.resume()
        self.source = source
        Self.log("listening on \(Self.address)")
    }

    func stop() {
        source?.cancel()
        source = nil
        listener = -1
    }

    // MARK: - HTTP

    private struct Request {
        let method: String
        let path: String
        let headers: [String: String]
        let body: Data
    }

    /// Reads one request (headers plus `Content-Length` bytes of body), answers it, closes.
    private nonisolated func serve(_ client: Int32) {
        var timeout = timeval(tv_sec: 10, tv_usec: 0)
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
        var nosigpipe: Int32 = 1
        setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &nosigpipe, socklen_t(MemoryLayout<Int32>.size))
        var buffer = Data()
        var chunk = [UInt8](repeating: 0, count: 16 * 1024)
        while buffer.count < 256 * 1024 {
            if let request = Self.parse(buffer) {
                Task { @MainActor in
                    let response = await self.respond(request)
                    Self.queue.async { Self.send(client, response) }
                }
                return
            }
            let n = read(client, &chunk, chunk.count)
            if n <= 0 { break }
            buffer.append(chunk, count: n)
        }
        close(client)
    }

    private nonisolated static func parse(_ data: Data) -> Request? {
        guard let end = data.range(of: Data("\r\n\r\n".utf8)) else { return nil }
        guard let head = String(data: data[..<end.lowerBound], encoding: .utf8) else { return nil }
        let lines = head.components(separatedBy: "\r\n")
        let start = lines.first?.split(separator: " ").map(String.init) ?? []
        guard start.count >= 2 else { return nil }
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        let length = Int(headers["content-length"] ?? "") ?? 0
        let body = data[end.upperBound...]
        guard body.count >= length else { return nil }
        return Request(method: start[0], path: start[1], headers: headers, body: Data(body.prefix(length)))
    }

    private func respond(_ request: Request) async -> Data {
        let parts = URLComponents(string: request.path)
        // TickTick sends the browser back here after "Connect TickTick…" (see TickTickSync).
        if request.method == "GET", parts?.path == "/ticktick/callback" {
            let query = Dictionary((parts?.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
            return Self.page(await TickTickSync.finishSignIn(query))
        }
        if request.method == "POST", parts?.path == "/api" {
            return await api(request)
        }
        let (status, json) = await handle(request)
        return Self.response(status, json)
    }

    private func handle(_ request: Request) async -> (Int, [String: Any]) {
        let path = request.path.split(separator: "?").first.map(String.init) ?? request.path
        switch (request.method, path) {
        case ("GET", "/ping"):
            return (200, ["ok": true, "message": "Morph is running."])
        case ("POST", "/add"):
            guard request.headers["authorization"] == "Bearer \(Self.key)" else {
                return (401, ["message": "Wrong key. Copy it again from Morph's menu → iPhone Shortcut."])
            }
            let text = Self.text(from: request.body).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { return (400, ["message": "Nothing to add."]) }
            do {
                var reply = try await ingest(text)
                reply["message"] = Self.message(reply)
                Self.log("added \"\(text.prefix(60))\" → \(reply["card"] ?? "?")")
                return (200, reply)
            } catch {
                Self.log("add failed: \(error.localizedDescription)")
                return (503, ["message": "Morph couldn't add it: \(error.localizedDescription)"])
            }
        default:
            return (404, ["message": "Not found"])
        }
    }

    /// One action for the MCP server. The page's JSON goes back as `result` without being re-read.
    private func api(_ request: Request) async -> Data {
        guard request.headers["authorization"] == "Bearer \(Self.key)" else {
            return Self.response(401, ["ok": false, "message": "Wrong key."])
        }
        guard let body = try? JSONSerialization.jsonObject(with: request.body) as? [String: Any],
              let action = body["action"] as? String
        else { return Self.response(400, ["ok": false, "message": "Expected {\"action\": …, \"args\": {…}}"]) }
        let args = body["args"].flatMap { try? JSONSerialization.data(withJSONObject: $0) }.flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        do {
            let result = try await call(action, args)
            Self.log("api \(action)")
            let json = Data(#"{"ok":true,"result":"#.utf8) + result + Data("}".utf8)
            return Self.response(200, raw: json)
        } catch {
            // WKWebView wraps the page's error; its message is the part worth showing.
            let message = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
            Self.log("api \(action) failed: \(message)")
            return Self.response(400, ["ok": false, "message": message])
        }
    }

    /// `{"text": "…"}`, or the body as plain text (what Shortcuts sends for a "File" body).
    private nonisolated static func text(from body: Data) -> String {
        if let json = try? JSONSerialization.jsonObject(with: body) as? [String: Any], let text = json["text"] as? String {
            return text
        }
        return String(data: body, encoding: .utf8) ?? ""
    }

    /// "Reminder: Call the bank · Tomorrow 09:00 → Reminders (iCloud)"
    private nonisolated static func message(_ reply: [String: Any]) -> String {
        let card = reply["card"] as? String ?? "Card"
        let summary = reply["summary"] as? String ?? ""
        let places = reply["savedTo"] as? [String] ?? []
        let head = summary.isEmpty ? card : "\(card): \(summary)"
        return places.isEmpty ? head : "\(head) → \(places.joined(separator: ", "))"
    }

    private static func response(_ status: Int, _ json: [String: Any]) -> Data {
        response(status, raw: (try? JSONSerialization.data(withJSONObject: json)) ?? Data("{}".utf8))
    }

    private static func response(_ status: Int, raw body: Data) -> Data {
        let reason = [200: "OK", 400: "Bad Request", 401: "Unauthorized", 404: "Not Found", 503: "Service Unavailable"][status] ?? "OK"
        var head = "HTTP/1.1 \(status) \(reason)\r\n"
        head += "Content-Type: application/json; charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        return Data(head.utf8) + body
    }

    /// A plain page for the browser, with `text` as its only content.
    private static func page(_ text: String) -> Data {
        let escaped = text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
        let html = """
        <!doctype html><meta charset="utf-8"><title>Morph</title>
        <body style="font: 17px -apple-system, sans-serif; max-width: 34em; margin: 20vh auto; padding: 0 16px">\(escaped)</body>
        """
        let body = Data(html.utf8)
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        return Data(head.utf8) + body
    }

    private nonisolated static func send(_ client: Int32, _ response: Data) {
        response.withUnsafeBytes { raw in
            var sent = 0
            while sent < raw.count {
                let n = write(client, raw.baseAddress! + sent, raw.count - sent)
                if n <= 0 { break }
                sent += n
            }
        }
        close(client)
    }

    private nonisolated static func log(_ line: String) {
        let url = Config.logsDirectory.appendingPathComponent("shortcut.log")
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
}
