// Test setup only. Playwright can send Meta+L to the page instead of
// Chrome's toolbar. Select the synthetic origin in this one fixture only.
import AppKit
import ApplicationServices

@main struct ChromeFocus {
    static func main() {
        let env = ProcessInfo.processInfo.environment
        guard env["RUNNER_ENVIRONMENT"] == "github-hosted", env["GITHUB_ACTIONS"] == "true",
              let id = pid_t(env["SIGNFLOW_FIXTURE_PID"] ?? ""), id > 0,
              NSRunningApplication(processIdentifier: id)?.bundleIdentifier == "com.google.Chrome",
              AXIsProcessTrusted() else { exit(1) }
        do {
            try prepareAX()
            let w = try Window(excluding: getpid(), required: id)
            guard try string(w.window, "AXTitle") == "Example draft - Google Chrome" else { throw Refusal.unsafe }
            var remaining = 300
            var address: AXUIElement?
            func find(_ e: AXUIElement, toolbar: Bool, depth: Int) throws {
                guard depth < 25, remaining > 0, try pid(e) == id else { throw Refusal.unsafe }
                remaining -= 1
                let role = try string(e, "AXRole")
                if role == "AXWebArea" { return }
                if role == "AXTextField" {
                    guard toolbar else { return }
                    let hints = try ["AXTitle","AXIdentifier","AXDescription","AXPlaceholderValue"]
                        .compactMap { try string(e, $0)?.lowercased() }
                    guard hints.contains("address and search bar") else { return }
                    guard address == nil else { throw Refusal.unsafe }
                    address = e
                    return
                }
                guard let children = try attribute(e, "AXChildren") as? [AnyObject] else { return }
                for item in children where CFGetTypeID(item) == AXUIElementGetTypeID() {
                    try find(item as! AXUIElement, toolbar: toolbar || role == "AXToolbar", depth: depth + 1)
                }
            }
            try find(w.window, toolbar: false, depth: 0)
            guard let e = address, try CFEqual(element(e, "AXWindow"), w.window),
                  try flag(w.app, "AXFrontmost") == true else { throw Refusal.unsafe }
            if CommandLine.arguments.last == "--verify" {
                guard try CFEqual(w.focused(), e), try string(e, "AXValue") == "fixture.invalid"
                else { throw Refusal.unsafe }
                return
            }
            guard AXUIElementSetAttributeValue(e, "AXFocused" as CFString, kCFBooleanTrue) == .success
            else { throw Refusal.unsafe }
            Thread.sleep(forTimeInterval: 0.2)
            guard try CFEqual(w.focused(), e), let value = try string(e,"AXValue"),
                  ["example.invalid","example.invalid/","https://example.invalid","https://example.invalid/"].contains(value)
            else { throw Refusal.unsafe }
            var range = CFRange(location: 0, length: value.utf16.count)
            guard let selected = AXValueCreate(.cfRange, &range),
                  AXUIElementSetAttributeValue(e, "AXSelectedTextRange" as CFString, selected) == .success
            else { throw Refusal.unsafe }
            print("PASS selected synthetic Chrome address")
        } catch { exit(1) }
    }
}
