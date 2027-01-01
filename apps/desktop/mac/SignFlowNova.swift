// One foreground observation or one locally revalidated input per child.
// No arbitrary key codes, app launches, files, or model-selected display.
import AppKit
import ApplicationServices
import CryptoKit
import ScreenCaptureKit
import CoreImage

private struct Request: Decodable {
    let op: String
    let kind, value, stamp, window: String?
    let x, y, toX, toY: Int?
}

private typealias Reply = [String:Any]
private func digest(_ fields: [String]) throws -> String {
    Data(SHA256.hash(data:try JSONEncoder().encode(fields))).base64EncodedString()
}
private func output(_ reply: Reply) throws {
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:reply))
}
private enum Stop: String, Error {
    case target = "target changed"
    case moved = "the mouse was moved"
    case occupied = "a key or mouse button is held"
    case unavailable = "screen capture unavailable"
    case input = "unsupported input"
}

// ScreenCaptureKit uses display points for selection, pixels for stream output.
// Exclude the owner and pointer panels even on systems where sharingType alone
// no longer suppresses them. Take only one complete frame. Never write it to disk.
private final class Snapshot: NSObject, SCStreamOutput {
    private let ready = DispatchSemaphore(value:0)
    private var image: Data?
    private let queue = DispatchQueue(label:"SignFlow.Snapshot")
    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer,
                of type: SCStreamOutputType) {
        guard image == nil, type == .screen, sampleBuffer.isValid,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer,createIfNecessary:false)
                  as? [[SCStreamFrameInfo:Any]],
              let status = attachments.first?[.status] as? Int,
              status == SCFrameStatus.complete.rawValue,
              let buffer = sampleBuffer.imageBuffer else { return }
        let context = CIContext(options:[.useSoftwareRenderer:true])
        let picture = CIImage(cvPixelBuffer:buffer)
        let quality = CIImageRepresentationOption(rawValue:kCGImageDestinationLossyCompressionQuality as String)
        guard let space = CGColorSpace(name:CGColorSpace.sRGB) else { return }
        for fraction in [0.82,0.60,0.40] {
            if let bytes = context.jpegRepresentation(of:picture,colorSpace:space,options:[quality:fraction]),
               bytes.count <= 900000 {
                image = bytes
                break
            }
        }
        ready.signal()
    }
    func take(_ display: CGDirectDisplayID, owner: pid_t, width: Int, height: Int) throws -> Data {
        guard CGPreflightScreenCaptureAccess() else { throw Stop.unavailable }
        let available = DispatchSemaphore(value:0)
        var shared: SCShareableContent?
        SCShareableContent.getExcludingDesktopWindows(false,onScreenWindowsOnly:true) { result,_ in
            shared = result
            available.signal()
        }
        guard available.wait(timeout:.now()+2) == .success, let contents = shared,
              let source = contents.displays.first(where:{$0.displayID == display}) else { throw Stop.unavailable }
        let omitted = contents.windows.filter { window in
            guard let app = window.owningApplication else { return false }
            return app.processID == owner || app.bundleIdentifier == "org.signflow.desktop" ||
                app.applicationName == "SignFlowNova" || window.title == "SignFlow Nova Pointer"
        }
        let filter = SCContentFilter(display:source,excludingWindows:omitted)
        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.showsCursor = false
        config.pixelFormat = kCVPixelFormatType_32BGRA
        let stream = SCStream(filter:filter,configuration:config,delegate:nil)
        try stream.addStreamOutput(self,type:.screen,sampleHandlerQueue:queue)
        stream.startCapture { [weak self] error in
            if error != nil { self?.ready.signal() }
        }
        defer { stream.stopCapture(completionHandler:nil) }
        guard ready.wait(timeout:.now()+2) == .success, let data = image else { throw Stop.unavailable }
        return data
    }
}

private func shellName(_ id: pid_t) throws -> String {
    guard let app = NSRunningApplication(processIdentifier:id), id > 0,
          id != getpid(), app.bundleIdentifier != "org.signflow.desktop" else { throw Stop.target }
    switch app.bundleIdentifier {
    case "com.apple.Spotlight","com.apple.SpotlightUIService": return "Spotlight"
    case "com.apple.dock": return "Dock"
    case "com.apple.systempreferences": return "System Settings"
    case "com.apple.Terminal","com.googlecode.iterm2","com.apple.ScriptEditor2",
         "com.apple.Automator","dev.warp.Warp-Stable","com.mitchellh.ghostty": throw Stop.target
    default: return String((app.localizedName ?? "Application").prefix(64))
    }
}

// Spotlight is a nonactivating panel on some macOS releases. Do not send
// text to the underlying app just because NSWorkspace still reports it.
private func foregroundID() throws -> pid_t {
    CFRunLoopRunInMode(.defaultMode,0.001,false)
    guard let app = NSWorkspace.shared.frontmostApplication else { throw Stop.target }
    let panels = ["com.apple.Spotlight","com.apple.SpotlightUIService"]
    if let focus = try? element(axSystem,"AXFocusedUIElement"), let id = try? pid(focus) {
        if id == app.processIdentifier { return id }
        guard let bundle = NSRunningApplication(processIdentifier:id)?.bundleIdentifier,
              panels.contains(bundle), try flag(focus,"AXFocused") == true else { throw Stop.target }
        return id
    }
    // AXSystemWide can return AXCannotComplete even with Accessibility
    // granted. An on-screen Spotlight panel takes precedence only if its
    // own AX application also reports a genuinely focused control.
    for panel in panels {
        for candidate in NSRunningApplication.runningApplications(withBundleIdentifier:panel) {
            let id = candidate.processIdentifier
            guard id != app.processIdentifier, !candidate.isHidden, (try? visibleID(id,box:nil)) != nil,
                  let focus = try? element(AXUIElementCreateApplication(id),"AXFocusedUIElement"),
                  (try? pid(focus)) == id, (try? flag(focus,"AXFocused")) == true else { continue }
            return id
        }
    }
    return app.processIdentifier
}

private func visibleID(_ id: pid_t, box: CGRect?) throws -> String {
    guard let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly],kCGNullWindowID) as? [Reply],
          let current = rows.first(where:{ row in
              guard row[kCGWindowOwnerPID as String] as? pid_t == id,
                    let v = row[kCGWindowBounds as String] as? [String:CGFloat],
                    let x = v["X"], let y = v["Y"], let width = v["Width"], let height = v["Height"],
                    width > 0, height > 0 else { return false }
              return box == nil || CGRect(x:x,y:y,width:width,height:height).integral == box!.integral
          }), let number = current[kCGWindowNumber as String] as? Int else { throw Stop.target }
    return String(number)
}

private struct Scene {
    let display: CGDirectDisplayID
    let rect: CGRect
    let owner: pid_t
    let key: String
    let front: String
    let focus: AXUIElement?

    init(_ own: pid_t) throws {
        let id = try foregroundID()
        guard id != own else { throw Stop.target }
        #if AX_TRACE
        guard id == getppid() else { throw Stop.target }
        #endif
        let active = AXUIElementCreateApplication(id)
        let name = try shellName(id)
        let spotlight = name == "Spotlight"
        guard spotlight || (try? flag(active,"AXFrontmost")) == true else { throw Stop.target }
        owner = id
        if let raw = try attribute(active,"AXFocusedUIElement") {
            guard CFGetTypeID(raw) == AXUIElementGetTypeID() else { throw Stop.target }
            let e = raw as! AXUIElement
            guard try pid(e) == id else { throw Stop.target }
            _ = try metadata(e,field:false,appKit:true)
            focus = e
        } else { focus = nil }
        var position = CGEvent(source:nil)?.location ?? .zero
        var token = "desktop", title = ""
        if spotlight {
            guard let focused = focus, try flag(focused,"AXFocused") == true else { throw Stop.target }
            if let box = try? bounds(focused) { position = CGPoint(x:box.midX,y:box.midY) }
            token = try visibleID(id,box:nil)
        } else if let raw = try attribute(active,"AXFocusedWindow") {
            guard CFGetTypeID(raw) == AXUIElementGetTypeID() else { throw Stop.target }
            let w = raw as! AXUIElement
            guard try pid(w) == id else { throw Stop.target }
            let box = try bounds(w)
            position = CGPoint(x:box.midX,y:box.midY)
            title = try string(w,"AXTitle",appKitHint:true) ?? ""
            token = try visibleID(id,box:box)
        } else if NSRunningApplication(processIdentifier:id)?.bundleIdentifier != "com.apple.finder" {
            throw Stop.target
        }
        var screen: CGDirectDisplayID = 0, count: UInt32 = 0
        guard CGGetDisplaysWithPoint(position,1,&screen,&count) == .success, count == 1 else { throw Stop.target }
        display = screen
        rect = CGDisplayBounds(screen)
        key = try digest([String(id),String(processStart(id)),token,String(screen),String(describing:rect)])
        front = try digest([key,title])
    }
}

private func at(_ point: CGPoint, scene: Scene, own: pid_t) throws -> AXUIElement {
    var hit: AXUIElement?
    guard scene.rect.contains(point),
          AXUIElementCopyElementAtPosition(axSystem,Float(point.x),Float(point.y),&hit) == .success,
          let node = hit, try pid(node) != own else { throw Stop.target }
    #if AX_TRACE
    guard try pid(node) == getppid() else { throw Stop.target }
    #endif
    return node
}
// A Dock relayout can animate the same tile by a few pixels during review.
// Only an AXPress bound to a verified application URL may use containment.
// Both passes must still hit that application at the exact requested point.
private func frameBinding(_ box: CGRect, dockPoint: CGPoint?) throws -> String {
    guard let point = dockPoint else { return String(describing:box) }
    guard box.contains(point) else { throw Stop.target }
    return "dock-contains-point"
}

private func inspect(_ node: AXUIElement, typing: Bool = false, dockPoint: CGPoint? = nil) throws -> String {
    guard try flag(node,"AXEnabled") != false else { throw Stop.target }
    let id = try pid(node)
    _ = try shellName(id)
    let hints = try metadata(node,field:typing,appKit:true)
    var state = [String(id),String(try processStart(id)),try JSONEncoder().encode(hints).base64EncodedString()]
    if let box = try? bounds(node) {
        state.append(try frameBinding(box,dockPoint:dockPoint))
    } else if dockPoint != nil { throw Stop.target }
    // Bind associated labels and the document route locally. A different
    // page can reuse the same title, window, AX role and control geometry.
    if let label = try? element(node,"AXTitleUIElement") {
        guard try pid(label) == id else { throw Stop.target }
        let descriptor = try metadata(label,field:typing,appKit:true)
        state.append(try JSONEncoder().encode(descriptor).base64EncodedString())
        if let title = try attribute(label,"AXValue") as? String {
            guard !FieldPolicy.sensitive(title,field:typing) else { throw Stop.target }
            state.append(title)
        }
    }
    var current = node
    for _ in 0..<32 {
        guard let raw = try? string(current,"AXRole"), raw != "AXWindow" else { break }
        if raw == "AXWebArea", let url = (try? attribute(current,"AXURL")) as? URL {
            state.append(url.absoluteString)
        }
        guard let parent = try? element(current,"AXParent"), (try? pid(parent)) == id else { break }
        current = parent
    }
    if let win = try? element(node,"AXWindow") {
        state.append(try string(win,"AXTitle",appKitHint:true) ?? "")
        if let frame = try? bounds(win) {
            state.append(String(describing:frame))
            if let number = try? visibleID(id,box:frame) { state.append(number) }
        }
    }
    if let value = try attribute(node,"AXValue") {
        if let text = value as? String { state.append(text) }
        if let number = value as? NSNumber { state.append(number.stringValue) }
    }
    if let raw = try attribute(node,"AXSelectedTextRange"), CFGetTypeID(raw) == AXValueGetTypeID() {
        var selection = CFRange()
        guard AXValueGetValue(raw as! AXValue,.cfRange,&selection) else { throw Stop.target }
        state += [String(selection.location),String(selection.length)]
    }
    return try digest(state)
}
private func control(_ hit: AXUIElement) throws -> AXUIElement {
    var current = hit
    for _ in 0..<5 {
        let role = try string(current,"AXRole")
        if ["AXButton","AXLink","AXCheckBox","AXMenuButton","AXMenuItem","AXRadioButton","AXPopUpButton"].contains(role) {
            return current
        }
        guard ["AXStaticText","AXImage","AXGroup"].contains(role),
              let parent = try? element(current,"AXParent"), try pid(parent) == pid(hit) else { break }
        current = parent
    }
    return hit
}

private let keys: [String:CGKeyCode] = [
    "a":0,"s":1,"z":6,"x":7,"c":8,"v":9,"t":17,"w":13,"r":15,"f":3,"l":37,"n":45,
    "enter":36,"tab":48,"space":49,"escape":53,"backspace":51,"delete":117,"f5":96,
    "up":126,"down":125,"left":123,"right":124,"home":115,"end":119,"page up":116,"page down":121
]
private let chords: Set<String> = [
    "enter","tab","space","escape","up","down","left","right","home","end","page up","page down",
    "backspace","delete","shift+tab","cmd+space","cmd+tab","cmd+left","cmd+right","cmd+up","cmd+down",
    "alt+left","alt+right","ctrl+tab","ctrl+shift+tab","cmd+a","cmd+c","cmd+f","cmd+l","cmd+n",
    "cmd+r","cmd+s","cmd+t","cmd+v","cmd+w","cmd+x","cmd+z"
]
private func keyEvents(_ value: String, text: Bool) throws -> [CGEvent] {
    func pair(_ code: CGKeyCode, _ flags: CGEventFlags) throws -> [CGEvent] {
        guard let down = CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),
              let up = CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else { throw Stop.input }
        down.flags = flags
        up.flags = flags
        return [down,up]
    }
    if text {
        guard value.utf16.count <= 1500, !value.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
              value.range(of:#"[\p{Cc}\p{Cf}]"#,options:.regularExpression) == nil else { throw Stop.input }
        return []
    }
    let components = value.components(separatedBy:"+")
    guard chords.contains(value), let name = components.last, let code = keys[name] else { throw Stop.input }
    var flags: CGEventFlags = []
    if components.contains("cmd") { flags.insert(.maskCommand) }
    if components.contains("ctrl") { flags.insert(.maskControl) }
    if components.contains("alt") { flags.insert(.maskAlternate) }
    if components.contains("shift") { flags.insert(.maskShift) }
    return try pair(code,flags)
}

private func idle() throws {
    guard CGEventSource.flagsState(.combinedSessionState).intersection([.maskShift,.maskCommand,.maskControl,.maskAlternate]).isEmpty,
          !CGEventSource.buttonState(.combinedSessionState,button:.left),
          !CGEventSource.buttonState(.combinedSessionState,button:.right) else { throw Stop.occupied }
}
private func cursor() throws -> CGPoint {
    guard let p = CGEvent(source:nil)?.location else { throw Stop.moved }
    return p
}
private func checkCursor(_ last: CGPoint) throws {
    let here = try cursor()
    guard hypot(here.x-last.x,here.y-last.y) <= 8 else { throw Stop.moved }
}
private func glide(_ destination: CGPoint) throws {
    let start = try cursor()
    var last = start
    let steps = min(22,max(8,Int(hypot(destination.x-start.x,destination.y-start.y)/70)))
    for index in 1...steps {
        try idle()
        try checkCursor(last)
        let t = 1-pow(1-Double(index)/Double(steps),3)
        last = CGPoint(x:start.x+(destination.x-start.x)*t,y:start.y+(destination.y-start.y)*t)
        guard CGWarpMouseCursorPosition(last) == .success else { throw Stop.moved }
        usleep(13000)
    }
    usleep(90000)
    try checkCursor(last)
}
private func pointerEvents(_ kind: String, _ point: CGPoint, _ to: CGPoint?, _ value: String) throws -> [CGEvent] {
    let right = kind == "right_click"
    func event(_ type: CGEventType, _ at: CGPoint, _ count: Int64 = 1) throws -> CGEvent {
        guard let item = CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:at,
                                 mouseButton:right ? .right : .left) else { throw Stop.input }
        item.setIntegerValueField(.mouseEventClickState,value:count)
        return item
    }
    switch kind {
    case "move": return try [event(.mouseMoved,point)]
    case "scroll":
        guard ["up","down"].contains(value),
              let wheel = CGEvent(scrollWheelEvent2Source:nil,units:.line,wheelCount:1,
                                  wheel1:value == "up" ? 4 : -4,wheel2:0,wheel3:0) else { throw Stop.input }
        wheel.location = point
        return [wheel]
    case "drag":
        guard let destination = to else { throw Stop.target }
        var events = try [event(.leftMouseDown,point)]
        for n in 1...12 {
            let t = CGFloat(n)/12
            let p = CGPoint(x:point.x+(destination.x-point.x)*t,y:point.y+(destination.y-point.y)*t)
            events.append(try event(.leftMouseDragged,p))
        }
        events.append(try event(.leftMouseUp,destination))
        return events
    case "click","double_click","right_click":
        var clicks = try [event(right ? .rightMouseDown : .leftMouseDown,point),
                          event(right ? .rightMouseUp : .leftMouseUp,point)]
        if kind == "double_click" { clicks += try [event(.leftMouseDown,point,2),event(.leftMouseUp,point,2)] }
        return clicks
    default: throw Stop.input
    }
}

// Only the system Dock's application tiles support this no-hover path.
// Bind the URL along with the AX metadata, hit point and owner. Do not
// launch a URL or resolve an application by its display name.
private func dockBinding(_ kind: String, bundle: String?, role: String, subrole: String?,
                         title: String?, url: URL?, actions: [String]) throws -> [String]? {
    guard kind == "click", bundle == "com.apple.dock", role == "AXDockItem",
          subrole == "AXApplicationDockItem" else { return nil }
    guard let title = title, !title.isEmpty, actions.contains(kAXPressAction as String),
          let url = url, url.isFileURL, url.pathExtension.lowercased() == "app" else { throw Stop.target }
    return ["dock-press",title,url.absoluteString]
}

private struct Plan {
    let events: [CGEvent]
    let stamp: String
    let reply: Reply
    let pointer: CGPoint?
    private(set) var splice: AXUIElement?
    private(set) var press: AXUIElement?
    private(set) var dockPress = false

    init(_ r: Request, _ scene: Scene, _ own: pid_t) throws {
        let value = r.value ?? ""
        guard let kind = r.kind else { throw Stop.input }
        var identity = [scene.front,kind,value]
        var point = CGPoint(x:scene.rect.midX,y:scene.rect.midY)
        var chosen: AXUIElement?
        var app = try shellName(scene.owner)
        if ["key","type"].contains(kind) {
            pointer = nil
            events = try keyEvents(value,text:kind == "type")
            if kind != "key" || !["cmd+tab","cmd+space"].contains(value) {
                guard let node = scene.focus, try flag(node,"AXFocused") == true else { throw Stop.target }
                let role = try string(node,"AXRole")
                if kind == "type" || value == "cmd+v" {
                    guard ["AXTextField","AXTextArea","AXComboBox"].contains(role),
                          try flag(node,"AXReadOnly") != true else { throw Stop.target }
                    var writable = DarwinBoolean(false)
                    func settable(_ attribute: String) -> Bool {
                        AXUIElementIsAttributeSettable(node,attribute as CFString,&writable) == .success && writable.boolValue
                    }
                    let bundle = NSRunningApplication(processIdentifier:scene.owner)?.bundleIdentifier ?? ""
                    // Chromium reports a writable AXSelectedText but ignores
                    // writes. Select one delivery method before any input.
                    let chromium = ["com.google.Chrome","com.microsoft.edgemac","ai.perplexity.comet",
                                    "com.brave.Browser","org.chromium.Chromium"].contains(bundle)
                    if settable("AXSelectedText") {
                        if chromium && !settable("AXValue") { throw Stop.target }
                        if kind == "type" && !chromium { splice = node }
                    } else {
                        guard settable("AXValue") || app == "Spotlight" else { throw Stop.target }
                    }
                    identity.append(splice == nil ? "key" : "splice")
                }
                if let box = try? bounds(node) { point = CGPoint(x:box.midX,y:box.midY) }
                chosen = node
            }
        } else {
            guard let x = r.x, let y = r.y else { throw Stop.target }
            point = CGPoint(x:x,y:y)
            pointer = point
            let hit = try at(point,scene:scene,own:own)
            chosen = try control(hit)
            app = try shellName(pid(hit))
            if kind == "click", app == "Dock", try string(hit,"AXRole") == "AXDockItem" {
                let e = hit
                let raw = "AXDockItem"
                let owner = try pid(e)
                let bundle = NSRunningApplication(processIdentifier:owner)?.bundleIdentifier
                let subrole = try string(e,"AXSubrole")
                if subrole == "AXApplicationDockItem" {
                    var names: CFArray?
                    guard AXUIElementCopyActionNames(e,&names) == .success,
                          let binding = try dockBinding(kind,bundle:bundle,role:raw,subrole:subrole,
                              title:try string(e,"AXTitle"),url:try attribute(e,"AXURL") as? URL,
                              actions:names as? [String] ?? []) else { throw Stop.target }
                    identity += binding
                    press = e
                    dockPress = true
                }
            }
            identity += [String(x),String(y),try inspect(hit,dockPoint:dockPress ? point : nil)]
            var to: CGPoint?
            if kind == "drag" {
                guard let x2 = r.toX, let y2 = r.toY else { throw Stop.target }
                let drop = CGPoint(x:x2,y:y2)
                let dest = try at(drop,scene:scene,own:own)
                identity += [String(x2),String(y2),try inspect(dest),try inspect(control(dest))]
                to = drop
            }
            events = try pointerEvents(kind,point,to,value)
        }
        var role = "", name = ""
        if let e = chosen {
            identity.append(try inspect(e,typing:pointer == nil,dockPoint:dockPress ? point : nil))
            let raw = try string(e,"AXRole") ?? ""
            // For a native button, invoke the very control that was bound
            // to the stamp. A successful event post alone cannot establish
            // that AppKit received the click.
            if kind == "click" && raw == "AXButton" {
                var actions: CFArray?
                if AXUIElementCopyActionNames(e,&actions) == .success,
                   let names = actions as? [String], names.contains("AXPress") {
                    press = e
                    identity.append("AXPress")
                }
            }
            let roles = ["AXButton":"Button","AXLink":"Hyperlink","AXTextField":"Edit","AXTextArea":"Document",
                         "AXComboBox":"ComboBox","AXCheckBox":"CheckBox","AXMenuItem":"MenuItem"]
            role = "ControlType." + (roles[raw] ?? String(raw.dropFirst(2)))
            name = try string(e,"AXTitle",appKitHint:true) ?? ""
            if name.isEmpty { name = try string(e,"AXDescription",appKitHint:true) ?? "" }
        }
        stamp = try digest(identity)
        reply = ["stamp":stamp,"window":scene.key,"x":Int(point.x),"y":Int(point.y),"app":app,
                 "roleName":role,"control":name.utf16.count <= 100 ? name : "","navigation":false]
    }
}

private func perform(_ request: Request, _ own: pid_t) throws -> Reply {
    guard AXIsProcessTrusted() else { throw Stop.target }
    try prepareAX()
    let scene = try Scene(own)
    if let key = request.window, key != scene.key {
        if request.op == "prepare" { return ["windowChanged":true] }
        throw Stop.target
    }
    if request.op == "look" {
        let rect = scene.rect
        let factor = min(1,1440/max(rect.width,rect.height))
        let w = Int(rect.width*factor), h = Int(rect.height*factor)
        let bytes = try Snapshot().take(scene.display,owner:own,width:w,height:h)
        guard try Scene(own).front == scene.front else { throw Stop.target }
        return ["window":scene.key,"left":Int(rect.minX),"top":Int(rect.minY),"width":Int(rect.width),
                "height":Int(rect.height),"w":w,"h":h,"image":bytes.base64EncodedString()]
    }
    let plan = try Plan(request,scene,own)
    if request.op == "prepare" { return plan.reply }
    guard request.op == "apply", plan.stamp == request.stamp else { throw Stop.target }
    try idle()
    var press = plan.press
    if let point = plan.pointer {
        // Hover can change the AX hit before dispatch. For an application
        // tile re-hit the original point without warping the cursor, then
        // press only the freshly validated element. Never retry with events.
        let stationary = plan.dockPress ? try cursor() : nil
        if !plan.dockPress { try glide(point) }
        let after = try Scene(own)
        let fresh = try Plan(request,after,own)
        guard fresh.stamp == plan.stamp else { throw Stop.target }
        if let origin = stationary {
            guard fresh.dockPress, let tile = fresh.press else { throw Stop.target }
            press = tile
            try checkCursor(origin)
        } else {
            try checkCursor(point)
        }
    }
    try idle()
    guard try foregroundID() == scene.owner else { throw Stop.target }
    #if !AX_TRACE
    guard getppid() == own else { throw Stop.target }
    #endif
    if let button = press {
        guard AXUIElementPerformAction(button,kAXPressAction as CFString) == .success
        else { return ["uncertain":true] }
    } else if let field = plan.splice, let value = request.value {
        // Splice once, preserving selection and non-ASCII text. Never fall
        // through to events when an AX write may already have succeeded.
        guard AXUIElementSetAttributeValue(field,"AXSelectedText" as CFString,value as CFString) == .success
        else { return ["uncertain":true] }
    } else if request.kind == "type", let value = request.value {
        // Chromium ignores AXSelectedText and can drop individual key
        // events. Reuse the dictation transaction, including clipboard
        // restoration and newer-copy protection. Verify the same target
        // both before and after preparing the transient text.
        guard CGPreflightPostEventAccess() else { throw Stop.input }
        let paste = try keyEvents("cmd+v",text:false)
        let delivered = try QuickPaste.once(value,board:.general,ready:{
            try idle()
            let fresh = try Scene(own)
            guard fresh.owner == scene.owner, try Plan(request,fresh,own).stamp == plan.stamp,
                  try foregroundID() == scene.owner else { throw Stop.target }
            #if !AX_TRACE
            guard getppid() == own else { throw Stop.target }
            #endif
        },dispatch:{
            // Once dispatch starts, finish pasteboard cleanup even if the
            // owner cancels during the receiver's short processing window.
            // This one-shot helper performs no further input.
            signal(SIGTERM,SIG_IGN)
            for event in paste { event.postToPid(scene.owner) }
            Thread.sleep(forTimeInterval:0.5)
        })
        guard delivered else { throw Stop.input }
    } else {
        guard CGPreflightPostEventAccess() else { throw Stop.input }
        for event in plan.events { event.post(tap:.cghidEventTap) }
    }
    return ["ok":true]
}

@main @MainActor struct SignFlowNova {
    static func main() {
        do {
            let args = CommandLine.arguments
            guard args.count == 3, let owner = pid_t(args[2]), owner > 1, owner == getppid() else { throw Stop.target }
            if args[1] == "--nova-pointer" { pointerLoop(owner); return }
            guard args[1] == "--nova", let line = readLine(), line.utf8.count < 32000,
                  let data = Data(base64Encoded:line) else { throw Stop.input }
            #if AX_TRACE
            try output(perform(JSONDecoder().decode(Request.self,from:data),1))
            #else
            try output(perform(JSONDecoder().decode(Request.self,from:data),owner))
            #endif
        } catch {
            let reason = (error as? Stop) ?? Stop.target
            FileHandle.standardError.write(Data(reason.rawValue.utf8))
            exit(1)
        }
    }
}

// A nonactivating, click-through panel follows the real cursor. Where
// WindowServer denies cursor hiding, leave the user's pointer in place and
// draw only its halo. No global cursor scheme changes persist after exit.
@MainActor private final class PointerView: NSView {
    var arrow = false
    var phase: CGFloat = 0
    override func draw(_ dirtyRect: NSRect) {
        NSColor.clear.setFill()
        bounds.fill(using:.copy)
        let iris = NSColor(red:0.36,green:0.33,blue:0.88,alpha:1)
        if phase > 0 || !arrow {
            let radius: CGFloat = phase > 0 ? 5 + 26*phase : 12
            let ring = NSBezierPath(ovalIn:bounds.insetBy(dx:34-radius,dy:34-radius))
            NSColor.white.withAlphaComponent(0.7*(1-phase)).setStroke()
            ring.lineWidth = 5
            ring.stroke()
            iris.withAlphaComponent(1-phase).setStroke()
            ring.lineWidth = 2.5
            ring.stroke()
        }
        if arrow {
            let icon = NSBezierPath()
            icon.move(to:NSPoint(x:34,y:34))
            icon.line(to:NSPoint(x:34,y:12))
            icon.line(to:NSPoint(x:40,y:18))
            icon.line(to:NSPoint(x:50,y:18))
            icon.close()
            icon.lineJoinStyle = .round
            icon.lineWidth = 3.6
            NSColor.white.setStroke()
            icon.stroke()
            iris.setFill()
            icon.fill()
        }
    }
}

@MainActor private func pointerLoop(_ owner: pid_t) {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    // finishLaunching would activate this auxiliary process and steal keyboard focus.
    let frame = NSRect(x:0,y:0,width:68,height:68)
    let panel = NSPanel(contentRect:frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    panel.title = "SignFlow Nova Pointer"
    panel.ignoresMouseEvents = true
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.hidesOnDeactivate = false
    panel.sharingType = .none
    panel.level = .screenSaver
    panel.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary,.ignoresCycle]
    let content = PointerView(frame:frame)
    panel.contentView = content
    var source = pollfd(fd:STDIN_FILENO,events:Int16(POLLIN),revents:0)
    var pulse: TimeInterval = 0
    func move() {
        let p = NSEvent.mouseLocation
        panel.setFrameOrigin(NSPoint(x:p.x-34,y:p.y-34))
    }
    move()
    panel.orderFrontRegardless()
    content.arrow = CGDisplayHideCursor(CGMainDisplayID()) == .success
    defer {
        if content.arrow { CGDisplayShowCursor(CGMainDisplayID()) }
        panel.orderOut(nil)
    }
    while getppid() == owner {
        if poll(&source,1,0) > 0 {
            var bytes = [UInt8](repeating:0,count:64)
            guard read(STDIN_FILENO,&bytes,64) > 0 else { break }
            if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
                pulse = ProcessInfo.processInfo.systemUptime
            }
        }
        autoreleasepool {
            move()
            let phase = (ProcessInfo.processInfo.systemUptime-pulse)/0.25
            content.phase = phase < 1 ? phase : 0
            content.needsDisplay = true
            app.updateWindows()
            if let event = app.nextEvent(matching:.any,until:Date().addingTimeInterval(0.012),inMode:.default,dequeue:true) {
                app.sendEvent(event)
            }
        }
    }
}
