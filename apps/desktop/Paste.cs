// Keep the clipboard transaction inside the short-lived Windows target helper.
// Copy known memory formats only, never deserialize application objects.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class Paste {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(
        int ex,string cls,string name,int style,int x,int y,int width,int height,
        IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")] static extern bool CloseClipboard();
    [DllImport("user32.dll")] static extern bool EmptyClipboard();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
    [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format,IntPtr handle);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern uint RegisterClipboardFormat(string name);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags,UIntPtr size);
    [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr handle);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr handle);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr handle);
    const uint UnicodeText=13;
    const int Limit=32*1024*1024;

    static bool Open(IntPtr owner) {
        for(int i=0;i<8;i++) {
            if(OpenClipboard(owner))return true;
            Thread.Sleep(10);
        }
        return false;
    }
    static bool Put(uint format,byte[] bytes) {
        if(format==0)return false;
        var handle=GlobalAlloc(0x42,(UIntPtr)bytes.Length); // movable, zero-initialized
        if(handle==IntPtr.Zero)return false;
        try {
            var address=GlobalLock(handle);
            if(address==IntPtr.Zero)return false;
            try { Marshal.Copy(bytes,0,address,bytes.Length); }
            finally { GlobalUnlock(handle); }
            if(SetClipboardData(format,handle)==IntPtr.Zero)return false;
            handle=IntPtr.Zero; // Windows owns it now.
            return true;
        } finally { if(handle!=IntPtr.Zero)GlobalFree(handle); }
    }
    static List<KeyValuePair<uint,byte[]>> Save() {
        var saved=new List<KeyValuePair<uint,byte[]>>();
        int remaining=Limit;
        // File drops, images, formatted text and plain text. Preserve history
        // exclusions when restoring sensitive data from another application.
        foreach(uint format in new uint[]{
            RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing"),
            RegisterClipboardFormat("CanIncludeInClipboardHistory"),RegisterClipboardFormat("CanUploadToCloudClipboard"),
            15,RegisterClipboardFormat("Preferred DropEffect"),RegisterClipboardFormat("PNG"),
            17,8,RegisterClipboardFormat("HTML Format"),RegisterClipboardFormat("Rich Text Format"),UnicodeText
        }) {
            if(format==0)continue;
            var handle=GetClipboardData(format);
            if(handle==IntPtr.Zero)continue;
            ulong length=GlobalSize(handle).ToUInt64();
            if(length==0 || length>(ulong)remaining)continue;
            var address=GlobalLock(handle);
            if(address==IntPtr.Zero)continue;
            try {
                var bytes=new byte[(int)length];
                Marshal.Copy(address,bytes,0,bytes.Length);
                saved.Add(new KeyValuePair<uint,byte[]>(format,bytes));
                remaining-=bytes.Length;
            } finally { GlobalUnlock(handle); }
        }
        return saved;
    }
    static void Restore(List<KeyValuePair<uint,byte[]>> saved) {
        if(EmptyClipboard())foreach(var entry in saved)Put(entry.Key,entry.Value);
    }
    // Never overwrite something copied after our own clipboard update.
    internal static bool SameSequence(uint saved,uint current) {
        return saved!=0 && saved==current;
    }
    // If Windows refuses clipboard setup we can still type printable text.
    // A dispatched or partial keystroke batch can never fall through to typing.
    internal static bool Deliver(Func<Func<bool>,bool> transaction,Func<bool> paste,Func<bool> type) {
        bool attempted=false;
        try {
            if(transaction(()=>{
                attempted=true;
                return paste();
            }))return true;
        }catch { /* Failed clipboard setup or cleanup. Never replay input. */ }
        return !attempted && type();
    }
    internal static bool Once(string text,Func<bool> ready,Func<bool> send,Func<bool> verify) {
        var owner=CreateWindowEx(0,"STATIC","",0,0,0,0,0,new IntPtr(-3),IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if(owner==IntPtr.Zero)return false;
        try {
            if(!Open(owner))return false;
            List<KeyValuePair<uint,byte[]>> saved;
            try {
                saved=Save();
                if(!EmptyClipboard())return false;
                Put(RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing"),new byte[4]);
                if(!Put(UnicodeText,Encoding.Unicode.GetBytes(text+"\0"))){
                    Restore(saved);
                    return false;
                }
            } finally { CloseClipboard(); }
            // CloseClipboard can publish synthesized formats and advance the
            // sequence. Sample it only after closing, and bind it to our own
            // temporary HWND so a copy during that gap is never mistaken for ours.
            uint sequence=GetClipboardSequenceNumber();
            Func<bool> ours=()=>GetClipboardOwner()==owner && SameSequence(sequence,GetClipboardSequenceNumber());
            try {
                if(!ready() || !ours())return false;
                return send() && verify();
            } finally {
                if(Open(owner)){
                    try { if(ours())Restore(saved); }
                    finally { CloseClipboard(); }
                }
            }
        } finally { DestroyWindow(owner); }
    }

    // Some controls expose a value but no selection. Require exactly one
    // contiguous replacement, with the rest of the field unchanged.
    internal static bool Matches(string before,string after,string text,int start,int end) {
        if(before==null || after==null || String.IsNullOrEmpty(text) || before==after)return false;
        if(start>=0)return end>=start && end<=before.Length &&
            after==before.Substring(0,start)+text+before.Substring(end);
        int removed=before.Length+text.Length-after.Length;
        if(removed<0 || removed>before.Length)return false;
        int prefix=0,suffix=0;
        while(prefix<before.Length && prefix<after.Length && before[prefix]==after[prefix])prefix++;
        while(suffix<before.Length && suffix<after.Length &&
            before[before.Length-suffix-1]==after[after.Length-suffix-1])suffix++;
        int index=after.IndexOf(text,Math.Max(0,before.Length-removed-suffix),StringComparison.Ordinal);
        return index>=0 && index<=prefix;
    }
}
