using System;

internal static class PasteTests {
    static void Check(bool ok) {
        if(!ok)throw new InvalidOperationException("Clipboard guard failed.");
    }
    internal static void Run() {
        Check(Paste.SameSequence(19,19));
        Check(!Paste.SameSequence(0,0));
        Check(!Paste.SameSequence(19,20));
        Check(Paste.Matches("Hi Jo", "Hi there Jo", "there ", 3,3));
        Check(Paste.Matches("Hi Jo!", "Hi Maya!", "Maya", 3,5));
        Check(!Paste.Matches("Hi Jo!", "Hi Maya", "Maya", 3,5));
        Check(!Paste.Matches("Hi Jo!", "MayaHi Jo!", "Maya", 3,3));
        Check(Paste.Matches("", "Hi", "Hi", -1,-1));
        Check(Paste.Matches("Hi Jo!", "Hi Maya!", "Maya", -1,-1));
        Check(!Paste.Matches("Hi Jo!", "Hi Jo!", "Hi", -1,-1));
        Check(!Paste.Matches("Hi Jo!", "Hi MayaMaya!", "Maya", -1,-1));
        Check(!Paste.Matches("Hi Jo!", "Changed Maya!", "Maya", -1,-1));
        Check(Paste.Matches("aaa", "aaaa", "a", -1,-1));
    }
}
