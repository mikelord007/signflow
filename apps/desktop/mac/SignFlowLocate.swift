// Bind a named control in the foreground app to the exact review. Never
// synthesize a click, send keys or accept model-supplied coordinates.
import AppKit
import ApplicationServices
import CryptoKit

private func refused(_ line: UInt = #line) -> Refusal {
    #if AX_TRACE
    FileHandle.standardError.write(Data("Locator guard at line \(line)\n".utf8))
    #endif
    return .unsafe
}

private let allowed = ["help","settings","preferences","back","forward","next page",
                       "previous page","zoom in","zoom out","view","menu","more options"]

private func restoreFocus(_ args: [String]) throws {
    let front = NSWorkspace.shared.frontmostApplication
    if args[0] == "--foreground" {
        guard let app = front, app.processIdentifier != pid_t(args[1]),
              let date = app.launchDate else { throw refused() }
        print("\(app.processIdentifier),\(Int64(date.timeIntervalSince1970 * 1000000))")
    } else {
        let pair = args[1].components(separatedBy: ",")
        guard pair.count == 2, let id = pid_t(pair[0]), id > 0,
              let app = NSRunningApplication(processIdentifier: id),
              let date = app.launchDate, !app.isHidden,
              Int64(date.timeIntervalSince1970 * 1000000) == Int64(pair[1]),
              front?.processIdentifier == getppid() else { throw refused() }
        _ = app.activate(options: [])
    }
}

private func locate(_ own: pid_t, _ name: String, _ invoke: String?) throws -> String {
    #if AX_TRACE
    let w = try Window(excluding: own, required: getppid())
    #else
    let w = try Window(excluding: own)
    #endif
    let area = try VisibleArea(w, crop: "0,0,1,1")
    var match: (AXUIElement, [Int])?
    var remaining = 1200
    func visit(_ parent: AXUIElement, _ path: [Int]) throws {
        guard path.count < 35 else { throw refused() }
        guard let raw = try attribute(parent,"AXChildren") else { return }
        guard let children = raw as? [AnyObject], children.count <= remaining else { throw refused() }
        remaining -= children.count
        for (i,child) in children.enumerated() {
            guard CFGetTypeID(child) == AXUIElementGetTypeID() else { throw refused() }
            let e = child as! AXUIElement
            guard try pid(e) == w.owner, let role = try string(e,"AXRole"),
                  try flag(e,"AXHidden") != true, try flag(e,"AXProtectedContent") != true else { continue }
            if ["AXButton","AXLink","AXMenuButton","AXCheckBox","AXRadioButton","AXPopUpButton"].contains(role) {
                let title = try string(e,"AXTitle") ?? ""
                let description = try string(e,"AXDescription") ?? ""
                let label = title.isEmpty ? description : title
                #if AX_TRACE
                let enabled = (try? flag(e,"AXEnabled")) == true
                let visible = try area.contains(bounds(e))
                FileHandle.standardError.write(Data("Button match=\(label.lowercased() == name) enabled=\(enabled) visible=\(visible)\n".utf8))
                #endif
                guard label.lowercased() == name, try flag(e,"AXEnabled") == true,
                      area.contains(try bounds(e)) else { continue }
                guard match == nil else { throw refused() }
                match = (e,path + [i])
            } else if !["AXTextField","AXTextArea","AXStaticText","AXImage"].contains(role) {
                try visit(e,path + [i])
            }
        }
    }
    if ["exit","close"].contains(name) {
        match = (try element(w.window,"AXCloseButton"),[-1])
    } else {
        try visit(w.window,[])
    }
    guard let (e, path) = match, try CFEqual(element(e,"AXWindow"),w.window),
          try flag(e,"AXEnabled") == true else { throw refused() }
    let r = try bounds(e)
    var hit: AXUIElement?
    guard area.contains(r),
          AXUIElementCopyElementAtPosition(w.app,Float(r.midX),Float(r.midY),&hit) == .success,
          let h = hit, CFEqual(h,e) else { throw refused() }
    let info = try metadata(e,field:false)
    let fingerprint = try JSONEncoder().encode(info + [Data(area.identity.utf8),Data(name.utf8),Data(String(describing:path).utf8)])
    let hash = SHA256.hash(data:fingerprint).map { String($0) }.joined(separator:".")
    let box = r.integral
    let id = "\(Int(box.minX)),\(Int(box.minY)),\(Int(box.width)),\(Int(box.height)),\(area.windowID),\(w.owner),\(hash)"
    let current = try Window(excluding: own,required:w.owner)
    let latest = try VisibleArea(current,crop:"0,0,1,1")
    guard CFEqual(current.window,w.window), latest.identity == area.identity,
          latest.contains(r), try bounds(e) == r, try metadata(e,field:false) == info else { throw refused() }
    if let verified = invoke {
        guard verified == id, allowed.contains(name), try string(e,"AXRole") == "AXButton",
              try flag(e,"AXEnabled") == true, NSWorkspace.shared.frontmostApplication?.processIdentifier == w.owner,
              AXUIElementPerformAction(e,kAXPressAction as CFString) == .success else { throw refused() }
    }
    return id
}

@main struct SignFlowLocate {
    static func main() {
        let a = Array(CommandLine.arguments.dropFirst())
        do {
            if a.count == 2 && ["--return","--foreground"].contains(a[0]) {
                try restoreFocus(a)
                return
            }
            guard a.count == 3 || a.count == 5, a[1] == "--exclude-pid",
                  let own = pid_t(a[2]), own > 0, !a[0].isEmpty, a[0].utf16.count <= 64,
                  FieldPolicy.source(a[0]), AXIsProcessTrusted() else { throw refused() }
            let label = a[0].lowercased()
            if a.count == 5 && (a[3] != "--invoke" || !allowed.contains(label)) { throw refused() }
            try prepareAX()
            print(try locate(own,label,a.count == 5 ? a[4] : nil))
        } catch { exit(1) }
    }
}
