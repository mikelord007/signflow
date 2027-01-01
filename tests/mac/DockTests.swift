// Compiled in the same file as the private plan code by scripts/build-mac.sh.
@main struct DockTests {
    static func main() throws {
        func bind(_ kind: String = "click", _ bundle: String? = "com.apple.dock",
                  _ role: String = "AXDockItem", _ subrole: String? = "AXApplicationDockItem",
                  _ title: String? = "Example", _ path: String? = "file:///Applications/Example.app/",
                  _ actions: [String] = ["AXPress"]) throws -> [String]? {
            try dockBinding(kind,bundle:bundle,role:role,subrole:subrole,title:title,
                            url:path.flatMap { URL(string:$0) },actions:actions)
        }
        func refused(_ title: String?, _ path: String?, _ actions: [String]) {
            do {
                _ = try bind("click","com.apple.dock","AXDockItem","AXApplicationDockItem",title,path,actions)
                fatalError("Unsafe application tile accepted")
            } catch Stop.target {} catch { fatalError("Unexpected failure") }
        }
        let point = CGPoint(x:1080,y:858)
        let a = CGRect(x:1059.17,y:817.94,width:56.06,height:72.06)
        let b = CGRect(x:1056.76,y:818.07,width:55.93,height:71.93)
        let initial = try frameBinding(a,dockPoint:point)
        let shifted = try frameBinding(b,dockPoint:point)
        let exact = try frameBinding(a,dockPoint:nil)
        let other = try frameBinding(b,dockPoint:nil)
        precondition(initial == shifted && exact != other)
        do {
            _ = try frameBinding(b.offsetBy(dx:60,dy:0),dockPoint:point)
            fatalError("Accepted a tile that moved off the hit point")
        } catch Stop.target {}
        print("PASS: animated tile, moved-away tile and exact non-Dock bounds")
        let first = try bind()
        let second = try bind()
        let changed = try bind("click","com.apple.dock","AXDockItem","AXApplicationDockItem",
                               "Example","file:///Users/Shared/Example.app")
        precondition(first != nil && first == second && first != changed)
        for other in ["move","double_click","right_click","drag","scroll"] {
            let result = try bind(other)
            precondition(result == nil)
        }
        let spoof = try bind("click","other.app")
        let button = try bind("click","com.apple.dock","AXButton")
        let folder = try bind("click","com.apple.dock","AXDockItem","AXFolderDockItem")
        precondition(spoof == nil && button == nil && folder == nil)
        refused("", "file:///Example.app", ["AXPress"])
        refused("Example", nil, ["AXPress"])
        refused("Example", "https://example.org/Example.app", ["AXPress"])
        refused("Example", "file:///Example.txt", ["AXPress"])
        refused("Example", "file:///Example.app", ["AXShowMenu"])
        print("PASS: Dock binding, changes of target, other actions, missing or invalid attributes")
    }
}
