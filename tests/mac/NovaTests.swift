// No live services, saved images, arbitrary desktop apps or real user data.
// AX_TRACE restricts the child to this disposable Cocoa fixture's own PID.
import AppKit
import ApplicationServices

private func novaFailure(_ message: String, line: Int = #line) -> Never {
    FileHandle.standardOutput.write(Data("::error::Nova fixture at line \(line) — \(message)\n".utf8))
    exit(1)
}
private func requireNova(_ ok: Bool, _ message: String = "check failed", line: Int = #line) {
    if !ok { novaFailure(message,line:line) }
}

@main @MainActor final class NovaTests: NSObject {
    var count = 0
    @objc func clicked(_ sender: Any) { count += 1 }
    static func main() throws {
        requireNova(ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted")
        guard AXIsProcessTrusted() else {
            print("::warning::SKIP native Nova. Accessibility permission unavailable.")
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
        func invoke(_ request: JSON, _ stamp: String? = nil, cancelOnMove: Bool = false) throws -> JSON? {
            requireNova(window.isKeyWindow && app.isActive)
            let client = Process(), pipe = Pipe(), source = Pipe()
            client.executableURL = helper
            client.arguments = ["--nova",String(getpid())]
            client.standardOutput = pipe
            client.standardInput = source
            var body = request
            body["op"] = stamp == nil ? "prepare" : "apply"
            body["stamp"] = stamp
            let line = try JSONSerialization.data(withJSONObject:body).base64EncodedString()
            let original = CGEvent(source:nil)?.location
            try client.run()
            source.fileHandleForWriting.write(Data((line+"\n").utf8))
            source.fileHandleForWriting.closeFile()
            var cancelled = false
            pump {
                if cancelOnMove && !cancelled && client.isRunning && CGEvent(source:nil)?.location != original {
                    cancelled = true
                    client.terminate()
                }
                return !client.isRunning
            }
            requireNova(!client.isRunning)
            if cancelOnMove { requireNova(cancelled,"Expected cancellation during glide") }
            guard client.terminationStatus == 0 else { return nil }
            return try JSONSerialization.jsonObject(with:pipe.fileHandleForReading.readDataToEndOfFile()) as? JSON
        }
        let pointer = Process(), keepAlive = Pipe()
        pointer.executableURL = helper
        pointer.arguments = ["--nova-pointer",String(getpid())]
        pointer.standardInput = keepAlive
        try pointer.run()
        defer { if pointer.isRunning { pointer.terminate() } }
        settle()
        requireNova(pointer.isRunning,"Pointer exited")
        requireNova(app.isActive,"Pointer took activation")
        requireNova(window.isKeyWindow,"Pointer took key window")
        keepAlive.fileHandleForWriting.write(Data("ripple\n".utf8))
        // No screen data leaves the disposable runner. Discard the local
        // reply directly to /dev/null rather than persisting an image.
        if CGPreflightScreenCaptureAccess() {
            let observer = Process(), inputPipe = Pipe()
            observer.executableURL = helper
            observer.arguments = ["--nova",String(getpid())]
            observer.standardInput = inputPipe
            observer.standardOutput = FileHandle.nullDevice
            let line = try JSONSerialization.data(withJSONObject:["op":"look"]).base64EncodedString()
            try observer.run()
            inputPipe.fileHandleForWriting.write(Data((line+"\n").utf8))
            inputPipe.fileHandleForWriting.closeFile()
            pump { !observer.isRunning }
            requireNova(!observer.isRunning && observer.terminationStatus == 0, "Display observation failed")
            print("PASS local ScreenCaptureKit observation")
        } else {
            print("::warning::SKIP local observation. No Screen Recording permission.")
        }
        keepAlive.fileHandleForWriting.closeFile()
        pump { !pointer.isRunning }
        requireNova(!pointer.isRunning && pointer.terminationStatus == 0 && app.isActive, "Pointer did not release")
        print("PASS nonactivating pointer startup and pipe-close cleanup")
        let point = window.convertPoint(toScreen:NSPoint(x:button.frame.midX,y:button.frame.midY))
        let action: JSON = ["kind":"click","x":Int(point.x),"y":Int(CGDisplayBounds(CGMainDisplayID()).height-point.y)]
        guard let prepared = try invoke(action), let stamp = prepared["stamp"] as? String,
              prepared["control"] as? String == "Help" else { novaFailure("Missing native Help button") }
        var stale = action
        stale["window"] = "gone"
        let changed = try invoke(stale)
        requireNova(changed?["windowChanged"] as? Bool == true)
        button.title = "Send"
        let denied = try invoke(action,stamp)
        requireNova(denied == nil && fixture.count == 0)
        button.title = "Help"
        // Abort the same way Electron does when a user cancels during
        // movement. The pointer must have moved, with no subsequent click.
        let start = CGPoint(x:point.x+150,y:CGDisplayBounds(CGMainDisplayID()).height-point.y)
        requireNova(CGWarpMouseCursorPosition(start) == .success)
        guard let first = try invoke(action)?["stamp"] as? String else { novaFailure("Missing click target") }
        let cancelled = try invoke(action,first,cancelOnMove:true)
        settle()
        requireNova(cancelled == nil && fixture.count == 0,"Canceled glide dispatched a click")
        print("PASS cancellation during actual pointer movement")
        guard let fresh = try invoke(action)?["stamp"] as? String,
              try invoke(action,fresh)?["ok"] as? Bool == true else { novaFailure("Click refused") }
        pump { fixture.count > 0 }
        requireNova(fixture.count == 1, "Click count \(fixture.count)")
        window.makeFirstResponder(input)
        settle()
        let type: JSON = ["kind":"type","value":"Héllo 👋"]
        let blocked = try invoke(["kind":"key","value":"cmd+q"])
        requireNova(blocked == nil)
        guard let typing = try invoke(type)?["stamp"] as? String else { novaFailure("Typing not available") }
        let replacement = try invoke(["kind":"type","value":"Other"],typing)
        requireNova(replacement == nil)
        guard try invoke(type,typing)?["ok"] as? Bool == true else { novaFailure("Typing refused") }
        pump { input.currentEditor()?.string == "Héllo 👋" }
        window.makeFirstResponder(nil)
        requireNova(input.stringValue == "Héllo 👋", "Typed count \(input.stringValue.utf16.count)")
        window.makeFirstResponder(secret)
        settle()
        let protected = try invoke(type)
        requireNova(protected == nil && secret.stringValue.isEmpty)
        print("PASS Nova changed window, stale label, one click, key allowlist, exact text binding, Unicode dispatch and protected text refusal")
    }
}
