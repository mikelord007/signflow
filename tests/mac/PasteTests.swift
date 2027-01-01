// Disposable named pasteboard only, safe outside GitHub-hosted macOS.
import AppKit

@main struct PasteTests {
    static func main() throws {
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        let item = NSPasteboardItem()
        precondition(item.setString("original", forType: .string))
        precondition(item.setData(Data("<b>original</b>".utf8), forType: .html))
        precondition(board.writeObjects([item]))
        var count = 0
        let success = try QuickPaste.once("Yes.", board: board, ready: {}) {
            precondition(board.string(forType: .string) == "Yes.")
            count += 1
        }
        precondition(success && count == 1 && board.string(forType: .string) == "original")
        precondition(board.data(forType: .html) == Data("<b>original</b>".utf8))

        let race = try QuickPaste.once("new", board: board, ready: {}) {
            count += 1
            board.clearContents()
            precondition(board.setString("newer user copy", forType: .string))
        }
        precondition(race && count == 2 && board.string(forType: .string) == "newer user copy")
        do {
            _ = try QuickPaste.once("partial", board: board, ready: {}) {
                count += 1
                throw Refusal.unsafe
            }
            fatalError("Expected ambiguous dispatch to propagate")
        } catch Refusal.unsafe { }
        precondition(count == 3 && board.string(forType: .string) == "newer user copy")
        var checks = 0
        do {
            _ = try QuickPaste.once("stale", board: board, ready: {
                checks += 1
                if checks == 2 { throw Refusal.unsafe }
            }, dispatch: { count += 1 })
            fatalError("Expected stale focus refusal")
        } catch Refusal.unsafe { }
        precondition(checks == 2 && count == 3 && board.string(forType: .string) == "newer user copy")

        for stage in [1, 2] {
            checks = 0
            let expected = "before dispatch \(stage)"
            do {
                _ = try QuickPaste.once("do not send", board: board, ready: {
                    checks += 1
                    if checks == stage {
                        board.clearContents()
                        precondition(board.setString(expected, forType: .string))
                    }
                }, dispatch: { count += 1 })
                fatalError("Expected a copy before dispatch to cancel the paste")
            } catch Refusal.unsafe { }
            precondition(count == 3 && board.string(forType: .string) == expected)
        }

        let privateItem = NSPasteboardItem()
        precondition(privateItem.setData(Data(), forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")))
        board.clearContents()
        precondition(board.writeObjects([privateItem]))
        let original = board.changeCount
        let refused = try QuickPaste.once("skip", board: board, ready: {}, dispatch: { count += 1 })
        precondition(!refused && original == board.changeCount && count == 3)
        print("PASS pasteboard preservation, newer copy, partial dispatch, stale focus and concealed content")
    }
}
