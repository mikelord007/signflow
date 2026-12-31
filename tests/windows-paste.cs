using System;

internal static class PasteTests {
    static void Check(bool ok) {
        if(!ok)throw new InvalidOperationException("Clipboard guard failed.");
    }
    internal static void Run() {
        int pasted=0,typed=0;
        Func<bool> paste=()=>{pasted++;return true;};
        Func<bool> type=()=>{typed++;return true;};
        Check(Paste.Deliver(send=>send(),paste,type));
        Check(pasted==1 && typed==0);
        // Clipboard unavailable or API exception before any keys were sent.
        Check(Paste.Deliver(send=>false,paste,type));
        Check(Paste.Deliver(send=>{throw new Exception();},paste,type));
        Check(pasted==1 && typed==2);
        // No second write on a partial batch, failed verification or cleanup error.
        Check(!Paste.Deliver(send=>send(),()=>{pasted++;return false;},type));
        Check(!Paste.Deliver(send=>{send();return false;},paste,type));
        Check(!Paste.Deliver(send=>{send();throw new Exception();},paste,type));
        Check(pasted==4 && typed==2);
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
