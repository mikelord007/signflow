import AppKit
import ApplicationServices

private func refuses(_ check: () throws -> Void) {
    do { try check(); fatalError("Expected refusal") } catch { }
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
    print("PASS Cocoa caret, replacement, stale snapshots, write verification and privacy policy")
}

@main struct AXTests {
    @MainActor static func main() throws {
        _ = NSApplication.shared
        try offline()
        if !AXIsProcessTrusted() {
            print("SKIP cross-process AX. Accessibility permission is unavailable.")
            return
        }
    }
}
