import Foundation
import Darwin

enum ServiceState: Equatable {
    case stopped
    case starting
    case ready
}

/// Starts, stops and health-checks the two local services Morph depends on:
/// the Laya classifier (uv) and the Morph web app (bun/Next.js).
@MainActor
final class Services: ObservableObject {
    static let shared = Services()

    @Published private(set) var layaState: ServiceState = .stopped
    @Published private(set) var morphState: ServiceState = .stopped

    /// Whether *we* started the process (as opposed to it already running).
    private var layaProcess: Process?
    private var morphProcess: Process?

    private var pollTimer: Timer?

    private init() {}

    // MARK: - Lifecycle

    func startAll() {
        try? FileManager.default.createDirectory(at: Config.logsDirectory, withIntermediateDirectories: true)
        startLaya()
        startMorph()
        startPolling()
    }

    func restartAll() {
        stopAll()
        // Give the OS a beat to release the ports before relaunching.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            self?.startAll()
        }
    }

    func stopAll() {
        stop(&layaProcess)
        stop(&morphProcess)
        layaState = .stopped
        morphState = .stopped
    }

    /// Stops the service and everything it spawned: `bun dev` runs Next.js in child processes,
    /// and `uv run` runs Python as a child, so terminating only the top process can leave them running.
    private func stop(_ process: inout Process?) {
        guard let proc = process, proc.isRunning else { process = nil; return }
        let tree = [proc.processIdentifier] + Self.descendants(of: proc.processIdentifier)
        for pid in tree.reversed() { kill(pid, SIGTERM) }
        DispatchQueue.global().asyncAfter(deadline: .now() + 3) {
            for pid in tree where kill(pid, 0) == 0 { kill(pid, SIGKILL) }
        }
        process = nil
    }

    /// Child processes of `pid`, recursively (via `pgrep -P`).
    nonisolated static func descendants(of pid: pid_t) -> [pid_t] {
        let pgrep = Process()
        pgrep.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        pgrep.arguments = ["-P", String(pid)]
        let pipe = Pipe()
        pgrep.standardOutput = pipe
        pgrep.standardError = FileHandle.nullDevice
        do { try pgrep.run() } catch { return [] }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        pgrep.waitUntilExit()
        let children = (String(data: data, encoding: .utf8) ?? "").split(separator: "\n").compactMap { pid_t($0) }
        return children + children.flatMap { descendants(of: $0) }
    }

    // MARK: - Starting individual services

    private func startLaya() {
        guard !Self.isPortOpen(port: Config.layaPort) else {
            layaState = .starting // will flip to .ready once /status responds
            return
        }
        layaState = .starting
        let logURL = Config.logsDirectory.appendingPathComponent("laya.log")
        layaProcess = Self.launch(
            command: "exec uv run laya-run serve --port \(Config.layaPort)",
            directory: Config.layaMCPDir,
            logURL: logURL
        )
    }

    private func startMorph() {
        guard !Self.isPortOpen(port: Config.morphPort) else {
            morphState = .starting
            return
        }
        morphState = .starting
        let buildID = Config.morphDir.appendingPathComponent(".next/BUILD_ID")
        let hasBuild = FileManager.default.fileExists(atPath: buildID.path)
        // A production build (bun run build) starts faster; without one, the dev server.
        let command = hasBuild ? "exec bun run start -p \(Config.morphPort)" : "exec bun dev -p \(Config.morphPort)"
        let logURL = Config.logsDirectory.appendingPathComponent("morph.log")
        morphProcess = Self.launch(
            command: command,
            directory: Config.morphDir,
            logURL: logURL,
            environment: ["LAYA_URL": "http://127.0.0.1:\(Config.layaPort)"]
        )
    }

    /// Launches `command` via a login shell (so PATH includes uv/bun from
    /// Homebrew/asdf/etc, which GUI apps don't otherwise inherit).
    private static func launch(command: String, directory: URL, logURL: URL, environment: [String: String] = [:]) -> Process? {
        let process = Process()
        process.environment = ProcessInfo.processInfo.environment.merging(environment) { _, new in new }
        process.executableURL = URL(fileURLWithPath: "/bin/zsh")
        process.arguments = ["-lc", command]
        process.currentDirectoryURL = directory

        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        guard let handle = FileHandle(forWritingAtPath: logURL.path) else { return nil }
        process.standardOutput = handle
        process.standardError = handle

        do {
            try process.run()
            return process
        } catch {
            NSLog("Morph: failed to launch \(command): \(error)")
            return nil
        }
    }

    // MARK: - Health polling

    private func startPolling() {
        pollTimer?.invalidate()
        let timer = Timer(timeInterval: 2.5, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.poll() }
        }
        RunLoop.main.add(timer, forMode: .common)
        pollTimer = timer
        poll()
    }

    private func poll() {
        Task {
            let layaReady = await Self.isReachable(url: Config.layaStatusURL)
            let morphReady = await Self.isReachable(url: Config.morphURL)
            await MainActor.run {
                self.layaState = layaReady ? .ready : (self.layaProcess != nil || Self.isPortOpen(port: Config.layaPort) ? .starting : .stopped)
                self.morphState = morphReady ? .ready : (self.morphProcess != nil || Self.isPortOpen(port: Config.morphPort) ? .starting : .stopped)
            }
        }
    }

    enum Page { case morph, somethingElse, nothing }

    /// Whether the page at `url` is Morph's (its title says so), some other server's, or nothing answers.
    static func morphPage(at url: URL) async -> Page {
        var request = URLRequest(url: url)
        request.timeoutInterval = 3
        guard let (data, _) = try? await URLSession.shared.data(for: request) else { return .nothing }
        return String(decoding: data, as: UTF8.self).contains("<title>Morph") ? .morph : .somethingElse
    }

    static func isReachable(url: URL) async -> Bool {
        var request = URLRequest(url: url)
        request.timeoutInterval = 1.5
        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse {
                return (200..<500).contains(http.statusCode) // any HTTP response means the server is up
            }
            return true
        } catch {
            return false
        }
    }

    /// Quick, dependency-free TCP check to see if something is already
    /// listening on `port` on localhost.
    static func isPortOpen(port: UInt16) -> Bool {
        let sock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP)
        guard sock >= 0 else { return false }
        defer { close(sock) }

        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")

        let result = withUnsafePointer(to: &addr) { ptr -> Int32 in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                connect(sock, sockPtr, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return result == 0
    }
}
