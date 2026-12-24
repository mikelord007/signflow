// One process per shortcut, one possible insertion. No shell, clipboard or key events.
using System;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

internal sealed class Target {
    [StructLayout(LayoutKind.Sequential)] struct GuiThread {
        public int size, flags;
        public IntPtr active, focus, capture, menu, move, caret;
        public int left, top, right, bottom;
    }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GuiThread info);
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder output, int count);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder output, int count);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(
        IntPtr hwnd, uint message, IntPtr wp, string lp, uint flags, uint timeout, out UIntPtr result);

    internal const uint GETSEL=0xB0, REPLACESEL=0xC2, GETLIMITTEXT=0xD5;
    const int MULTILINE=4, PASSWORD=0x20, READONLY=0x800;
    const int MaxField=30000;
    internal static bool Sensitive(string label) {
        return Regex.IsMatch(label, @"pass(word|code|phrase)?|credential|secret|account|auth|security|payment|card|billing|cv[vc]|one.?time|debit|routing|bank|verification|social.?security|\b(pin|otp|ssn|cc|csc)\b|token", RegexOptions.IgnoreCase);
    }
    internal static ulong Message(IntPtr window, uint msg, string text) {
        UIntPtr result;
        if (SendMessageTimeout(window, msg, msg==REPLACESEL ? new IntPtr(1) : IntPtr.Zero,
                text, 2 | 0x20, 600, out result) == IntPtr.Zero) throw new InvalidOperationException();
        return result.ToUInt64();
    }

    IntPtr window, field;
    uint pid;
    int start, end, style;
    string title, value, name, automationId;
    int[] identity;

    static IntPtr Focus(IntPtr top, out uint pid) {
        var gui = new GuiThread {size=Marshal.SizeOf(typeof(GuiThread))};
        uint thread = GetWindowThreadProcessId(top, out pid);
        if (thread==0 || !GetGUIThreadInfo(thread, ref gui) || gui.active!=top ||
            !IsChild(top, gui.focus) || GetForegroundWindow()!=top) return IntPtr.Zero;
        return gui.focus;
    }
    static Target Read(uint ownPid) {
        var t = new Target();
        t.window = GetForegroundWindow();
        if (t.window==IntPtr.Zero) return null;
        t.field = Focus(t.window, out t.pid);
        if (t.field==IntPtr.Zero || t.pid==ownPid) return null;
        var className = new StringBuilder(256);
        GetClassName(t.field, className, className.Capacity);
        if (!Regex.IsMatch(className.ToString(), @"^(?:Edit|WindowsForms10\.EDIT\..+)$", RegexOptions.IgnoreCase)) return null;
        t.style = GetWindowLong(t.field,-16);
        if (t.style==0 || (t.style & (PASSWORD|READONLY))!=0) return null;
        var title = new StringBuilder(1024);
        if (GetWindowText(t.window,title,title.Capacity)>=title.Capacity-1) return null;
        t.title = title.ToString();
        var e = AutomationElement.FromHandle(t.field);
        if (e.Current.IsPassword || !e.Current.HasKeyboardFocus || e.Current.ProcessId!=t.pid ||
            !e.Current.IsEnabled || e.Current.IsOffscreen || e.Current.ControlType!=ControlType.Edit) return null;
        t.identity = e.GetRuntimeId();
        t.automationId = e.Current.AutomationId;
        t.name = e.Current.Name;
        if (Sensitive(t.title+" "+t.name+" "+t.automationId)) return null;
        var pattern = (ValuePattern)e.GetCurrentPattern(ValuePattern.Pattern);
        if (pattern.Current.IsReadOnly) return null;
        t.value = pattern.Current.Value;
        if (t.value==null || t.value.Length>MaxField) return null;
        ulong range = Message(t.field,GETSEL,null);
        t.start=(int)(range & 65535);
        t.end=(int)((range>>16) & 65535);
        if (t.start>t.end || t.end>t.value.Length) return null;
        return t;
    }
    bool Unchanged(Target other) {
        return other!=null && window==other.window && field==other.field && pid==other.pid &&
            style==other.style && title==other.title && name==other.name && automationId==other.automationId &&
            identity.SequenceEqual(other.identity) && value==other.value && start==other.start && end==other.end;
    }
    internal static string Replacement(string value, int start, int end, string text, bool multiline, ulong limit) {
        if (String.IsNullOrWhiteSpace(text) || text.Length>16384 || text.Contains('\0') ||
            start<0 || end>value.Length || start>end || !multiline && (text.Contains('\r') || text.Contains('\n'))) return null;
        string expected = value.Substring(0,start)+text+value.Substring(end);
        return expected.Length<=MaxField && (ulong)expected.Length<=limit ? expected : null;
    }
    bool Insert(uint ownPid, string text) {
        text=Regex.Replace(text, @"\r\n?|\n","\r\n");
        // Hiding the overlay usually restores the original foreground app.
        // Never force focus if Windows chose something else.
        for (int i=0; i<10 && GetForegroundWindow()!=window; i++) Thread.Sleep(25);
        if (!Unchanged(Read(ownPid))) return false;
        var expected=Replacement(value,start,end,text,(style&MULTILINE)!=0,Message(field,GETLIMITTEXT,null));
        uint nowPid;
        if (expected==null || Focus(window,out nowPid)!=field || nowPid!=pid ||
            Message(field,GETSEL,null)!=(ulong)(start + (end<<16))) return false;
        Message(field,REPLACESEL,text);
        var after=Read(ownPid);
        return after!=null && field==after.field && window==after.window && after.value==expected;
    }

    [MTAThread]
    static int Main(string[] args) {
        try {
            uint ownPid;
            if (args.Length!=1 || !UInt32.TryParse(args[0],out ownPid)) return 1;
            Target t=Read(ownPid);
            if (t==null) return 1;
            string app=Regex.Replace(Process.GetProcessById((int)t.pid).ProcessName,@"[^\w .-]","");
            Console.WriteLine(app+" - text field"+(t.end>t.start?" - replace "+(t.end-t.start)+" characters":""));
            var line=Console.ReadLine();
            if (line==null || line.Length>65536) return 1;
            var text=new UTF8Encoding(false,true).GetString(Convert.FromBase64String(line));
            return t.Insert(ownPid,text) ? 0 : 1;
        } catch { return 1; }
    }
}
