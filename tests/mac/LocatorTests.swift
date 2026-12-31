// Drive only an isolated Cocoa fixture using the production locator.
import AppKit
import ApplicationServices

@main @MainActor final class LocatorTests: NSObject {
    var count = 0
    @objc func clicked(_ sender: Any) { count += 1 }

    static func main() throws {
        precondition(ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted")
        guard AXIsProcessTrusted() else {
            print("SKIP locator. Accessibility permission unavailable.")
            return
        }
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        app.finishLaunching()
        let window = NSWindow(contentRect: NSRect(x:200,y:200,width:400,height:250),
                              styleMask:[.titled,.closable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed = false
        window.title = "Disposable example"
        let counter = LocatorTests()
        let button = NSButton(title:"Help",target:counter,action:#selector(clicked(_:)))
        button.frame = NSRect(x:40,y:50,width:100,height:40)
        window.contentView!.addSubview(button)
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps:true)
        defer { window.close() }
        func pump(_ finished: () -> Bool) {
            let deadline = Date().addingTimeInterval(5)
            while !finished() && Date() < deadline {
                if let event = app.nextEvent(matching:.any,until:Date().addingTimeInterval(0.02),
                                             inMode:.default,dequeue:true) { app.sendEvent(event) }
                app.updateWindows()
            }
        }
        pump { app.isActive && window.isKeyWindow }
        let settled = Date().addingTimeInterval(0.35)
        pump { Date() >= settled }
        func invoke(_ label: String, _ id: String? = nil) throws -> String? {
            precondition(window.isKeyWindow && app.isActive)
            let client = Process(), pipe = Pipe()
            client.executableURL = URL(fileURLWithPath:CommandLine.arguments[1])
            client.arguments = [label,"--exclude-pid","1"] + (id.map { ["--invoke",$0] } ?? [])
            client.standardOutput = pipe
            try client.run()
            pump { !client.isRunning }
            precondition(!client.isRunning)
            guard client.terminationStatus == 0 else { return nil }
            return String(decoding:pipe.fileHandleForReading.readDataToEndOfFile(),as:UTF8.self)
                .trimmingCharacters(in:.whitespacesAndNewlines)
        }
        guard let marker = try invoke("Help"), !marker.isEmpty else { fatalError("Missing Help marker") }
        precondition(marker.split(separator:",")[5] == Substring(String(getpid())))
        let invalid = try invoke("Exit",marker)
        precondition(invalid == nil && counter.count == 0)
        button.frame.origin.x += 25
        let stale = try invoke("Help",marker)
        precondition(stale == nil && counter.count == 0)
        guard let fresh = try invoke("Help"), fresh != marker else { fatalError("Missing moved marker") }
        precondition(fresh.split(separator:",")[5] == Substring(String(getpid())))
        let result = try invoke("Help",fresh)
        pump { counter.count > 0 }
        precondition(result == fresh && counter.count == 1)
        print("PASS native Flow Dive mark, stale refusal and one reviewed AXPress")
    }
}
