import AppKit
import ApplicationServices

private func refuses(line: UInt = #line, _ check: () throws -> Void) {
    do { try check(); fatalError("Expected refusal at test line \(line)") } catch { }
}

// Exercise the exact transaction used by the helper on a real Cocoa text
// view even when a hosted runner has no cross-application AX permission.
@MainActor private func offline() throws {
    let editor = NSTextView(frame: NSRect(x: 0, y: 0, width: 520, height: 180))
    editor.isRichText = false
    editor.string = "left 👋🏽 right"
    editor.setSelectedRange(NSRange(location: 5, length: 4))
    var identity = 7, writes = 0
    func snapshot() throws -> Destination<Int> {
        let range = editor.selectedRange()
        let selected = (editor.string as NSString).substring(with: range)
        let state = try TextState(editor.string, range, selected: selected)
        return Destination(identity: identity, state: state, multiline: true)
    }
    func replace(_ text: String) {
        writes += 1
        editor.insertText(text, replacementRange: editor.selectedRange())
    }
    let saved = try snapshot()
    identity += 1
    refuses { try saved.insert("test", read: snapshot, write: replace) }
    identity -= 1
    editor.setSelectedRange(NSRange(location: 0, length: 0))
    refuses { try saved.insert("test", read: snapshot, write: replace) }
    editor.string = "LEFT 👋🏽 right"
    editor.setSelectedRange(saved.state.range)
    refuses { try saved.insert("test", read: snapshot, write: replace) }
    precondition(writes == 0)
    editor.string = saved.state.value
    editor.setSelectedRange(saved.state.range)
    try saved.insert("hello", read: snapshot, write: replace)
    precondition(writes == 1 && editor.string == "left hello right")
    editor.setSelectedRange(NSRange(location: 10, length: 0))
    let caret = try snapshot()
    try caret.insert(" 👋", read: snapshot, write: replace)
    precondition(writes == 2 && editor.string == "left hello 👋 right")
    let unchanged = try snapshot()
    refuses { try unchanged.insert("ignored", read: snapshot, write: { _ in writes += 1 }) }
    precondition(writes == 3, "unconfirmed writes must never be retried")
    refuses { _ = try TextState("a👋", NSRange(location: 2, length: 0), selected: "") }
    refuses { _ = try TextState("a\u{301}", NSRange(location: 1, length: 0), selected: "") }
    refuses { _ = try TextState("abc", NSRange(location: 1, length: 1), selected: "a") }
    refuses { _ = try TextState("abc", NSRange(location: Int.max, length: 1), selected: "") }
    for invalid in ["", " \n", "a\nb", "a\0b", String(repeating: "a", count: 16385)] {
        refuses { _ = try saved.state.replacement(invalid, multiline: false) }
    }
    for hint in ["Password", "secret", "txtBccField", "CVV", "OTP", "Recipient", "ＰＩＮ", "accessCode"] {
        precondition(FieldPolicy.sensitive(hint, field: true))
    }
    precondition(FieldPolicy.source("Meet at noon") && !FieldPolicy.source("Token: abc"))
    var caps = CapsGesture(false)
    precondition(!caps.sample(true, now: 1) && !caps.sample(true, now: 1.15))
    precondition(caps.sample(false, now: 1.3))
    precondition(!caps.sample(true, now: 1.4) && !caps.sample(false, now: 1.5))
    precondition(!caps.sample(true, now: 2) && !caps.sample(false, now: 3))
    precondition(caps.sample(true, now: 3.35))
    print("PASS double Caps timing and cooldown")
    print("PASS Cocoa caret, replacement, stale snapshots, write verification and privacy policy")
}

// The AX client is a separate process. Its required PID is pinned to the
// process owning this disposable window, even if another app steals focus.
@MainActor private func trustedFixture() throws {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    app.finishLaunching()
    let box = NSRect(x: 150, y: 150, width: 520, height: 180)
    let window = NSWindow(contentRect: box, styleMask: [.titled, .closable], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.title = "SignFlow offline fixture"
    let view = NSTextView(frame: NSRect(origin: .zero, size: box.size))
    view.isRichText = false
    view.string = "left right"
    let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 520, height: 140))
    scroll.documentView = view
    window.contentView!.addSubview(scroll)
    let label = NSTextField(labelWithString: "Thursday afternoon")
    label.frame = NSRect(x: 16, y: 148, width: 220, height: 22)
    window.contentView!.addSubview(label)
    window.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    window.makeFirstResponder(view)
    view.setSelectedRange(NSRange(location: 5, length: 0))
    defer { window.close() }
    func wait(_ ready: () -> Bool) throws {
        let deadline = Date().addingTimeInterval(7)
        while !ready() {
            guard Date() < deadline else { throw Refusal.unsafe }
            if let event = app.nextEvent(matching: .any, until: Date().addingTimeInterval(0.02),
                                         inMode: .default, dequeue: true) {
                app.sendEvent(event)
            }
            app.updateWindows()
        }
    }
    try wait { app.isActive && window.isKeyWindow && window.firstResponder === view }
    let settled = Date().addingTimeInterval(0.25)
    try wait { Date() >= settled }
    for stale in [false, true] {
        let client = Process(), input = Pipe(), output = Pipe()
        client.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
        client.arguments = ["--fixture-client"]
        client.standardInput = input
        client.standardOutput = output
        try client.run()
        defer { if client.isRunning { client.terminate() } }
        var descriptor = pollfd(fd: output.fileHandleForReading.fileDescriptor, events: Int16(POLLIN), revents: 0)
        try wait { Darwin.poll(&descriptor, 1, 0) > 0 || !client.isRunning }
        let header = String(decoding: output.fileHandleForReading.availableData, as: UTF8.self)
        if header.isEmpty {
            try wait { !client.isRunning }
            fatalError("AX fixture missing header, client exit \(client.terminationStatus)")
        }
        precondition(header.contains(" - text field") && !header.contains("left") && !header.contains(window.title))
        if stale { view.setSelectedRange(NSRange(location: 0, length: 0)) }
        let line = Data("test ".utf8).base64EncodedString() + "\n"
        input.fileHandleForWriting.write(Data(line.utf8))
        input.fileHandleForWriting.closeFile()
        try wait { !client.isRunning }
        precondition(client.terminationStatus == (stale ? 1 : 0) && view.string == "left test right")
    }
    print("PASS cross-process AX insertion and stale caret refusal in disposable Cocoa window")

    view.setSelectedRange(NSRange(location: 5, length: 4))
    for scope in ["selection", "window"] {
        let client = Process(), output = Pipe()
        client.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
        client.arguments = ["--fixture-client", scope]
        client.standardOutput = output
        try client.run()
        defer { if client.isRunning { client.terminate() } }
        try wait { !client.isRunning }
        let data = output.fileHandleForReading.readDataToEndOfFile()
        guard client.terminationStatus == 0,
              let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let lines = object["lines"] as? [[String: Any]],
              lines.compactMap({ $0["text"] as? String }) == [scope == "window" ? "Thursday afternoon" : "test"]
        else { fatalError("Unexpected AX fixture response for \(scope)") }
        print("PASS isolated AX \(scope) read")
    }
}

@main struct AXTests {
    @MainActor static func main() throws {
        if CommandLine.arguments.dropFirst().first == "--fixture-client" {
            guard AXIsProcessTrusted() else { exit(2) }
            do {
                try prepareAX()
                if CommandLine.arguments.count == 3 {
                    let query = ["0", CommandLine.arguments[2], "-", "0,0,1,1", "auto", "-"]
                    FileHandle.standardOutput.write(try source(getpid(), query, required: getppid()))
                } else {
                    try runTarget(getpid(), required: getppid())
                }
            } catch { exit(1) }
            return
        }
        _ = NSApplication.shared
        try offline()
        if AXIsProcessTrusted() {
            try trustedFixture()
        } else {
            print("SKIP cross-process AX. Accessibility permission is unavailable.")
        }
    }
}
