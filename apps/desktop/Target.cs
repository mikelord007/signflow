// One process per shortcut, one possible insertion. No shell, clipboard or key events.
using System;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using Endpoint=UIA.TextPatternRangeEndpoint;
using System.Threading.Tasks;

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

    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW", ExactSpelling=true)]
    static extern IntPtr ReadTextTimeout(IntPtr hwnd, uint message, IntPtr wp,
        [Out] StringBuilder lp, uint flags, uint timeout, out UIntPtr result);

    internal const uint GETSEL=0xB0, REPLACESEL=0xC2, GETLIMITTEXT=0xD5, GETPASSWORDCHAR=0xD2;
    const int MULTILINE=4, PASSWORD=0x20, READONLY=0x800;
    const int MaxField=30000;
    internal static bool Sensitive(string label) {
        label=Regex.Replace(label.Normalize(NormalizationForm.FormKC), @"[&\p{Cf}]", "");
        label=Regex.Replace(label, @"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|_", " ");
        return Regex.IsMatch(label, @"pass(word|code|phrase)?|credential|secret|account|auth|security|payment|card|billing|cv[vc]|one.?time|debit|routing|bank|verification|social.?security|\b(pin|otp|ssn|cc|csc)\b|token", RegexOptions.IgnoreCase);
    }
    static bool Recipient(string hint, bool identifier=false) {
        if (String.IsNullOrEmpty(hint)) return false;
        // Each UIA property is a separate hint. Normalize Windows mnemonics,
        // identifiers such as txtBccField and ALL_CAPS names before matching.
        string s=Regex.Replace(hint.Normalize(NormalizationForm.FormKC), @"[&\p{Cf}]", "");
        s=Regex.Replace(s, @"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ");
        s=Regex.Replace(s, @"[^\p{L}]+", " ").Trim().ToLowerInvariant();
        const string prefix=@"(?:txt|edit|mail|email|address|input)";
        const string suffix=@"(?:address(?:es)?|field|box|input|edit|line|header|label|picker|text(?:box)?|entry|control)";
        return (identifier && Regex.IsMatch(s, @"\bto\b")) ||
            Regex.IsMatch(s, @"^(?:to|send to)\b|\b(?:b?cc|recipients?|addressees?|(?:blind )?carbon copy|blind copy|e ?mail address(?:es)?)\b|^(?:e ?mail|mailbox)$") ||
            Regex.IsMatch(s, @"\bto(?:$| ?"+suffix+@"\b)") ||
            Regex.IsMatch(s, @"\b"+prefix+@"(?:to|b?cc|recipients?)"+suffix+@"?\b") ||
            Regex.IsMatch(s, @"\b(?:b?cc|recipients?)"+suffix+@"\b");
    }
    internal static bool ProtectedField(string title,string name,string id,string label,string labelId) {
        return Sensitive(title+" "+name+" "+id+" "+label+" "+labelId) ||
            Recipient(name) || Recipient(id,true) || Recipient(label) || Recipient(labelId,true);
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
    bool rich;
    string title, value, name, automationId, labelName, labelId, placement;
    int[] identity, document;
    string help, className, framework, controlClass;
    bool address;
    static UIA.IUIAutomation client;
    UIA.IUIAutomationValuePattern setter; // Only for verified plain UIA edits.

    static IntPtr Focus(IntPtr top, out uint pid) {
        var gui = new GuiThread {size=Marshal.SizeOf(typeof(GuiThread))};
        uint thread = GetWindowThreadProcessId(top, out pid);
        if (thread==0 || !GetGUIThreadInfo(thread, ref gui) || gui.active!=top ||
            (gui.focus!=top && !IsChild(top, gui.focus)) || GetForegroundWindow()!=top) return IntPtr.Zero;
        return gui.focus;
    }
    // Optional, physical screen coordinates only. Never send the field value,
    // window title, accessible name or automation ID across this pipe.
    internal static string Placement(System.Windows.Rect r) {
        if (r.IsEmpty || !(r.Width>0 && r.Height>0 && r.Left>=-1000000 &&
            r.Top>=-1000000 && r.Right<=1000000 && r.Bottom<=1000000)) return "";
        var x=Math.Floor(r.Left);
        var y=Math.Floor(r.Top);
        return String.Format(CultureInfo.InvariantCulture,"\t{0},{1},{2},{3}",
            x,y,Math.Ceiling(r.Right)-x,Math.Ceiling(r.Bottom)-y);
    }
    // Only Unicode Rich Edit controls with known selection semantics. A UIA
    // Document alone could be a browser surface or an arbitrary viewer.
    internal static bool RichEdit(string name) {
        return Regex.IsMatch(name,@"^(?:RichEdit(?:20W|50W|D2D(?:PT)?)|WindowsForms10\.RichEdit(?:20W|50W)\..+)$",
            RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    }
    // Only after checking the native Edit class, style and UIA metadata.
    // Multiline Edit can be exposed as Document with no ValuePattern.
    internal static bool SupportedRole(ControlType role, int style) {
        return role==ControlType.Edit || ((style&MULTILINE)!=0 && role==ControlType.Document);
    }
    internal static string MultilineText(IntPtr field, bool rich=false) {
        ulong size=Message(field,0x0E,null); // WM_GETTEXTLENGTH
        if (size>MaxField) return null;
        var buffer=new StringBuilder((int)size+1);
        UIntPtr copied;
        if (ReadTextTimeout(field,0x0D,new IntPtr(buffer.Capacity),buffer,2|0x20,600,out copied)==IntPtr.Zero ||
            copied.ToUInt64()!=size || (ulong)buffer.Length!=size || Message(field,0x0E,null)!=size) return null;
        // WM_GETTEXT expands newlines to CRLF. Rich Edit 2+ counts each
        // paragraph as one CR for EM_GETSEL, unlike the plain Edit control.
        string result=buffer.ToString();
        return rich ? result.Replace("\r\n","\r") : result;
    }
    // A widget HWND can represent many inputs. Bind the focused Edit and
    // all identifying metadata to its own document or native application.
    // Only a native browser toolbar may expose an address box. A page
    // claiming to be one cannot cross this boundary.
    internal static bool AddressBox(string app,string cls,bool toolbar,bool locationBar) {
        if (!Regex.IsMatch(app,@"^(?:msedge|chrome|comet)$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant)) return false;
        return toolbar && locationBar && cls=="OmniboxViewViews";
    }
    bool AutomationHost(UIA.IUIAutomationElement e,bool browser) {
        if (browser ? framework!="Chrome" :
            framework!="WPF" && framework!="XAML" && framework!="WinUI") return false;
        bool toolbar=false, picker=false, locationBar=false;
        var walker=client.RawViewWalker;
        for (int depth=0; e!=null && depth<40; depth++) {
            int role=e.CurrentControlType;
            if (e.CurrentProcessId!=pid || role==ControlType.List.Id) return false;
            if (role==ControlType.ComboBox.Id) picker=true;
            if (depth==1 && e.CurrentClassName=="LocationBarView") locationBar=true;
            if (role==ControlType.ToolBar.Id) toolbar=true;
            if (role==ControlType.Document.Id) {
                if (document!=null || !browser) return false;
                document=e.GetRuntimeId().Cast<int>().ToArray();
                if (document.Length==0) return false;
            }
            var hwnd=(IntPtr)e.CurrentNativeWindowHandle;
            if (hwnd!=IntPtr.Zero) {
                if (hwnd!=window && !IsChild(window,hwnd)) return false;
                if (hwnd==window) {
                    if (!browser || document!=null) return !toolbar && !picker;
                    if (picker || !toolbar || !locationBar) return false;
                    using (var app=Process.GetProcessById((int)pid))
                        address=AddressBox(app.ProcessName,controlClass,toolbar,locationBar);
                    return address;
                }
            }
            e=walker.GetParentElement(e);
        }
        return false;
    }
    // TextPattern offsets can include embedded objects or normalized
    // line breaks. Only accept an exact partition of the writable value.
    internal static bool Partition(string value,string full,string before,string selected,string after) {
        return value!=null && value.Length<=MaxField && !value.Contains('\uFFFC') && !value.Contains('\0') &&
            value==full && before!=null && selected!=null && after!=null && before+selected+after==value;
    }
    internal static bool EmptyMarker(string text) {
        return text=="\uFFFC" || text=="\u200B" || text=="\r" || text=="\n" || text=="\r\n";
    }
    bool ReadAutomation(bool browser,bool locate) {
        // Use one native UIA client throughout. The managed bridge can
        // report a different focused object for a Chromium accessibility tree.
        if (client==null) client=(UIA.IUIAutomation)new UIA.CUIAutomation();
        var edit=client.GetFocusedElement();
        // Chromium builds its accessibility tree lazily. Wait for the first
        // focused Edit only during initial capture, never when restoring a
        // captured destination. A window or widget change cancels the wait.
        if (browser && locate) {
            var clock=Stopwatch.StartNew();
            while (clock.ElapsedMilliseconds<900 && edit.CurrentProcessId==pid &&
                (edit.CurrentControlType==ControlType.Pane.Id || edit.CurrentControlType==ControlType.Document.Id ||
                 edit.CurrentControlType==ControlType.Window.Id)) {
                Thread.Sleep(50);
                uint current;
                if (Focus(window,out current)!=field || current!=pid) return false;
                edit=client.GetFocusedElement();
            }
        }
        if (edit.CurrentProcessId!=pid || edit.CurrentHasKeyboardFocus==0 ||
            edit.CurrentIsPassword!=0 || edit.CurrentIsEnabled==0 || edit.CurrentIsOffscreen!=0 ||
            edit.CurrentControlType!=ControlType.Edit.Id) return false;
        identity=edit.GetRuntimeId().Cast<int>().ToArray();
        if (identity.Length==0) return false;
        framework=edit.CurrentFrameworkId;
        controlClass=edit.CurrentClassName;
        help=edit.CurrentHelpText;
        name=edit.CurrentName;
        automationId=edit.CurrentAutomationId;
        var label=edit.CurrentLabeledBy;
        if (label!=null) {
            labelName=label.CurrentName;
            labelId=label.CurrentAutomationId;
        }
        if (ProtectedField(title,name,automationId,labelName,labelId) ||
            Sensitive(help ?? "") || Recipient(help) ||
            Sensitive(controlClass ?? "") || Recipient(controlClass,true) || !AutomationHost(edit,browser)) return false;
        if (locate) {
            try {
                var bounds=edit.GetCurrentPropertyValue(AutomationElement.BoundingRectangleProperty.Id) as double[];
                if (bounds!=null && bounds.Length==4 && bounds[2]>0 && bounds[3]>0)
                    placement=Placement(new System.Windows.Rect(bounds[0],bounds[1],bounds[2],bounds[3]));
            } catch (COMException) { placement=""; }
        }
        setter=(UIA.IUIAutomationValuePattern)edit.GetCurrentPattern(ValuePattern.Pattern.Id);
        var text=(UIA.IUIAutomationTextPattern)edit.GetCurrentPattern(TextPattern.Pattern.Id);
        if (setter==null || setter.CurrentIsReadOnly!=0) return false;
        value=setter.CurrentValue;
        if (value!=null && value.Length>MaxField || browser && EmptyMarker(value)) return false;
        // Empty, childless Edits have only one possible caret. Require
        // affirmative evidence of an empty string, not just absent patterns.
        // Chromium can expose a null BSTR for an empty field on one API.
        if (String.IsNullOrEmpty(value) && client.RawViewWalker.GetFirstChildElement(edit)==null) {
            string visible=text==null ? null : text.DocumentRange.GetText(-1);
            // Chromium can expose a placeholder in TextPattern while
            // ValuePattern confirms that the actual plain edit is empty.
            if (value=="" && (String.IsNullOrEmpty(visible) || browser && EmptyMarker(visible)) ||
                value==null && visible=="") {
                value="";
                return true;
            }
        }
        if (text==null || value==null) return false;
        var doc=text.DocumentRange;
        if (doc.GetChildren().Length!=0) return false;
        // SetValue replaces the complete plain value. Never flatten a
        // formatted selection or a rich tree into a plain string.
        foreach (var attr in new [] { TextPattern.FontNameAttribute, TextPattern.FontSizeAttribute,
                TextPattern.FontWeightAttribute, TextPattern.IsItalicAttribute, TextPattern.UnderlineStyleAttribute,
                TextPattern.ForegroundColorAttribute, TextPattern.BackgroundColorAttribute }) {
            if (Object.ReferenceEquals(doc.GetAttributeValue(attr.Id),client.ReservedMixedAttributeValue)) return false;
        }
        // Use separate document ranges for the prefix and suffix. Mutating
        // their endpoints does not change the application's selection.
        var ranges=text.GetSelection();
        if (ranges.Length!=1) return false;
        var selection=ranges.GetElement(0);
        string selected=selection.GetText(-1) ?? "";
        string full=text.DocumentRange.GetText(-1) ?? "";
        if (full!=value) return false;
        var left=text.DocumentRange;
        left.MoveEndpointByRange(Endpoint.TextPatternRangeEndpoint_End,selection,Endpoint.TextPatternRangeEndpoint_Start);
        string prefix=left.GetText(-1) ?? "";
        var right=text.DocumentRange;
        right.MoveEndpointByRange(Endpoint.TextPatternRangeEndpoint_Start,selection,Endpoint.TextPatternRangeEndpoint_End);
        string suffix=right.GetText(-1) ?? "";
        if (!Partition(value,full,prefix,selected,suffix)) return false;
        start=prefix.Length;
        end=start+selected.Length;
        return AtBoundary(value,start) && AtBoundary(value,end);
    }
    static Target Read(uint ownPid, bool locate=false) {
        var t = new Target();
        t.window = GetForegroundWindow();
        if (t.window==IntPtr.Zero) return null;
        t.field = Focus(t.window, out t.pid);
        if (t.field==IntPtr.Zero || t.pid==ownPid) return null;
        var className = new StringBuilder(256);
        GetClassName(t.field, className, className.Capacity);
        t.className=className.ToString();
        t.rich=RichEdit(t.className);
        bool browser=t.className=="Chrome_RenderWidgetHostHWND" || Regex.IsMatch(t.className,@"^Chrome_WidgetWin_\d+$");
        bool native=t.field!=t.window && (t.rich || Regex.IsMatch(t.className,
            @"^(?:Edit|WindowsForms10\.EDIT\..+)$", RegexOptions.IgnoreCase));
        if (native) {
            t.style = GetWindowLong(t.field,-16);
            if (t.style==0 || (t.style & (PASSWORD|READONLY))!=0 || Message(t.field,GETPASSWORDCHAR,null)!=0) return null;
        }
        var title = new StringBuilder(1024);
        if (GetWindowText(t.window,title,title.Capacity)>=title.Capacity-1) return null;
        t.title = title.ToString();
        if (!native) return t.ReadAutomation(browser,locate) ? t : null;
        var e = AutomationElement.FromHandle(t.field);
        if (e.Current.IsPassword || !e.Current.HasKeyboardFocus || e.Current.ProcessId!=t.pid ||
            !e.Current.IsEnabled || e.Current.IsOffscreen || !SupportedRole(e.Current.ControlType,t.style)) return null;
        t.identity = e.GetRuntimeId();
        if (t.identity==null || t.identity.Length==0) return null;
        t.help=e.Current.HelpText;
        t.automationId = e.Current.AutomationId;
        t.name = e.Current.Name;
        var label=e.Current.LabeledBy;
        if (label!=null) {
            t.labelName=label.Current.Name;
            t.labelId=label.Current.AutomationId;
        }
        if (ProtectedField(t.title,t.name,t.automationId,t.labelName,t.labelId) ||
            Sensitive(t.help ?? "") || Recipient(t.help)) return null;
        if (locate) {
            try { t.placement=Placement(e.Current.BoundingRectangle); }
            catch (NotSupportedException) { t.placement=""; }
        }
        object candidate;
        if (e.TryGetCurrentPattern(ValuePattern.Pattern,out candidate)) {
            var pattern=(ValuePattern)candidate;
            if (pattern.Current.IsReadOnly) return null;
            // UIA providers can add a terminal paragraph or normalize line
            // endings. Read multiline text via the same HWND as the selection.
            t.value=(t.style&MULTILINE)!=0 || t.rich ? MultilineText(t.field,t.rich) : pattern.Current.Value;
        } else if ((t.style&MULTILINE)!=0) {
            t.value=MultilineText(t.field,t.rich);
        } else return null;
        if (t.value==null || t.value.Length>MaxField) return null;
        ulong range = Message(t.field,GETSEL,null);
        t.start=(int)(range & 65535);
        t.end=(int)((range>>16) & 65535);
        if (t.start>t.end || t.end>t.value.Length) return null;
        return t;
    }
    bool Unchanged(Target other) {
        return other!=null && window==other.window && field==other.field && pid==other.pid &&
            address==other.address && framework==other.framework && controlClass==other.controlClass &&
            className==other.className && help==other.help &&
            (document==null ? other.document==null : other.document!=null && document.SequenceEqual(other.document)) &&
            rich==other.rich && style==other.style && title==other.title && name==other.name && automationId==other.automationId &&
            labelName==other.labelName && labelId==other.labelId &&
            identity.SequenceEqual(other.identity) && value==other.value && start==other.start && end==other.end;
    }
    static bool AtBoundary(string value, int offset) {
        return offset==0 || offset==value.Length ||
            (!(value[offset-1]=='\r' && value[offset]=='\n') &&
             Array.BinarySearch(StringInfo.ParseCombiningCharacters(value),offset)>=0);
    }
    internal static string Replacement(string value, int start, int end, string text, bool multiline, ulong limit, bool rich=false) {
        if (String.IsNullOrWhiteSpace(text) || text.Length>16384 || text.Contains('\0') ||
            start<0 || end>value.Length || start>end || !AtBoundary(value,start) || !AtBoundary(value,end) ||
            !multiline && (text.Contains('\r') || text.Contains('\n'))) return null;
        string expected = value.Substring(0,start)+text+value.Substring(end);
        // The post-write WM_GETTEXT verification must fit the same bound.
        int size=expected.Length+(rich ? expected.Count(c=>c=='\r') : 0);
        return size<=MaxField && (ulong)expected.Length<=limit ? expected : null;
    }
    internal static string AddressReplacement(string value,int start,int end,string text) {
        if (String.IsNullOrWhiteSpace(text) || Regex.IsMatch(text,@"[\p{Cc}\u2028\u2029]")) return null;
        // A native omnibox has no page-controlled maxlength. Preserve the
        // exact prefix and suffix and never synthesize a key or navigation.
        return Replacement(value,start,end,text,false,MaxField);
    }
    internal static string BrowserReplacement(string value,int start,int end,string text) {
        // UIA does not reliably expose maxlength. Never risk clipping an
        // existing suffix. Use the Chrome panel for length-growing splices.
        if (text==null || end<value.Length && text.Length>end-start) return null;
        return Replacement(value,start,end,text,value.Contains('\n')||value.Contains('\r'),MaxField);
    }
    internal enum Restore { Waiting, Ready, Changed }
    Restore FocusState(uint ownPid) {
        IntPtr active=GetForegroundWindow();
        uint current;
        if (active==IntPtr.Zero) return Restore.Waiting;
        if (active!=window) {
            GetWindowThreadProcessId(active,out current);
            return current==ownPid ? Restore.Waiting : Restore.Changed;
        }
        IntPtr child=Focus(window,out current);
        if (current!=pid) return Restore.Changed;
        if (child==IntPtr.Zero || (child==window && field!=window)) return Restore.Waiting;
        return child==field ? Restore.Ready : Restore.Changed;
    }
    // The top-level window may regain focus before its Edit control. Only
    // wait during that transition, never activate a window or retry a write.
    internal static bool WaitForFocus(Func<Restore> probe, Func<long> elapsed, Action<int> wait) {
        while (elapsed()<=500) {
            Restore state=probe();
            if (state!=Restore.Waiting) return state==Restore.Ready;
            long remaining=500-elapsed();
            if (remaining<=0) break;
            wait((int)Math.Min(25,remaining));
        }
        return false;
    }
    bool Insert(uint ownPid, string text) {
        var clock=Stopwatch.StartNew();
        if (!WaitForFocus(()=>FocusState(ownPid),()=>clock.ElapsedMilliseconds,Thread.Sleep)) return false;
        var current=Read(ownPid);
        if (!Unchanged(current)) return false;
        string expected;
        if (setter!=null) {
            text=Regex.Replace(text,@"\r\n?|\n",value.Contains("\r\n") ? "\r\n" : "\n");
            expected=address ? AddressReplacement(value,start,end,text) : BrowserReplacement(value,start,end,text);
            if (expected==null || current.setter.CurrentIsReadOnly!=0 || (current.setter.CurrentValue ?? "")!=value ||
                !StillFocused(ownPid)) return false;
            current.setter.SetValue(expected);
            // Chromium can update its accessibility cache after SetValue
            // returns. Read back only through the same value pattern, even
            // if focus moves after the edit. Never retarget or write again.
            clock.Restart();
            do {
                string result=current.setter.CurrentValue;
                if (result==expected) return true;
                if (result!=value) return false;
                Thread.Sleep(20);
            } while (clock.ElapsedMilliseconds<400);
            return false;
        } else {
            text=Regex.Replace(text, @"\r\n?|\n",rich ? "\r" : "\r\n");
            expected=Replacement(value,start,end,text,(style&MULTILINE)!=0,Message(field,GETLIMITTEXT,null),rich);
            if (expected==null || FocusState(ownPid)!=Restore.Ready ||
                Message(field,GETSEL,null)!=(ulong)(start + (end<<16))) return false;
            Message(field,REPLACESEL,text);
        }
        var after=Read(ownPid);
        return after!=null && field==after.field && window==after.window && pid==after.pid &&
            identity.SequenceEqual(after.identity) && after.value==expected;
    }

    bool StillFocused(uint ownPid) {
        if (FocusState(ownPid)!=Restore.Ready) return false;
        if (setter==null) return true;
        var focused=client.GetFocusedElement();
        return focused.CurrentProcessId==pid && focused.CurrentHasKeyboardFocus!=0 &&
            identity.SequenceEqual(focused.GetRuntimeId().Cast<int>());
    }

    // During a non-activating bar session, an observed focus change
    // permanently invalidates this snapshot, even if the user returns.
    // SignFlow's own review/editor may temporarily take focus.
    internal static bool PreserveFocus(Restore state, Func<bool> sameField) {
        return state==Restore.Waiting || state==Restore.Ready && sameField();
    }

    [MTAThread]
    static int Main(string[] args) {
        try {
            uint ownPid;
            if (args.Length!=1 || !UInt32.TryParse(args[0],out ownPid)) return 1;
            Target t=Read(ownPid,true);
            if (t==null || !t.StillFocused(ownPid)) return 1;
            string app=Regex.Replace(Process.GetProcessById((int)t.pid).ProcessName,@"[^\w .-]","");
            Console.WriteLine(app+(t.address?" - address bar":" - text field")+(t.end>t.start?" - replace "+(t.end-t.start)+" characters":"")+t.placement);
            var input=Task.Factory.StartNew(()=>Console.ReadLine());
            while (!input.Wait(100)) {
                if (!PreserveFocus(t.FocusState(ownPid),()=>t.StillFocused(ownPid))) return 1;
            }
            var line=input.Result;
            if (line==null || line.Length>65536) return 1;
            var text=new UTF8Encoding(false,true).GetString(Convert.FromBase64String(line));
            return t.Insert(ownPid,text) ? 0 : 1;
        } catch { return 1; }
    }
}
