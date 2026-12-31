// A disposable native text editor for the packaged Electron end-to-end test.
import AppKit

@main @MainActor struct Draft {
    static func main() {
        precondition(ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted")
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        app.finishLaunching()
        let window = NSWindow(contentRect:NSRect(x:210,y:210,width:520,height:200),
                              styleMask:[.titled,.closable],backing:.buffered,defer:false)
        window.title = "Example"
        let scroll = NSScrollView(frame: NSRect(x:0,y:0,width:520,height:200))
        let view = NSTextView(frame:scroll.bounds)
        view.isRichText = false
        view.string = "left right"
        scroll.documentView = view
        window.contentView = scroll
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps:true)
        window.makeFirstResponder(view)
        view.setSelectedRange(NSRange(location:5,length:0))
        let deadline = Date().addingTimeInterval(40)
        var ready = false, recovered = false, inserted = false
        while getppid() > 1 && Date() < deadline {
            if let e = app.nextEvent(matching:.any,until:Date().addingTimeInterval(0.03),inMode:.default,dequeue:true) {
                app.sendEvent(e)
            }
            app.updateWindows()
            guard app.isActive && window.isKeyWindow && window.firstResponder === view else { continue }
            if !ready {
                ready = true
                FileHandle.standardOutput.write(Data("READY\n".utf8))
            }
            if !recovered && view.string == "left Hello Macright" {
                recovered = true
                FileHandle.standardOutput.write(Data("RECOVERED\n".utf8))
            }
            if recovered && !inserted && view.string == "left Hello MacHello Macright" {
                inserted = true
                FileHandle.standardOutput.write(Data("INSERTED\n".utf8))
            }
        }
    }
}
