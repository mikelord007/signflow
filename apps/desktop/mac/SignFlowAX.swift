// One invocation for one destination or one explicitly requested source.
// The destination never leaves this process. No events, clipboard or AXValue writes.
import AppKit
import ApplicationServices
import CryptoKit
import Darwin

enum Refusal: Error { case unsafe }

private func matches(_ text: String, _ pattern: String) -> Bool {
    text.range(of: pattern, options: .regularExpression) != nil
}

enum FieldPolicy {
    static func sensitive(_ text: String, field: Bool = false) -> Bool {
        let hint = text.precomposedStringWithCompatibilityMapping
            .replacingOccurrences(of: #"[&\p{Cf}]"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|_"#,
                                  with: " ", options: .regularExpression).lowercased()
        if matches(hint, #"pass|credential|secret|account|auth|secur|payment|card|billing|cv[vc]|one.?time|debit|routing|bank|verification|token|private key|api.?key|access.?code|bearer|\b(pin|otp|ssn|cc|csc)\b"#) { return true }
        return field && matches(hint, #"\b(to|b?cc|recipients?|addressees?|(?:blind )?carbon copy|blind copy|e.?mail|mailbox)\b|(?:txt|edit|mail|address|input)(?:to|b?cc|recipient)|(?:b?cc|recipient|\bto)(?:address|field|box|input|edit|line|header|label|picker|text|entry|control)"#)
    }

    static func source(_ text: String) -> Bool {
        !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && text.utf16.count <= 4096 &&
        !sensitive(text) && !matches(text, #"(?i)[\x00-\x08\x0b\x0c\x0e-\x1f\p{Cf}\x{fffc}]|(?:\d[ -]?){13,}|sk-[\w-]{12}|(?:gh[pousr]_|github_pat_|xox[baprs]-|AKIA)[\w-]{12,}|[A-Za-z0-9+/=_-]{128,}|://\S+:\S+@"#)
    }
}

// AX offsets are UTF-16. Swift String equality treats canonically equivalent
// strings as equal, which would allow a changed value at the same caret.
struct TextState {
    let value: String
    let range: NSRange

    init(_ value: String, _ range: NSRange, selected: String) throws {
        let n = value.utf16.count
        guard n <= 30000, range.location >= 0, range.location <= n,
              range.length >= 0, range.length <= n - range.location,
              !value.contains("\0"), !value.contains("\u{fffc}"),
              let indices = Range(range, in: value),
              value[indices].utf16.elementsEqual(selected.utf16) else { throw Refusal.unsafe }
        self.value = value
        self.range = range
    }

    func replacement(_ text: String, multiline: Bool) throws -> String {
        guard text.utf16.count <= 16384, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              !matches(text, #"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\x{fffc}]"#),
              multiline || text.rangeOfCharacter(from: .newlines) == nil,
              let indices = Range(range, in: value) else { throw Refusal.unsafe }
        let result = value.replacingCharacters(in: indices, with: text)
        guard result.utf16.count <= 30000 else { throw Refusal.unsafe }
        return result
    }
}

struct Destination<Identity: Equatable> {
    let identity: Identity
    let state: TextState
    let multiline: Bool

    func insert(_ text: String, read: () throws -> Self, write: (String) throws -> Void) throws {
        let expected = try state.replacement(text, multiline: multiline)
        let current = try read()
        guard current.identity == identity, current.multiline == multiline, current.state.range == state.range,
              current.state.value.utf16.elementsEqual(state.value.utf16) else { throw Refusal.unsafe }
        try write(text)
        // An unconfirmed edit may have succeeded. Never retry or undo it.
        let after = try read()
        guard after.identity == identity, after.state.value.utf16.elementsEqual(expected.utf16) else {
            throw Refusal.unsafe
        }
    }
}

private let system = AXUIElementCreateSystemWide()

private func pid(_ e: AXUIElement) throws -> pid_t {
    var result: pid_t = 0
    guard AXUIElementGetPid(e, &result) == .success, result > 0 else { throw Refusal.unsafe }
    return result
}

private func attribute(_ e: AXUIElement, _ name: String) throws -> CFTypeRef? {
    var value: CFTypeRef?
    switch AXUIElementCopyAttributeValue(e, name as CFString, &value) {
    case .success: return value
    case .attributeUnsupported, .noValue: return nil
    default: throw Refusal.unsafe
    }
}

private func element(_ e: AXUIElement, _ name: String) throws -> AXUIElement {
    guard let raw = try attribute(e, name), CFGetTypeID(raw) == AXUIElementGetTypeID() else { throw Refusal.unsafe }
    return raw as! AXUIElement
}

private func string(_ e: AXUIElement, _ name: String) throws -> String? {
    guard let raw = try attribute(e, name) else { return nil }
    guard let s = raw as? String else { throw Refusal.unsafe }
    return s
}

private func flag(_ e: AXUIElement, _ name: String) throws -> Bool? {
    guard let raw = try attribute(e, name) else { return nil }
    guard CFGetTypeID(raw) == CFBooleanGetTypeID(), let b = raw as? Bool else { throw Refusal.unsafe }
    return b
}

private func unpack(_ raw: CFTypeRef?, _ kind: AXValueType, _ output: UnsafeMutableRawPointer) throws {
    guard let raw = raw, CFGetTypeID(raw) == AXValueGetTypeID(),
          AXValueGetType(raw as! AXValue) == kind,
          AXValueGetValue(raw as! AXValue, kind, output) else { throw Refusal.unsafe }
}

private func bounds(_ e: AXUIElement) throws -> CGRect {
    var point = CGPoint.zero, size = CGSize.zero
    try unpack(attribute(e, "AXPosition"), .cgPoint, &point)
    try unpack(attribute(e, "AXSize"), .cgSize, &size)
    guard abs(point.x) < 1000000, abs(point.y) < 1000000, size.width > 0, size.width < 1000000,
          size.height > 0, size.height < 1000000 else { throw Refusal.unsafe }
    return CGRect(origin: point, size: size)
}

private func selection(_ e: AXUIElement) throws -> NSRange {
    var range = CFRange()
    try unpack(attribute(e, "AXSelectedTextRange"), .cfRange, &range)
    if let raw = try attribute(e, "AXSelectedTextRanges") {
        guard let ranges = raw as? [AnyObject], ranges.count == 1 else { throw Refusal.unsafe }
        var only = CFRange()
        try unpack(ranges[0], .cfRange, &only)
        guard only.location == range.location, only.length == range.length else { throw Refusal.unsafe }
    }
    guard range.location >= 0, range.length >= 0 else { throw Refusal.unsafe }
    return NSRange(location: range.location, length: range.length)
}

private func checkVisible(_ e: AXUIElement) throws {
    guard try flag(e, "AXHidden") != true, try flag(e, "AXProtectedContent") != true,
          try string(e, "AXSubrole") != "AXSecureTextField" else { throw Refusal.unsafe }
}

private func metadata(_ e: AXUIElement, field: Bool) throws -> [Data?] {
    try checkVisible(e)
    var values = [Data?]()
    for key in ["AXRole", "AXSubrole", "AXIdentifier", "AXTitle", "AXDescription", "AXHelp",
                "AXPlaceholderValue", "AXDocument"] {
        let s = try string(e, key)
        if let s = s, s.utf16.count > 4096 || FieldPolicy.sensitive(s, field: field) { throw Refusal.unsafe }
        values.append(s.map { Data($0.utf8) })
    }
    return values
}

private struct Window {
    let app: AXUIElement
    let window: AXUIElement
    let owner: pid_t
    let name: String
    let frame: CGRect
    let info: [Data?]

    init(excluding own: pid_t, required: pid_t? = nil) throws {
        let front = try element(system, "AXFocusedApplication")
        let id = try pid(front)
        guard id != own, id != getpid(), required == nil || required == id,
              let running = NSRunningApplication(processIdentifier: id),
              let label = running.localizedName, label != "SignFlow" else { throw Refusal.unsafe }
        let w = try element(front, "AXFocusedWindow")
        guard try pid(w) == id, try string(w, "AXRole") == "AXWindow",
              try flag(w, "AXMinimized") != true else { throw Refusal.unsafe }
        app = front
        owner = id
        window = w
        info = try metadata(w, field: false)
        frame = try bounds(w)
        let clean = label.replacingOccurrences(of: #"[^\p{L}\p{N} ._-]"#, with: "", options: .regularExpression)
        name = clean.isEmpty || clean.utf16.count > 64 ? "Application" : clean
    }

    func focused() throws -> AXUIElement {
        let field = try element(app, "AXFocusedUIElement")
        guard try pid(field) == owner, try flag(field, "AXFocused") == true,
              try CFEqual(element(field, "AXWindow"), window) else { throw Refusal.unsafe }
        return field
    }
}

// Compare opaque AX objects AND the path to the same window. A recycled
// control or a different document in that window invalidates the snapshot.
private struct Binding: Equatable {
    let window: Window
    let field: AXUIElement
    let path: [AXUIElement]
    let info: [Data?]

    static func == (a: Binding, b: Binding) -> Bool {
        a.window.owner == b.window.owner && a.window.info == b.window.info &&
        CFEqual(a.window.window, b.window.window) && a.info == b.info &&
        a.path.count == b.path.count && zip(a.path, b.path).allSatisfy { CFEqual($0.0, $0.1) }
    }

    init(_ window: Window) throws {
        let field = try window.focused()
        guard let role = try string(field, "AXRole"), ["AXTextArea", "AXTextField"].contains(role),
              try flag(field, "AXEnabled") == true,
              try window.frame.intersects(bounds(field)) else { throw Refusal.unsafe }
        var path = [AXUIElement](), info = [Data?]()
        var node = field
        while !CFEqual(node, window.window) {
            guard path.count < 32, try pid(node) == window.owner else { throw Refusal.unsafe }
            if !path.isEmpty {
                guard let role = try string(node, "AXRole"),
                      ["AXGroup", "AXSplitGroup", "AXScrollArea", "AXLayoutArea", "AXTabGroup"].contains(role)
                else { throw Refusal.unsafe }
            }
            info += try metadata(node, field: path.isEmpty)
            path.append(node)
            node = try element(node, "AXParent")
        }
        if try attribute(field, "AXTitleUIElement") != nil {
            let label = try element(field, "AXTitleUIElement")
            guard try pid(label) == window.owner, try string(label, "AXRole") == "AXStaticText" else { throw Refusal.unsafe }
            info += try metadata(label, field: true)
            let text = try string(label, "AXValue") ?? ""
            guard !FieldPolicy.sensitive(text, field: true) else { throw Refusal.unsafe }
            info.append(Data(text.utf8))
            path.append(label)
        }
        self.field = field
        self.window = window
        self.path = path
        self.info = info
    }

    func verifyFocus() throws {
        guard try CFEqual(element(system, "AXFocusedApplication"), window.app),
              try CFEqual(element(window.app, "AXFocusedWindow"), window.window),
              try CFEqual(window.focused(), field) else { throw Refusal.unsafe }
    }
}

private func capture(_ own: pid_t, required: pid_t?) throws -> Destination<Binding> {
    let binding = try Binding(Window(excluding: own, required: required))
    let e = binding.field
    var writable = DarwinBoolean(false)
    guard AXUIElementIsAttributeSettable(e, "AXSelectedText" as CFString, &writable) == .success,
          writable.boolValue, let value = try string(e, "AXValue"),
          let selected = try string(e, "AXSelectedText") else { throw Refusal.unsafe }
    let state = try TextState(value, selection(e), selected: selected)
    let multiline = try string(e, "AXRole") == "AXTextArea"
    try binding.verifyFocus()
    return Destination(identity: binding, state: state, multiline: multiline)
}

private func input(_ binding: Binding, own: pid_t) throws -> String {
    var buffer = Data()
    let deadline = ProcessInfo.processInfo.systemUptime + 300
    var pipe = pollfd(fd: STDIN_FILENO, events: Int16(POLLIN), revents: 0)
    while ProcessInfo.processInfo.systemUptime < deadline {
        let ready = Darwin.poll(&pipe, 1, 150)
        guard ready >= 0 else { throw Refusal.unsafe }
        if ready == 0 {
            // Only while a shortcut is pending. Never read another field's contents.
            if try pid(element(system, "AXFocusedApplication")) != own { try binding.verifyFocus() }
            continue
        }
        let data = FileHandle.standardInput.readData(ofLength: 4096)
        guard !data.isEmpty else { throw Refusal.unsafe }
        buffer.append(data)
        guard buffer.count <= 65537 else { throw Refusal.unsafe }
        if buffer.last == 10 {
            buffer.removeLast()
            guard let decoded = Data(base64Encoded: buffer),
                  let text = String(data: decoded, encoding: .utf8) else { throw Refusal.unsafe }
            return text
        }
    }
    throw Refusal.unsafe
}

func runTarget(_ own: pid_t, required: pid_t? = nil) throws {
    let saved = try capture(own, required: required)
    let binding = saved.identity
    let r = try bounds(binding.field).integral
    let count = saved.state.range.length
    let suffix = count == 0 ? "" : " - replace \(count) characters"
    let placement = "\(Int(r.minX)),\(Int(r.minY)),\(Int(r.width)),\(Int(r.height))"
    let label = "\(binding.window.name) - text field\(suffix)\t\(placement)\n"
    FileHandle.standardOutput.write(Data(label.utf8))
    let text = try input(binding, own: own)

    // Electron may briefly own focus during review. Never activate a window.
    let deadline = ProcessInfo.processInfo.systemUptime + 0.7
    while try pid(element(system, "AXFocusedApplication")) == own {
        guard ProcessInfo.processInfo.systemUptime < deadline else { throw Refusal.unsafe }
        Thread.sleep(forTimeInterval: 0.025)
    }
    try binding.verifyFocus()
    try saved.insert(text, read: { try capture(own, required: binding.window.owner) }) { insert in
        let e = binding.field
        try binding.verifyFocus()
        guard AXIsProcessTrusted(), try selection(e) == saved.state.range,
              AXUIElementSetAttributeValue(e, "AXSelectedText" as CFString, insert as CFString) == .success
        else { throw Refusal.unsafe }
    }
}

private struct Line: Codable {
    let text: String
    let x, y, width, height: CGFloat

    init(_ text: String, _ r: CGRect) {
        self.text = text
        x = r.minX
        y = r.minY
        width = r.width
        height = r.height
    }
}

private struct Preview: Encodable {
    let identity, app: String
    let method = "ax"
    let lines: [Line]
}

// Public window metadata supplies the on-screen window number and occlusion
// geometry. Never ask for images or names. Ambiguous same-size windows fail.
private struct VisibleArea {
    let identity: String
    let region: CGRect
    let covered: [CGRect]
    let displays: [CGRect]

    init(_ window: Window, crop: String) throws {
        let parts = crop.components(separatedBy: ",")
        let c = parts.compactMap { Double($0) }
        guard parts.count == 4, c.count == 4, c.allSatisfy({ $0 >= 0 && $0 <= 1 }),
              c[2] > 0, c[3] > 0, c[0]+c[2] <= 1, c[1]+c[3] <= 1,
              let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                     kCGNullWindowID) as? [[String: Any]],
              let date = NSRunningApplication(processIdentifier: window.owner)?.launchDate else { throw Refusal.unsafe }
        let frame = window.frame
        region = CGRect(x: frame.minX + frame.width * CGFloat(c[0]), y: frame.minY + frame.height * CGFloat(c[1]),
                        width: frame.width * CGFloat(c[2]), height: frame.height * CGFloat(c[3]))
        var blocks = [CGRect](), number: Int?
        for row in rows {
            guard let owner = row[kCGWindowOwnerPID as String] as? Int,
                  let rect = row[kCGWindowBounds as String] as? [String: CGFloat],
                  let x = rect["X"], let y = rect["Y"], let w = rect["Width"], let h = rect["Height"]
            else { throw Refusal.unsafe }
            let box = CGRect(x: x, y: y, width: w, height: h)
            if owner == Int(window.owner), box.integral == frame.integral {
                guard number == nil, let n = row[kCGWindowNumber as String] as? Int else { throw Refusal.unsafe }
                number = n
            } else if number == nil && box.intersects(frame) {
                blocks.append(box)
            }
        }
        guard let number = number else { throw Refusal.unsafe }
        let fingerprint = try JSONEncoder().encode(window.info + [Data(crop.utf8)])
        let hash = SHA256.hash(data: fingerprint).map { String(format: "%02X", $0) }.joined()
        identity = "\(number),\(window.owner),\(Int64(date.timeIntervalSince1970 * 1000000)),\(hash)"
        covered = blocks
        var ids = [CGDirectDisplayID](repeating: 0, count: 32)
        var n: UInt32 = 0
        guard CGGetActiveDisplayList(32, &ids, &n) == .success else { throw Refusal.unsafe }
        displays = ids.prefix(Int(n)).map { CGDisplayBounds($0) }
    }

    func contains(_ r: CGRect) -> Bool {
        !r.isEmpty && region.contains(r) && displays.contains(where: { $0.contains(r) }) &&
            !covered.contains(where: { $0.intersects(r) })
    }
}

private func selectedLine(_ window: Window, _ area: VisibleArea) throws -> Line {
    let binding = try Binding(window)
    let e = binding.field
    let range = try selection(e)
    guard range.length > 0, range.length <= 4096 else { throw Refusal.unsafe }
    var offsets = CFRange(location: range.location, length: range.length)
    var result: CFTypeRef?
    guard let parameter = AXValueCreate(.cfRange, &offsets),
          AXUIElementCopyParameterizedAttributeValue(e, "AXBoundsForRange" as CFString, parameter, &result) == .success
    else { throw Refusal.unsafe }
    var box = CGRect.zero
    try unpack(result, .cgRect, &box)
    guard area.contains(box), try bounds(e).contains(box),
          let text = try string(e, "AXSelectedText"), text.utf16.count == range.length,
          FieldPolicy.source(text), try selection(e) == range, try Binding(window) == binding
    else { throw Refusal.unsafe }
    return Line(text, box)
}

private func staticLines(_ window: Window, _ area: VisibleArea) throws -> [Line] {
    var remaining = 500
    var lines = [Line]()
    func visit(_ parent: AXUIElement, _ clip: CGRect, depth: Int) throws {
        guard depth <= 30, let raw = try attribute(parent, "AXChildren"),
              let children = raw as? [AnyObject], children.count <= remaining else { throw Refusal.unsafe }
        remaining -= children.count
        for child in children {
            guard CFGetTypeID(child) == AXUIElementGetTypeID() else { throw Refusal.unsafe }
            let e = child as! AXUIElement
            guard try pid(e) == window.owner, let role = try string(e, "AXRole"),
                  ["AXGroup", "AXScrollArea", "AXSplitGroup", "AXLayoutArea", "AXStaticText"].contains(role)
            else { continue }
            try checkVisible(e)
            guard try CFEqual(element(e, "AXWindow"), window.window),
                  try flag(e, "AXEditable") != true else { continue }
            let r = try bounds(e)
            if !clip.intersects(r) { continue }
            if role == "AXStaticText" {
                guard clip.contains(r), area.contains(r),
                      let s = try string(e, "AXValue"), FieldPolicy.source(s) else { continue }
                lines.append(Line(s, r))
                guard lines.count <= 160 else { throw Refusal.unsafe }
            } else {
                try visit(e, clip.intersection(r), depth: depth + 1)
            }
        }
    }
    try visit(window.window, area.region, depth: 0)
    return lines.sorted { $0.y == $1.y ? $0.x < $1.x : $0.y < $1.y }
}

private func source(_ own: pid_t, _ args: [String]) throws -> Data {
    guard ["selection", "window"].contains(args[1]), args[2] == "-", args[4] == "auto",
          args[1] != "selection" || args[3] == "0,0,1,1" else { throw Refusal.unsafe }
    let window = try Window(excluding: own)
    let area = try VisibleArea(window, crop: args[3])
    guard args[5] == "-" || args[5] == area.identity else { throw Refusal.unsafe }
    let lines = try args[1] == "selection" ? [selectedLine(window, area)] : staticLines(window, area)
    let final = try Window(excluding: own, required: window.owner)
    let after = try VisibleArea(final, crop: args[3])
    guard !lines.isEmpty, lines.map({ $0.text }).joined(separator: "\n").utf16.count <= 16384,
          CFEqual(window.window, final.window), area.identity == after.identity,
          area.region == after.region, area.covered == after.covered, area.displays == after.displays
    else { throw Refusal.unsafe }
    return try JSONEncoder().encode(Preview(identity: area.identity, app: window.name, lines: lines))
}

func prepareAX() throws {
    guard AXUIElementSetMessagingTimeout(system, 0.25) == .success else { throw Refusal.unsafe }
}

#if !AX_TEST
@main struct SignFlowAX {
    static func main() {
        let args = Array(CommandLine.arguments.dropFirst())
        guard AXIsProcessTrusted() else { exit(2) }
        if args == ["--trusted"] { return }
        guard let first = args.first, let own = pid_t(first), own > 0 else { exit(1) }
        do {
            try prepareAX()
            if args.count == 1 || (args.count == 2 && args[1] == "--context") {
                try runTarget(own)
            } else if args.count == 6 {
                FileHandle.standardOutput.write(try source(own, args))
            } else { exit(1) }
        } catch { exit(1) }
    }
}
#endif
