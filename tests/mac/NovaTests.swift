// No live services, screen capture, arbitrary desktop apps or real user data.
// AX_TRACE restricts the child to this disposable Cocoa fixture's own PID.
import AppKit
import ApplicationServices

@main @MainActor final class NovaTests: NSObject {
    var count = 0
    @objc func clicked(_ sender: Any) { count += 1 }
    static func main() throws {
        precondition(ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted")
        guard AXIsProcessTrusted() else {
            print("SKIP native Nova. Accessibility permission unavailable.")
            return
        }
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        app.finishLaunching()
        let window = NSWindow(contentRect:NSRect(x:180,y:200,width:400,height:300),
                              styleMask:[.titled,.closable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed = false
        window.title = "Disposable example"
        let fixture = NovaTests()
        let button = NSButton(title:"Help",target:fixture,action:#selector(clicked(_:)))
        button.frame = NSRect(x:40,y:50,width:100,height:40)
        let input = NSTextField(frame:NSRect(x:40,y:150,width:240,height:30))
        let secret = NSSecureTextField(frame:NSRect(x:40,y:210,width:240,height:30))
        window.contentView!.addSubview(button)
        window.contentView!.addSubview(input)
        window.contentView!.addSubview(secret)
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps:true)
        let initialPoint = CGEvent(source:nil)?.location
        defer {
            window.close()
            if let p = initialPoint { CGWarpMouseCursorPosition(p) }
        }
        func pump(_ finished: () -> Bool) {
            let deadline = Date().addingTimeInterval(7)
            while !finished() && Date() < deadline {
                if let event = app.nextEvent(matching:.any,until:Date().addingTimeInterval(0.02),
                                             inMode:.default,dequeue:true) { app.sendEvent(event) }
                app.updateWindows()
            }
        }
        func settle() {
            let time = Date().addingTimeInterval(0.25)
            pump { Date() >= time }
        }
        pump { app.isActive && window.isKeyWindow }
        window.makeFirstResponder(input)
        settle()
        typealias JSON = [String:Any]
        let helper = URL(fileURLWithPath:CommandLine.arguments[1])
        func invoke(_ request: JSON, _ stamp: String? = nil) throws -> JSON? {
            precondition(window.isKeyWindow && app.isActive)
            let client = Process(), pipe = Pipe(), source = Pipe()
            client.executableURL = helper
            client.arguments = ["--nova",String(getpid())]
            client.standardOutput = pipe
            client.standardInput = source
            var body = request
            body["op"] = stamp == nil ? "prepare" : "apply"
            body["stamp"] = stamp
            let line = try JSONSerialization.data(withJSONObject:body).base64EncodedString()
            try client.run()
            source.fileHandleForWriting.write(Data((line+"\n").utf8))
            source.fileHandleForWriting.closeFile()
            pump { !client.isRunning }
            precondition(!client.isRunning)
            guard client.terminationStatus == 0 else { return nil }
            return try JSONSerialization.jsonObject(with:pipe.fileHandleForReading.readDataToEndOfFile()) as? JSON
        }
        let point = window.convertPoint(toScreen:NSPoint(x:button.frame.midX,y:button.frame.midY))
        let action: JSON = ["kind":"click","x":Int(point.x),"y":Int(CGDisplayBounds(CGMainDisplayID()).height-point.y)]
        guard let prepared = try invoke(action), let stamp = prepared["stamp"] as? String,
              prepared["control"] as? String == "Help" else { fatalError("Missing native Help button") }
        var stale = action
        stale["window"] = "gone"
        let changed = try invoke(stale)
        precondition(changed?["windowChanged"] as? Bool == true)
        button.title = "Send"
        let denied = try invoke(action,stamp)
        precondition(denied == nil && fixture.count == 0)
        button.title = "Help"
        guard let fresh = try invoke(action)?["stamp"] as? String,
              try invoke(action,fresh)?["ok"] as? Bool == true else { fatalError("Click refused") }
        pump { fixture.count > 0 }
        precondition(fixture.count == 1)
        window.makeFirstResponder(input)
        settle()
        let type: JSON = ["kind":"type","value":"Hello"]
        let blocked = try invoke(["kind":"key","value":"cmd+q"])
        precondition(blocked == nil)
        guard let typing = try invoke(type)?["stamp"] as? String else { fatalError("Typing not available") }
        let replacement = try invoke(["kind":"type","value":"Other"],typing)
        precondition(replacement == nil)
        guard try invoke(type,typing)?["ok"] as? Bool == true else { fatalError("Typing refused") }
        pump { input.stringValue == "Hello" }
        precondition(input.stringValue == "Hello")
        window.makeFirstResponder(secret)
        settle()
        let protected = try invoke(type)
        precondition(protected == nil && secret.stringValue.isEmpty)
        print("PASS Nova changed window, stale label, one click, key allowlist, exact text binding, Unicode dispatch and protected text refusal")
    }
}
