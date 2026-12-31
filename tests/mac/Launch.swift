// Private, disposable macOS runners only. Exercise Launch Services on the
// extracted build without a test entry point, remote debugger or modified app.
import AppKit
import CoreGraphics

@main @MainActor struct Launch {
    enum Failure: Error { case app, window, quit }

    static func main() async throws {
        let env = ProcessInfo.processInfo.environment
        precondition(env["RUNNER_ENVIRONMENT"] == "github-hosted" && env["GITHUB_ACTIONS"] == "true")
        let args = CommandLine.arguments
        let bundle = URL(fileURLWithPath: args[1], isDirectory: true).resolvingSymlinksInPath()
        let version = args[4]
        guard Bundle(url: bundle)?.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String == version
        else { throw Failure.app }
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.arguments = ["--user-data-dir=" + args[2], "--mute-audio", "--disable-background-networking",
                            "--host-resolver-rules=MAP * ~NOTFOUND", "--use-fake-device-for-media-stream"]
        let app = try await NSWorkspace.shared.openApplication(at: bundle, configuration: config)
        guard app.bundleIdentifier == "org.signflow.desktop",
              app.bundleURL?.resolvingSymlinksInPath().path == bundle.path else { throw Failure.app }
        defer { if !app.isTerminated { app.forceTerminate() } }
        // Ignore small overlay windows. Never capture the desktop or another process.
        let deadline = Date().addingTimeInterval(20)
        while Date() < deadline && !app.isTerminated {
            if panel(app.processIdentifier) != nil { break }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        try await Task.sleep(nanoseconds: 1_000_000_000)
        guard !app.isTerminated, let id = panel(app.processIdentifier) else { throw Failure.window }
        let renderer = Process()
        renderer.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        renderer.arguments = ["-P",String(app.processIdentifier),"-f","type=renderer"]
        renderer.standardOutput = FileHandle.nullDevice
        try renderer.run()
        renderer.waitUntilExit()
        guard renderer.terminationStatus == 0 else { throw Failure.window }
        print("PASS Launch Services opened packaged SignFlow \(version) from Applications with a visible main window")
        if CGPreflightScreenCaptureAccess() {
            let capture = Process()
            capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
            capture.arguments = ["-x", "-o", "-l\(id)", args[3]]
            try capture.run()
            capture.waitUntilExit()
            if capture.terminationStatus != 0 { print("SKIP window screenshot unavailable") }
        } else {
            print("SKIP window screenshot. Screen Recording permission unavailable")
        }
        app.terminate()
        let end = Date().addingTimeInterval(8)
        while Date() < end && !app.isTerminated { try await Task.sleep(nanoseconds: 100_000_000) }
        guard app.isTerminated else { throw Failure.quit }
    }

    static func panel(_ owner: pid_t) -> Int? {
        guard let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                     kCGNullWindowID) as? [[String: Any]] else { return nil }
        for row in rows {
            guard row[kCGWindowOwnerPID as String] as? Int == Int(owner),
                  let bounds = row[kCGWindowBounds as String] as? [String: CGFloat],
                  (bounds["Width"] ?? 0) >= 340, (bounds["Height"] ?? 0) >= 400,
                  let id = row[kCGWindowNumber as String] as? Int else { continue }
            return id
        }
        return nil
    }
}
