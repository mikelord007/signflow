// One invocation for one destination or one explicitly requested source.
// Context edits use AX only. --paste allows a single process-targeted Command+V.
import AppKit
import ApplicationServices
import CryptoKit
import Darwin

enum Refusal: Error { case unsafe }

// Only the test build emits the rejecting guard's source location. Never
// log field values, labels, window titles or any other AX data.
private func refuse(_ line: UInt = #line, _ fn: String = #function) -> Refusal {
    #if AX_TRACE
    FileHandle.standardError.write(Data("AX fixture refusal in \(fn) at line \(line)\n".utf8))
    #elseif AX_TEST
    if CommandLine.arguments.contains("--fixture-client") {
        FileHandle.standardError.write(Data("AX fixture refusal in \(fn) at line \(line)\n".utf8))
    }
    #endif
    return .unsafe
}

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
    let layoutBreak: Bool

    init(_ value: String, _ range: NSRange, selected: String, layoutBreak: Bool = false) throws {
        let n = value.utf16.count
        guard n <= 30000, range.location >= 0, range.location <= n,
              range.length >= 0, range.length <= n - range.location,
              !value.contains("\0"), !value.contains("\u{fffc}"),
              let indices = Range(range, in: value),
              indices.lowerBound == value.endIndex || value.indices.contains(indices.lowerBound),
              indices.upperBound == value.endIndex || value.indices.contains(indices.upperBound),
              value[indices].utf16.elementsEqual(selected.utf16) else { throw refuse() }
        self.value = value
        self.range = range
        self.layoutBreak = layoutBreak
    }

    func replacement(_ text: String, multiline: Bool) throws -> String {
        guard text.utf16.count <= 16384, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              text.utf16.allSatisfy({ ($0 >= 32 && $0 != 127 && $0 != 0xfffc) || [9, 10, 13].contains($0) }),
              multiline || text.rangeOfCharacter(from: .newlines) == nil,
              let indices = Range(range, in: value) else { throw refuse() }
        let result = layoutBreak ? text : value.replacingCharacters(in: indices, with: text)
        guard result.utf16.count <= 30000 else { throw refuse() }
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
              current.state.layoutBreak == state.layoutBreak,
              current.state.value.utf16.elementsEqual(state.value.utf16) else { throw refuse() }
        try write(text)
        // An unconfirmed edit may have succeeded. Never retry or undo it.
        let after = try read()
        guard after.identity == identity, after.state.value.utf16.elementsEqual(expected.utf16) else {
            #if AX_TRACE
            let same = after.identity == identity
            let unchanged = after.state.value.utf16.elementsEqual(state.value.utf16)
            FileHandle.standardError.write(Data("AX post-write identity=\(same) unchanged=\(unchanged)\n".utf8))
            #endif
            throw refuse()
        }
    }
}

let axSystem = AXUIElementCreateSystemWide()

func pid(_ e: AXUIElement) throws -> pid_t {
    var result: pid_t = 0
    guard AXUIElementGetPid(e, &result) == .success, result > 0 else { throw refuse() }
    return result
}

func attribute(_ e: AXUIElement, _ name: String, appKitHint: Bool = false) throws -> CFTypeRef? {
    var value: CFTypeRef?
    let result = AXUIElementCopyAttributeValue(e, name as CFString, &value)
    switch result {
    case .success: return value
    case .attributeUnsupported, .noValue: return nil
    // NSTextView can return kAXErrorFailure for unset optional hints.
    // Record absence in the binding. Never ignore AXCannotComplete or
    // failures for protected status, role, focus, value or selection.
    case .failure where appKitHint &&
        ["AXIdentifier", "AXDescription", "AXHelp", "AXTitle", "AXPlaceholderValue", "AXDocument"].contains(name):
        return nil
    default:
        #if AX_TEST || AX_TRACE
        FileHandle.standardError.write(Data("AX fixture read \(name) failed with code \(result.rawValue)\n".utf8))
        #endif
        throw refuse()
    }
}

func element(_ e: AXUIElement, _ name: String) throws -> AXUIElement {
    guard let raw = try attribute(e, name), CFGetTypeID(raw) == AXUIElementGetTypeID() else {
        #if AX_TEST || AX_TRACE
        FileHandle.standardError.write(Data("AX fixture missing element \(name)\n".utf8))
        #endif
        throw refuse()
    }
    return raw as! AXUIElement
}

func string(_ e: AXUIElement, _ name: String, appKitHint: Bool = false) throws -> String? {
    guard let raw = try attribute(e, name, appKitHint: appKitHint) else { return nil }
    guard let s = raw as? String else { throw refuse() }
    return s
}

func flag(_ e: AXUIElement, _ name: String) throws -> Bool? {
    guard let raw = try attribute(e, name) else { return nil }
    guard CFGetTypeID(raw) == CFBooleanGetTypeID(), let b = raw as? Bool else { throw refuse() }
    return b
}

private func unpack(_ raw: CFTypeRef?, _ kind: AXValueType, _ output: UnsafeMutableRawPointer) throws {
    guard let raw = raw, CFGetTypeID(raw) == AXValueGetTypeID(),
          AXValueGetType(raw as! AXValue) == kind,
          AXValueGetValue(raw as! AXValue, kind, output) else { throw refuse() }
}

func bounds(_ e: AXUIElement) throws -> CGRect {
    var point = CGPoint.zero, size = CGSize.zero
    try unpack(attribute(e, "AXPosition"), .cgPoint, &point)
    try unpack(attribute(e, "AXSize"), .cgSize, &size)
    guard abs(point.x) < 1000000, abs(point.y) < 1000000, size.width > 0, size.width < 1000000,
          size.height > 0, size.height < 1000000 else { throw refuse() }
    return CGRect(origin: point, size: size)
}

private func selection(_ e: AXUIElement) throws -> NSRange {
    var range = CFRange()
    try unpack(attribute(e, "AXSelectedTextRange"), .cfRange, &range)
    if let raw = try attribute(e, "AXSelectedTextRanges") {
        guard let ranges = raw as? [AnyObject], ranges.count == 1 else { throw refuse() }
        var only = CFRange()
        try unpack(ranges[0], .cfRange, &only)
        guard only.location == range.location, only.length == range.length else { throw refuse() }
    }
    guard range.location >= 0, range.length >= 0 else { throw refuse() }
    return NSRange(location: range.location, length: range.length)
}

func checkVisible(_ e: AXUIElement) throws {
    guard try flag(e, "AXHidden") != true, try flag(e, "AXProtectedContent") != true,
          try string(e, "AXSubrole") != "AXSecureTextField" else { throw refuse() }
}

func metadata(_ e: AXUIElement, field: Bool, appKit: Bool = false) throws -> [Data?] {
    try checkVisible(e)
    var values = [Data?]()
    for key in ["AXRole", "AXSubrole", "AXIdentifier", "AXTitle", "AXDescription", "AXHelp",
                "AXPlaceholderValue", "AXDocument"] {
        let s = try string(e, key, appKitHint: appKit)
        if let s = s, s.utf16.count > 4096 || FieldPolicy.sensitive(s, field: field) {
            #if AX_TRACE
            let secret = FieldPolicy.sensitive(s)
            let diagnostic = "AX hint refusal attribute=\(key) sensitive=\(secret) recipientCheck=\(field) tooLong=\(s.utf16.count > 4096)\n"
            FileHandle.standardError.write(Data(diagnostic.utf8))
            #endif
            throw refuse()
        }
        values.append(s.map { Data($0.utf8) })
    }
    return values
}

// Some macOS hosts return AXCannotComplete for AXFocusedApplication on
// the system-wide element. Launch Services identifies the foreground process.
// Verify AXFrontmost independently on that application before accessing it.
private func foreground() throws -> AXUIElement {
    // Deliver NSWorkspace activation notifications during the stdin wait.
    CFRunLoopRunInMode(.defaultMode, 0.001, false)
    guard let current = NSWorkspace.shared.frontmostApplication,
          current.processIdentifier > 0, !current.isTerminated else { throw refuse() }
    let app = AXUIElementCreateApplication(current.processIdentifier)
    guard try flag(app, "AXFrontmost") == true else { throw refuse() }
    return app
}

// Command-line Cocoa apps can have no NSRunningApplication.launchDate.
// Use the kernel's process start time, including microseconds, to bind PIDs.
func processStart(_ id: pid_t) throws -> Int64 {
    var info = proc_bsdinfo()
    let size = Int32(MemoryLayout<proc_bsdinfo>.size)
    guard proc_pidinfo(id, Int32(PROC_PIDTBSDINFO), 0, &info, size) == size,
          info.pbi_start_tvsec > 0 else { throw refuse() }
    return Int64(info.pbi_start_tvsec) * 1000000 + Int64(info.pbi_start_tvusec)
}

struct Window {
    let app: AXUIElement
    let window: AXUIElement
    let owner: pid_t
    let name: String
    let frame: CGRect
    let info: [Data?]
    let browser: Bool
    let chromium: Bool

    init(excluding own: pid_t, required: pid_t? = nil, displayApp: AXUIElement? = nil,
         displayWindow: AXUIElement? = nil) throws {
        let front = try displayApp ?? foreground()
        let id = try pid(front)
        guard id != own, id != getpid(), required == nil || required == id,
              let running = NSRunningApplication(processIdentifier: id),
              running.bundleIdentifier != "org.signflow.desktop",
              running.localizedName != "SignFlow" else { throw refuse() }
        let label = running.localizedName ?? "Application"
        let w = try displayWindow ?? element(front, "AXFocusedWindow")
        guard try pid(w) == id, try string(w, "AXRole") == "AXWindow",
              try flag(w, "AXMinimized") != true else { throw refuse() }
        let bundle = running.bundleIdentifier ?? ""
        chromium = ["com.google.Chrome", "com.microsoft.edgemac", "ai.perplexity.comet",
                    "com.brave.Browser"].contains(bundle)
        browser = ["com.google.Chrome", "com.microsoft.edgemac", "ai.perplexity.comet",
                   "com.brave.Browser", "com.apple.Safari", "org.mozilla.firefox"].contains(bundle)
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
              try CFEqual(element(field, "AXWindow"), window) else { throw refuse() }
        return field
    }
}

// Compare opaque AX objects AND the path to the same window. A recycled
// control or a different document in that window invalidates the snapshot.
private struct Binding: Equatable {
    let window: Window
    let field: AXUIElement
    let path: [AXUIElement]
    let address: Bool
    let page: AXUIElement?
    let info: [Data?]

    static func == (a: Binding, b: Binding) -> Bool {
        a.address == b.address && a.window.owner == b.window.owner && a.window.info == b.window.info &&
        CFEqual(a.window.window, b.window.window) && a.info == b.info &&
        a.path.count == b.path.count && zip(a.path, b.path).allSatisfy { CFEqual($0.0, $0.1) }
    }

    init(_ window: Window, selectionOnly: Bool = false, expectedPage: AXUIElement? = nil, quick: Bool = false) throws {
        let field = try window.focused()
        try checkVisible(field)
        guard let role = try string(field, "AXRole") else { throw refuse() }
        let document = selectionOnly && (role == "AXWebArea" || role == "AXStaticText")
        let search = role == "AXComboBox" && window.browser
        if search {
            let name = try string(field, "AXDescription") ?? string(field, "AXTitle") ?? ""
            guard matches(name, #"(?i)\bsearch\b"#), try flag(field, "AXExpanded") == false
            else { throw refuse() }
        }
        // AppKit's NSTextView can omit AXEnabled. A focused native text
        // area must still expose writable AXSelectedText for insertion.
        guard document || search || ["AXTextArea", "AXTextField"].contains(role),
              try flag(field, "AXEnabled") ?? (document || (role == "AXTextArea" && !window.browser)),
              try window.frame.intersects(bounds(field)) else { throw refuse() }
        var path = [AXUIElement](), info = [Data?]()
        var node = field, web = false, toolbar = false
        while !CFEqual(node, window.window) {
            guard path.count < 32, try pid(node) == window.owner else { throw refuse() }
            if path.isEmpty && role == "AXWebArea" {
                web = true
                info.append(try route(node))
            } else if !path.isEmpty {
                switch try string(node, "AXRole") {
                case "AXGroup", "AXSplitGroup", "AXScrollArea", "AXLayoutArea", "AXTabGroup",
                     "AXSection", "AXForm", "AXLandmark", "AXGenericElement": break
                case "AXWebArea":
                    guard !web, !toolbar else { throw refuse() }
                    web = true
                    info.append(try route(node))
                case "AXToolbar":
                    guard !web, !selectionOnly, window.browser, role == "AXTextField" else { throw refuse() }
                    toolbar = true
                default: throw refuse()
                }
            }
            if !path.isEmpty {
                info += try metadata(node, field: false, appKit: !window.browser && role == "AXTextArea")
            }
            path.append(node)
            node = try element(node, "AXParent")
        }
        if toolbar {
            let hints = try ["AXDescription", "AXIdentifier", "AXTitle", "AXPlaceholderValue"]
                .compactMap { try string(field, $0)?.lowercased() }
            let addressLabels = ["address and search bar", "address bar", "search or enter web address",
                                 "smart search field", "location bar", "omnibox"]
            guard hints.contains(where: { addressLabels.contains($0) }) else { throw refuse() }
            // The omnibox belongs to the browser window. Suggestions can
            // add a second web area. Quick paste targets the focused toolbar
            // field itself, while reviewed AX edits still bind the page.
            if quick {
                page = nil
            } else {
                guard let current = try documentRoot(window, matching: expectedPage) else { throw refuse() }
                page = current
                path.append(current)
                info.append(try route(current))
            }
        } else {
            page = nil
        }
        guard (!window.browser || web || toolbar), !search || web else { throw refuse() }
        // Only the positively identified native address bar can bypass
        // recipient heuristics. Check its security and payment hints as usual.
        address = toolbar
        info += try metadata(field, field: !toolbar, appKit: !window.browser && role == "AXTextArea")
        if try attribute(field, "AXTitleUIElement") != nil {
            let label = try element(field, "AXTitleUIElement")
            guard try pid(label) == window.owner, try string(label, "AXRole") == "AXStaticText" else { throw refuse() }
            info += try metadata(label, field: true)
            let text = try string(label, "AXValue") ?? ""
            guard !FieldPolicy.sensitive(text, field: true) else { throw refuse() }
            info.append(Data(text.utf8))
            path.append(label)
        }
        self.field = field
        self.window = window
        self.path = path
        self.info = info
    }

    func verifyFocus() throws {
        guard try CFEqual(foreground(), window.app),
              try CFEqual(element(window.app, "AXFocusedWindow"), window.window),
              try CFEqual(window.focused(), field) else { throw refuse() }
    }
}

// A plain empty paragraph can expose its single trailing layout break
// as a newline. No nested links, other text, controls or siblings.
private func emptyParagraph(_ field: AXUIElement) throws -> Bool {
    var remaining = 2
    let nodes = try children(field, budget: &remaining)
    guard nodes.count == 1, try string(nodes[0], "AXRole") == "AXGroup",
          try pid(nodes[0]) == pid(field) else { return false }
    try checkVisible(nodes[0])
    let leaves = try children(nodes[0], budget: &remaining)
    #if AX_TRACE
    FileHandle.standardError.write(Data("AX paragraph leaves=\(leaves.count)\n".utf8))
    #endif
    guard leaves.count <= 1 else { return false }
    for e in nodes + leaves {
        try checkVisible(e)
        guard try pid(e) == pid(field),
              (try string(e, "AXTitle") ?? "").isEmpty,
              (try string(e, "AXDescription") ?? "").isEmpty,
              ["", "\n"].contains(try string(e, "AXValue") ?? "") else { return false }
    }
    if let leaf = leaves.first {
        guard let role = try string(leaf,"AXRole"), ["AXStaticText","AXLineBreak"].contains(role),
              try children(leaf, budget: &remaining).isEmpty else { return false }
    }
    return true
}

private func capture(_ own: pid_t, required: pid_t?, expectedPage: AXUIElement? = nil) throws -> Destination<Binding> {
    let window = try Window(excluding: own, required: required)
    #if AX_TEST || AX_TRACE
    if let element = try? element(window.app, "AXFocusedUIElement") {
        var writable = DarwinBoolean(false)
        let status = AXUIElementIsAttributeSettable(element, "AXSelectedText" as CFString, &writable)
        let focused = (try? flag(element, "AXFocused")) == true
        let enabled = (try? flag(element, "AXEnabled")).map { String($0) } ?? "missing"
        let area = (try? string(element, "AXRole")) == "AXTextArea"
        let title = ["SignFlow offline fixture", "Example draft - Google Chrome"].contains((try? string(window.window, "AXTitle")) ?? "")
        let field = (try? string(element, "AXRole")) == "AXTextField"
        var value = DarwinBoolean(false)
        _ = AXUIElementIsAttributeSettable(element, "AXValue" as CFString, &value)
        let message = "AX fixture title=\(title) area=\(area) field=\(field) focused=\(focused) enabled=\(enabled) writable=\(writable.boolValue) status=\(status.rawValue) valueWritable=\(value.boolValue)\n"
        FileHandle.standardError.write(Data(message.utf8))
    }
    #endif
    let binding = try Binding(window, expectedPage: expectedPage)
    let e = binding.field
    var writable = DarwinBoolean(false)
    guard AXUIElementIsAttributeSettable(e, "AXSelectedText" as CFString, &writable) == .success,
          writable.boolValue, let value = try string(e, "AXValue") else { throw refuse() }
    let selected = try string(e, "AXSelectedText") ?? ""
    let range = try selection(e)
    let multiline = try string(e, "AXRole") == "AXTextArea"
    let blank = try window.chromium && multiline && value == "\n" && range.length == 0 && emptyParagraph(e)
    let state = try TextState(value, range, selected: selected, layoutBreak: blank)
    try binding.verifyFocus()
    return Destination(identity: binding, state: state, multiline: multiline)
}

// Chromium reports AXSelectedText as writable but silently ignores it.
// Decide once. Never replace a nonempty editor that could contain rich text.
// For a plain single-line field require character-count and range parity.
private func setter(_ target: Destination<Binding>) throws -> String {
    let binding = target.identity
    guard binding.window.chromium else { return "AXSelectedText" }
    let field = binding.field
    var writable = DarwinBoolean(false)
    var count: CFIndex = 0
    guard let role = try string(field, "AXRole"), ["AXTextField","AXTextArea"].contains(role),
          AXUIElementIsAttributeSettable(field, "AXValue" as CFString, &writable) == .success,
          writable.boolValue else { throw refuse() }
    let result = AXUIElementGetAttributeValueCount(field, "AXChildren" as CFString, &count)
    #if AX_TRACE
    let state = target.state
    let blank = state.value.isEmpty
    let br = state.value == "\n"
    var shape = "none"
    if count == 1, let items = try? attribute(field, "AXChildren") as? [AnyObject],
       let first = items.first, CFGetTypeID(first) == AXUIElementGetTypeID(),
       let childRole = try? string(first as! AXUIElement, "AXRole") {
        shape = ["AXGroup","AXStaticText","AXLineBreak","AXParagraph"].contains(childRole) ? childRole : "other"
    }
    let diagnostic = "AX browser blank=\(blank) break=\(br) children=\(count) first=\(shape) status=\(result.rawValue)\n"
    FileHandle.standardError.write(Data(diagnostic.utf8))
    #endif
    if target.state.layoutBreak {
        guard role == "AXTextArea", result == .success, count == 1, try emptyParagraph(field)
        else { throw refuse() }
        return "AXValue"
    }
    guard (result == .success && count == 0) || result == .attributeUnsupported else { throw refuse() }
    let size = target.state.value.utf16.count
    if binding.address {
        guard target.state.range == NSRange(location: 0, length: size) else { throw refuse() }
    } else if size > 0 {
        guard role == "AXTextField", result == .success,
              target.state.value.rangeOfCharacter(from: .newlines) == nil,
              let characters = try attribute(field, "AXNumberOfCharacters") as? Int,
              characters == size else { throw refuse() }
    }
    return "AXValue"
}

private func input(_ binding: Binding, own: pid_t) throws -> String {
    var buffer = Data()
    let deadline = ProcessInfo.processInfo.systemUptime + 300
    var pipe = pollfd(fd: STDIN_FILENO, events: Int16(POLLIN), revents: 0)
    while ProcessInfo.processInfo.systemUptime < deadline {
        let ready = Darwin.poll(&pipe, 1, 150)
        guard ready >= 0 else { throw refuse() }
        if ready == 0 {
            // Only while a shortcut is pending. Never read another field's contents.
            if try pid(foreground()) != own { try binding.verifyFocus() }
            continue
        }
        let data = FileHandle.standardInput.readData(ofLength: 4096)
        guard !data.isEmpty else { throw refuse() }
        buffer.append(data)
        guard buffer.count <= 65537 else { throw refuse() }
        if buffer.last == 10 {
            buffer.removeLast()
            guard let decoded = Data(base64Encoded: buffer),
                  let text = String(data: decoded, encoding: .utf8) else { throw refuse() }
            return text
        }
    }
    throw refuse()
}

// The temporary pasteboard contents carry a private nonce in addition to the
// post-write count. A user copy during the write or wait must take precedence.
enum QuickPaste {
    private static let marker = NSPasteboard.PasteboardType("org.signflow.paste-id")
    private static let transient = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
    private static let concealed = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")

    // Copy only raw representations. If we cannot preserve every item, leave
    // the pasteboard alone and allow a single, guarded AX edit instead.
    private static func snapshot(_ board: NSPasteboard) -> [NSPasteboardItem]? {
        guard let items = board.pasteboardItems, items.count <= 128 else { return nil }
        var saved = [NSPasteboardItem](), budget = 16 * 1024 * 1024
        for item in items {
            let types = item.types
            guard !types.isEmpty, types.count <= 64, !types.contains(concealed),
                  !types.contains(transient), !types.contains(marker) else { return nil }
            let copy = NSPasteboardItem()
            for type in types {
                guard let data = item.data(forType: type), data.count <= budget,
                      copy.setData(data, forType: type) else { return nil }
                budget -= data.count
            }
            saved.append(copy)
        }
        return saved
    }

    // false means setup was unavailable and no input was attempted.
    // Any failure after setup throws, so even a partial dispatch cannot retry.
    static func once(_ text: String, board: NSPasteboard, ready: () throws -> Void,
                     dispatch: () throws -> Void) throws -> Bool {
        let previous = board.changeCount
        guard let saved = snapshot(board) else { return false }
        let nonce = UUID().uuidString
        let item = NSPasteboardItem()
        guard item.setString(text, forType: .string), item.setString(nonce, forType: marker),
              item.setData(Data(), forType: transient) else { return false }
        try ready()
        guard board.changeCount == previous else { throw refuse() }
        let empty = board.prepareForNewContents(with: .currentHostOnly)
        guard board.changeCount == empty else { throw refuse() }
        let published = board.writeObjects([item])
        let count = board.changeCount
        func ours() -> Bool {
            board.changeCount == count && board.string(forType: marker) == nonce && board.changeCount == count
        }
        defer {
            if ours() || (!published && board.changeCount == empty && board.pasteboardItems?.isEmpty == true) {
                let cleared = board.prepareForNewContents(with: .currentHostOnly)
                if !saved.isEmpty && board.changeCount == cleared { _ = board.writeObjects(saved) }
            }
        }
        guard published else { return false }
        try ready()
        guard ours() else { throw refuse() }
        try dispatch()
        return true
    }
}

private func modifiersReleased() -> Bool {
    let flags = CGEventSource.flagsState(.combinedSessionState)
    return flags.intersection([.maskCommand, .maskShift, .maskControl, .maskAlternate]).isEmpty &&
        !CGEventSource.keyState(.combinedSessionState, key: 9)
}

private func paste(_ text: String, binding: Binding, own: pid_t) throws -> Bool {
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, text.utf16.count <= 16384,
          text.utf16.allSatisfy({ ($0 >= 32 && $0 != 127 && $0 != 0xfffc) || [9, 10, 13].contains($0) })
    else { throw refuse() }
    // Recovery can run while the user is releasing Command+Option+Z.
    let end = ProcessInfo.processInfo.systemUptime + 0.5
    while !modifiersReleased() {
        guard ProcessInfo.processInfo.systemUptime < end else { throw refuse() }
        Thread.sleep(forTimeInterval: 0.015)
    }
    let destination = binding.window.owner
    let ready = {
        let fresh = try pasteBinding(own, required: destination)
        guard binding == fresh, AXIsProcessTrusted(), modifiersReleased() else { throw refuse() }
        try fresh.verifyFocus()
    }
    guard CGPreflightPostEventAccess(),
          let down = CGEvent(keyboardEventSource: nil, virtualKey: 9, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: 9, keyDown: false) else { return false }
    down.flags = .maskCommand
    up.flags = .maskCommand
    return try QuickPaste.once(text, board: .general, ready: ready) {
        // Deliver directly to the checked process. Never send Enter or
        // replay a possibly successful paste, even if the app ignores it.
        down.postToPid(destination)
        up.postToPid(destination)
        Thread.sleep(forTimeInterval: 0.5)
    }
}

private func pasteBinding(_ own: pid_t, required: pid_t?) throws -> Binding {
    let binding = try Binding(Window(excluding: own, required: required), quick: true)
    // The app owns the splice. Rich text, placeholders and layout breaks
    // don't have to round-trip through AXValue for an ordinary paste.
    var writable = DarwinBoolean(false)
    let field = binding.field
    guard AXUIElementIsAttributeSettable(field, "AXSelectedText" as CFString, &writable) == .success,
          writable.boolValue, try flag(field, "AXEditable") != false else { throw refuse() }
    if binding.window.chromium {
        guard AXUIElementIsAttributeSettable(field, "AXValue" as CFString, &writable) == .success,
              writable.boolValue else { throw refuse() }
    }
    try binding.verifyFocus()
    return binding
}

func runTarget(_ own: pid_t, required: pid_t? = nil, quick: Bool = false) throws {
    let original = try quick ? nil : capture(own, required: required)
    let binding = try original?.identity ?? pasteBinding(own, required: required)
    let editAttribute = try original.map(setter)
    let r = try bounds(binding.field).integral
    let count = original?.state.range.length ?? 0
    let suffix = count == 0 ? "" : " - replace \(count) characters"
    let placement = "\(Int(r.minX)),\(Int(r.minY)),\(Int(r.width)),\(Int(r.height))"
    let kind = binding.address ? "address bar" : "text field"
    let label = "\(binding.window.name) - \(kind)\(suffix)\t\(placement)\n"
    FileHandle.standardOutput.write(Data(label.utf8))
    let text = try input(binding, own: own)

    // During review the app, window and text focus may return separately.
    // Wait only through absent focus or SignFlow's own foreground app.
    let deadline = ProcessInfo.processInfo.systemUptime + 0.7
    while true {
        guard ProcessInfo.processInfo.systemUptime <= deadline else { throw refuse() }
        let front = try foreground()
        if try pid(front) != own {
            guard CFEqual(front, binding.window.app) else { throw refuse() }
            if let w = try attribute(binding.window.app, "AXFocusedWindow") {
                guard CFEqual(w, binding.window.window) else { throw refuse() }
                if let field = try attribute(binding.window.app, "AXFocusedUIElement") {
                    guard CFEqual(field, binding.field) else { throw refuse() }
                    if try flag(binding.field, "AXFocused") == true { break }
                }
            }
        }
        Thread.sleep(forTimeInterval: 0.025)
    }
    try binding.verifyFocus()
    if quick {
        if try paste(text, binding: binding, own: own) { return }
        guard text.rangeOfCharacter(from: .controlCharacters.union(.newlines)) == nil else { throw refuse() }
    }
    let saved = try original ?? capture(own, required: binding.window.owner)
    guard binding == saved.identity else { throw refuse() }
    let attributeName = try editAttribute ?? setter(saved)
    // Omnibox suggestions may add a second web area after writing. Resolve
    // the original still-visible page by AX identity AND unchanged URL.
    var written = false
    try saved.insert(text, read: {
        try capture(own, required: binding.window.owner, expectedPage: written ? binding.page : nil)
    }) { insert in
        let e = binding.field
        try binding.verifyFocus()
        guard AXIsProcessTrusted(), try setter(saved) == attributeName,
              try string(e, "AXValue")?.utf16.elementsEqual(saved.state.value.utf16) == true,
              try selection(e) == saved.state.range else { throw refuse() }
        var payload = insert
        if attributeName == "AXValue" {
            let range = saved.state.range
            // Chromium does not reliably expose maxlength. Never risk
            // clipping an existing suffix with a length-growing splice.
            guard saved.state.layoutBreak || NSMaxRange(range) == saved.state.value.utf16.count ||
                    insert.utf16.count <= range.length else { throw refuse() }
            payload = try saved.state.replacement(insert, multiline: saved.multiline)
        }
        let status = AXUIElementSetAttributeValue(e, attributeName as CFString, payload as CFString)
        #if AX_TRACE
        FileHandle.standardError.write(Data("\(attributeName) write result=\(status.rawValue)\n".utf8))
        #endif
        guard status == .success else { throw refuse() }
        written = true
        // Chromium caches accessibility text in a separate renderer.
        // Allow its update to reach the browser before the single readback.
        if binding.window.browser { Thread.sleep(forTimeInterval: 0.12) }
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

// The Dock publishes a display-sized accessory window even when no panel
// is visible. Replace only that verified system layer with the non-work-area
// strips. Real Dock panels and all other foreground windows stay masked.
private func dockExclusions(_ box: CGRect, owner: Int, layer: Int) -> [CGRect]? {
    guard layer == 20, let id = pid_t(exactly: owner) else { return nil }
    let bundle = NSRunningApplication(processIdentifier: id)?.bundleIdentifier
    let dock = bundle == "com.apple.dock"
    #if AX_TRACE || AX_TEST
    let manager = bundle == "com.apple.WindowManager", server = bundle == "com.apple.WindowServer"
    FileHandle.standardError.write(Data("AX fixture isDock=\(dock) isWindowManager=\(manager) isWindowServer=\(server)\n".utf8))
    #endif
    guard dock else { return nil }
    let height = CGDisplayBounds(CGMainDisplayID()).height
    func global(_ frame: CGRect) -> CGRect {
        CGRect(x: frame.minX, y: height - frame.maxY, width: frame.width, height: frame.height)
    }
    guard let screen = NSScreen.screens.first(where: { global($0.frame) == box }) else { return nil }
    let safe = global(screen.visibleFrame).intersection(box).insetBy(dx: 2, dy: 2)
    guard !safe.isEmpty else { return nil }
    return [
        CGRect(x: box.minX, y: box.minY, width: box.width, height: safe.minY - box.minY),
        CGRect(x: box.minX, y: safe.maxY, width: box.width, height: box.maxY - safe.maxY),
        CGRect(x: box.minX, y: box.minY, width: safe.minX - box.minX, height: box.height),
        CGRect(x: safe.maxX, y: box.minY, width: box.maxX - safe.maxX, height: box.height)
    ].filter { !$0.isEmpty }
}

// Public window metadata supplies the on-screen window number and occlusion
// geometry. Never ask for images or names. Ambiguous same-size windows fail.
struct VisibleArea {
    let identity: String
    let windowID: Int
    let region: CGRect
    let covered: [CGRect]
    let displays: [CGRect]

    init(_ window: Window, crop: String) throws {
        let parts = crop.components(separatedBy: ",")
        let c = parts.compactMap { Double($0) }
        guard parts.count == 4, c.count == 4, c.allSatisfy({ $0 >= 0 && $0 <= 1 }),
              c[2] > 0, c[3] > 0, c[0]+c[2] <= 1, c[1]+c[3] <= 1,
              let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                     kCGNullWindowID) as? [[String: Any]] else { throw refuse() }
        let start = try processStart(window.owner)
        let frame = window.frame
        region = CGRect(x: frame.minX + frame.width * CGFloat(c[0]), y: frame.minY + frame.height * CGFloat(c[1]),
                        width: frame.width * CGFloat(c[2]), height: frame.height * CGFloat(c[3]))
        var blocks = [CGRect](), number: Int?
        for row in rows {
            guard let owner = row[kCGWindowOwnerPID as String] as? Int,
                  let rect = row[kCGWindowBounds as String] as? [String: CGFloat],
                  let x = rect["X"], let y = rect["Y"], let w = rect["Width"], let h = rect["Height"]
            else { throw refuse() }
            let box = CGRect(x: x, y: y, width: w, height: h)
            if owner == Int(window.owner), box.integral == frame.integral {
                guard number == nil, let n = row[kCGWindowNumber as String] as? Int else { throw refuse() }
                number = n
            } else if number == nil && box.intersects(frame) {
                let alpha = (row[kCGWindowAlpha as String] as? NSNumber)?.doubleValue
                let layer = row[kCGWindowLayer as String] as? Int ?? -1
                #if AX_TRACE || AX_TEST
                let summary = "AX fixture covering layer=\(layer) opacity=\(alpha ?? -1) sameApp=\(owner == Int(window.owner)) bounds=\(box)\n"
                FileHandle.standardError.write(Data(summary.utf8))
                #endif
                if alpha != 0 { blocks += dockExclusions(box, owner: owner, layer: layer) ?? [box] }
            }
        }
        guard let number = number else { throw refuse() }
        windowID = number
        let fingerprint = try JSONEncoder().encode(window.info + [try documentRoute(window)])
        let hash = SHA256.hash(data: fingerprint).map { String(format: "%02X", $0) }.joined()
        identity = "\(number),\(window.owner),\(start),\(hash)"
        covered = blocks
        var ids = [CGDirectDisplayID](repeating: 0, count: 32)
        var n: UInt32 = 0
        guard CGGetActiveDisplayList(32, &ids, &n) == .success else { throw refuse() }
        displays = ids.prefix(Int(n)).map { CGDisplayBounds($0) }
        #if AX_TRACE || AX_TEST
        FileHandle.standardError.write(Data("AX fixture region=\(region) displays=\(displays)\n".utf8))
        #endif
    }

    func contains(_ r: CGRect) -> Bool {
        !r.isEmpty && region.contains(r) && displays.contains(where: { $0.contains(r) }) &&
            !covered.contains(where: { $0.intersects(r) })
    }
}

private func selectedLine(_ window: Window, _ area: VisibleArea) throws -> Line {
    let binding = try Binding(window, selectionOnly: true)
    let e = binding.field
    let range = try selection(e)
    guard range.length > 0, range.length <= 4096 else { throw refuse() }
    var offsets = CFRange(location: range.location, length: range.length)
    var result: CFTypeRef?
    guard let parameter = AXValueCreate(.cfRange, &offsets),
          AXUIElementCopyParameterizedAttributeValue(e, "AXBoundsForRange" as CFString, parameter, &result) == .success
    else { throw refuse() }
    var box = CGRect.zero
    try unpack(result, .cgRect, &box)
    var hit: AXUIElement?
    guard area.contains(box), try bounds(e).contains(box),
          AXUIElementCopyElementAtPosition(window.app, Float(box.midX), Float(box.midY), &hit) == .success,
          let hit = hit, try CFEqual(element(hit, "AXWindow"), window.window),
          let text = try string(e, "AXSelectedText"), text.utf16.count == range.length,
          FieldPolicy.source(text), try selection(e) == range, try Binding(window, selectionOnly: true) == binding
    else { throw refuse() }
    return Line(text, box)
}

private func staticLines(_ window: Window, _ area: VisibleArea) throws -> [Line] {
    var remaining = 500
    let title = try string(window.window, "AXTitle")
    let titleElement = try attribute(window.window, "AXTitleUIElement")
    var lines = [Line]()
    func visit(_ parent: AXUIElement, _ clip: CGRect, web: Bool, depth: Int) throws {
        guard depth <= 30 else { throw refuse() }
        for e in try children(parent, budget: &remaining) {
            guard try pid(e) == window.owner, let role = try string(e, "AXRole"),
                  containers.contains(role) || (role == "AXWebArea" && !web) ||
                    (role == "AXStaticText" && (web || !window.browser)) else { continue }
            try checkVisible(e)
            guard try CFEqual(element(e, "AXWindow"), window.window),
                  try flag(e, "AXEditable") != true else { continue }
            let r = try bounds(e)
            if !clip.intersects(r) { continue }
            if role == "AXStaticText" {
                if let titleElement = titleElement, CFEqual(titleElement, e) { continue }
                let text = try string(e, "AXValue")
                #if AX_TEST
                let line = "AX label test visible=\(area.contains(r)) clipped=\(!clip.contains(r)) expected=\(text == "Thursday afternoon") title=\(text == title)\n"
                FileHandle.standardError.write(Data(line.utf8))
                #endif
                guard clip.contains(r), area.contains(r),
                      let s = text, s != title, FieldPolicy.source(s) else { continue }
                lines.append(Line(s, r))
                guard lines.count <= 160 else { throw refuse() }
            } else {
                try visit(e, clip.intersection(r), web: web || role == "AXWebArea", depth: depth + 1)
            }
        }
    }
    try visit(window.window, area.region, web: false, depth: 0)
    return lines.sorted { $0.y == $1.y ? $0.x < $1.x : $0.y < $1.y }
}

func source(_ own: pid_t, _ args: [String], required: pid_t? = nil) throws -> Data {
    guard args.count == 6, ["selection", "window"].contains(args[1]), args[2] == "-", args[4] == "auto",
          args[1] != "selection" || args[3] == "0,0,1,1" else { throw refuse() }
    let window = try Window(excluding: own, required: required)
    let area = try VisibleArea(window, crop: args[3])
    guard args[5] == "-" || args[5] == area.identity else { throw refuse() }
    let lines = try args[1] == "selection" ? [selectedLine(window, area)] : staticLines(window, area)
    let final = try Window(excluding: own, required: window.owner)
    let after = try VisibleArea(final, crop: args[3])
    guard lines.map({ $0.text }).joined(separator: "\n").utf16.count <= 16384,
          CFEqual(window.window, final.window), area.identity == after.identity,
          area.region == after.region, area.covered == after.covered, area.displays == after.displays
    else { throw refuse() }
    return try JSONEncoder().encode(Preview(identity: area.identity, app: window.name, lines: lines))
}

func prepareAX() throws {
    guard AXUIElementSetMessagingTimeout(axSystem, 0.65) == .success else { throw refuse() }
}

#if !AX_TEST && !AX_LIBRARY
@main struct SignFlowAX {
    static func main() {
        let args = Array(CommandLine.arguments.dropFirst())
        if args == ["--caps"] { caps(); return }
        guard AXIsProcessTrusted() else { exit(2) }
        if args == ["--trusted"] { return }
        guard let first = args.first, let own = pid_t(first), own > 0 else { exit(1) }
        do {
            try prepareAX()
            #if AX_TRACE
            let environment = ProcessInfo.processInfo.environment
            guard environment["RUNNER_ENVIRONMENT"] == "github-hosted",
                  environment["GITHUB_ACTIONS"] == "true",
                  let fixture = pid_t(environment["SIGNFLOW_FIXTURE_PID"] ?? ""), fixture > 0 else { exit(1) }
            try runTarget(own, required: fixture, quick: args.last == "--paste")
            #else
            if args.count == 1 || (args.count == 2 && ["--context", "--paste"].contains(args[1])) {
                try runTarget(own, quick: args.last == "--paste")
            } else if args.count == 3 && args[1] == "--bounds" {
                let info = try masks(Window(excluding: own), own: own, previous: args[2])
                FileHandle.standardOutput.write(try JSONEncoder().encode(info))
            } else if args.count == 3 && args[1] == "--display" {
                FileHandle.standardOutput.write(try JSONEncoder().encode(display(own, rect: args[2])))
            } else if args.count == 6 {
                FileHandle.standardOutput.write(try source(own, args))
            } else { exit(1) }
            #endif
        } catch { exit(1) }
    }
}
#endif

// Observe only changes in the Caps Lock latch. This requires no keyboard
// event tap, Accessibility grant, or interception of another app's keys.
struct CapsGesture {
    var enabled: Bool
    private var previous: Double?
    private var cooldown = 0.0

    init(_ enabled: Bool) { self.enabled = enabled }

    mutating func sample(_ state: Bool, now: Double) -> Bool {
        guard state != enabled else { return false }
        enabled = state
        guard now >= cooldown else { return false }
        if let first = previous, (0.025...0.50).contains(now - first) {
            previous = nil
            cooldown = now + 0.45
            return true
        }
        previous = now
        return false
    }
}

private func caps() {
    func state() -> Bool { CGEventSource.flagsState(.combinedSessionState).contains(.maskAlphaShift) }
    let parent = getppid()
    var gesture = CapsGesture(state())
    FileHandle.standardOutput.write(Data("ready\n".utf8))
    while parent > 1 && parent == getppid() {
        Thread.sleep(forTimeInterval: 0.025)
        if gesture.sample(state(), now: ProcessInfo.processInfo.systemUptime) {
            FileHandle.standardOutput.write(Data("tap\n".utf8))
        }
    }
}

private func route(_ web: AXUIElement) throws -> Data {
    guard let value = try attribute(web, "AXURL") else { throw refuse() }
    let url = (value as? URL)?.absoluteString ?? (value as? String)
    guard let url = url, !url.isEmpty, url.utf8.count <= 8192 else { throw refuse() }
    return Data(url.utf8)
}

private let containers = ["AXGroup", "AXScrollArea", "AXSplitGroup", "AXLayoutArea", "AXTabGroup",
                          "AXSection", "AXLandmark", "AXForm", "AXGenericElement"]

private func children(_ parent: AXUIElement, budget: inout Int) throws -> [AXUIElement] {
    guard let raw = try attribute(parent, "AXChildren") else { return [] }
    guard let list = raw as? [AnyObject], list.count <= budget else { throw refuse() }
    budget -= list.count
    return try list.map { item in
        guard CFGetTypeID(item) == AXUIElementGetTypeID() else { throw refuse() }
        return item as! AXUIElement
    }
}

private func documentRoot(_ window: Window, matching: AXUIElement? = nil) throws -> AXUIElement? {
    var remaining = 500, document: AXUIElement?
    func find(_ parent: AXUIElement, depth: Int) throws {
        guard depth <= 30 else { throw refuse() }
        for e in try children(parent, budget: &remaining) {
            guard try pid(e) == window.owner, let role = try string(e, "AXRole") else { continue }
            if role == "AXWebArea" {
                if let matching = matching, !CFEqual(matching, e) { continue }
                guard try window.frame.intersects(bounds(e)), try flag(e, "AXHidden") != true else { continue }
                guard document == nil else { throw refuse() }
                document = e
            } else if containers.contains(role) {
                try find(e, depth: depth + 1)
            }
        }
    }
    try find(window.window, depth: 0)
    guard !window.browser || document != nil else { throw refuse() }
    return document
}

private func documentRoute(_ window: Window) throws -> Data? {
    guard let root = try documentRoot(window) else { return nil }
    return try route(root)
}

private struct MaskBox: Codable, Equatable {
    let x, y, width, height: CGFloat
    init(_ r: CGRect) {
        let box = r.insetBy(dx: -3, dy: -3).integral
        x = box.minX
        y = box.minY
        width = box.width
        height = box.height
    }
}

private struct WindowMasks: Encodable {
    let identity, app, rect: String
    let windowID: Int
    let blocked: [MaskBox]
}

// Guard OCR before and after capture. Any unclassified subtree is excluded
// in full, even if that leaves no useful pixels. Never traverse an edit.
private func masks(_ window: Window, own: pid_t, previous: String, screen: CGRect? = nil) throws -> WindowMasks {
    let area = try VisibleArea(window, crop: "0,0,1,1")
    guard previous == "-" || previous == area.identity else { throw refuse() }
    var blocked = area.covered.map(MaskBox.init), remaining = 700
    let title = try string(window.window, "AXTitle")
    if title?.isEmpty == false {
        blocked.append(MaskBox(CGRect(x: window.frame.minX, y: window.frame.minY,
                                      width: window.frame.width, height: 32)))
    }
    func visit(_ parent: AXUIElement, web: Bool, depth: Int) throws {
        guard depth < 32 else { throw refuse() }
        let list = try children(parent, budget: &remaining)
        guard !list.isEmpty else { throw refuse() }
        for e in list {
            let box = try bounds(e)
            guard box.intersects(window.frame) else { continue }
            guard try pid(e) == window.owner, let role = try string(e, "AXRole") else {
                blocked.append(MaskBox(box))
                continue
            }
            if try flag(e, "AXProtectedContent") == true || flag(e, "AXEditable") == true ||
                string(e, "AXSubrole") == "AXSecureTextField" || flag(e, "AXHidden") == true {
                blocked.append(MaskBox(box))
            } else if (role == "AXWebArea" && !web) || containers.contains(role) {
                try visit(e, web: web || role == "AXWebArea", depth: depth + 1)
            } else if (window.browser && !web) || !["AXStaticText", "AXImage"].contains(role) {
                blocked.append(MaskBox(box))
            } else if try !children(e, budget: &remaining).isEmpty {
                blocked.append(MaskBox(box))
            } else if role == "AXStaticText" {
                guard let value = try string(e, "AXValue"), value != title, FieldPolicy.source(value) else {
                    blocked.append(MaskBox(box))
                    continue
                }
            }
        }
    }
    try visit(window.window, web: false, depth: 0)
    let final = try Window(excluding: own, required: window.owner,
                           displayApp: screen == nil ? nil : window.app,
                           displayWindow: screen == nil ? nil : window.window)
    let after = try VisibleArea(final, crop: "0,0,1,1")
    guard CFEqual(final.window, window.window), after.identity == area.identity, final.frame == window.frame,
          area.covered == after.covered, blocked.count <= 256 else { throw refuse() }
    let f = window.frame.integral.intersection(screen ?? window.frame.integral)
    let rect = "\(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))"
    return WindowMasks(identity: area.identity, app: window.name, rect: rect, windowID: area.windowID, blocked: blocked)
}

private func display(_ own: pid_t, rect: String) throws -> [WindowMasks] {
    let parts = rect.components(separatedBy: ",")
    let v = parts.compactMap { Double($0) }
    guard parts.count == 4, v.count == 4, v.allSatisfy({ abs($0) < 1000000 }),
          v[2] > 0, v[3] > 0 else { throw refuse() }
    let screen = CGRect(x: v[0], y: v[1], width: v[2], height: v[3])
    var ids = [CGDirectDisplayID](repeating: 0, count: 32)
    var n: UInt32 = 0
    guard CGGetActiveDisplayList(32, &ids, &n) == .success,
          ids.prefix(Int(n)).contains(where: { CGDisplayBounds($0) == screen }),
          let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                 kCGNullWindowID) as? [[String: Any]] else { throw refuse() }
    var result = [WindowMasks]()
    for row in rows {
        guard let id = row[kCGWindowOwnerPID as String] as? pid_t, id > 0, id != own,
              row[kCGWindowLayer as String] as? Int == 0,
              let values = row[kCGWindowBounds as String] as? [String: CGFloat],
              let x = values["X"], let y = values["Y"], let w = values["Width"], let h = values["Height"],
              let number = row[kCGWindowNumber as String] as? Int else { continue }
        let frame = CGRect(x: x, y: y, width: w, height: h)
        guard screen.intersects(frame) else { continue }
        let app = AXUIElementCreateApplication(id)
        guard let list = try? attribute(app, "AXWindows") as? [AnyObject], list.count <= 128 else { continue }
        for item in list where CFGetTypeID(item) == AXUIElementGetTypeID() {
            let target = item as! AXUIElement
            guard let box = try? bounds(target), box.integral == frame.integral,
                  let window = try? Window(excluding: own, displayApp: app, displayWindow: target),
                  let info = try? masks(window, own: own, previous: "-", screen: screen),
                  info.windowID == number else { continue }
            result.append(info)
            break
        }
        if result.count == 12 { break }
    }
    return result
}
