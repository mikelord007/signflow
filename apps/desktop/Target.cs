// One process per destination, one possible insertion. --paste never queries the focused control.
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
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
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
    internal static ulong Message(IntPtr window, uint msg, string text) {
        UIntPtr result;
        if (SendMessageTimeout(window, msg, msg==REPLACESEL ? new IntPtr(1) : IntPtr.Zero,
                text, 2 | 0x20, 600, out result) == IntPtr.Zero) throw new InvalidOperationException();
        return result.ToUInt64();
    }

    IntPtr window, field;
    uint pid;
    int start, end, style, promptOffset;
    bool rich;
    string title, value, name, automationId, labelName, labelId, placement;
    int[] identity, document;
    string help, className, framework, controlClass, placeholder;
    bool address, unicode, search, paste, windowOnly;
    UIA.IUIAutomationTextPattern pasteText;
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
    internal static bool AddressBox(string app,string cls,string location,int locationDepth,int toolbarDepth,bool embedded) {
        // Views can insert layout wrappers between the edit and location
        // bar. Both must remain below the native toolbar, outside web content.
        if (embedded || locationDepth<1 || locationDepth>=toolbarDepth) return false;
        const RegexOptions flags=RegexOptions.IgnoreCase|RegexOptions.CultureInvariant;
        bool comet=Regex.IsMatch(app ?? "",@"\A(?:comet(?:[ _-]?browser)?|perplexity comet)\z",flags);
        if (!comet && !Regex.IsMatch(app ?? "",@"\A(?:msedge|chrome)\z",flags)) return false;
        if (location!="LocationBarView" && !(comet && location=="CometLocationBarView")) return false;
        return cls=="OmniboxViewViews" || cls=="OmniboxView" ||
            comet && (cls=="CometOmniboxViewViews" || cls=="CometOmniboxView");
    }
    static bool contextMode;
    // The same textbox can be recycled in a different conversation. Keep
    // accessible ancestors, document route (when exposed) and runtime IDs
    // private to this invocation. Never send this metadata to Electron.
    readonly System.Collections.Generic.List<string> path=new System.Collections.Generic.List<string>();
    void Remember(UIA.IUIAutomationElement e,int role) {
        int[] id=e.GetRuntimeId().Cast<int>().ToArray();
        if(id.Length==0)throw new InvalidOperationException();
        path.Add(String.Join(".",id));
        path.Add(e.CurrentAutomationId);
        path.Add(e.CurrentName);
        if(role==ControlType.Document.Id) {
            var value=(UIA.IUIAutomationValuePattern)e.GetCurrentPattern(ValuePattern.Pattern.Id);
            path.Add(value!=null && value.CurrentIsReadOnly!=0 ? value.CurrentValue : null);
        }
    }
    bool AutomationHost(UIA.IUIAutomationElement e,bool browser) {
        if (browser && framework!="Chrome")return false;
        bool picker=false, embedded=className=="Chrome_RenderWidgetHostHWND";
        int toolbarDepth=-1, locationDepth=-1;
        string location=null;
        var walker=client.RawViewWalker;
        for (int depth=0; e!=null && depth<40; depth++) {
            int role=e.CurrentControlType;
            if (e.CurrentProcessId!=pid || role==ControlType.List.Id) return false;
            if(contextMode && depth>0)Remember(e,role);
            if (role==ControlType.ComboBox.Id && !(depth==0 && search)) picker=true;
            if (role==ControlType.ToolBar.Id && toolbarDepth<0) toolbarDepth=depth;
            if (browser && depth>0 && document==null && location==null && toolbarDepth<0) {
                string cls=e.CurrentClassName;
                if (cls=="LocationBarView" || cls=="CometLocationBarView") {
                    location=cls;
                    locationDepth=depth;
                }
            }
            if (role==ControlType.Document.Id) {
                if (document!=null) return false;
                if(!browser)paste=true;
                document=e.GetRuntimeId().Cast<int>().ToArray();
                if (document.Length==0) return false;
            }
            var hwnd=(IntPtr)e.CurrentNativeWindowHandle;
            if (hwnd!=IntPtr.Zero) {
                if (hwnd!=window && !IsChild(window,hwnd)) return false;
                if (hwnd==window) {
                    if (!browser || document!=null) return toolbarDepth<0 && !picker;
                    if (picker || location==null) return false;
                    using (var app=Process.GetProcessById((int)pid))
                        address=AddressBox(app.ProcessName,controlClass,location,locationDepth,toolbarDepth,embedded);
                    return address;
                }
                embedded=true;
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
    // Chromium includes CSS-generated prompts in accessible text. An empty
    // ProseMirror paragraph has one writable position. UIA reports it on
    // either side of the generated hint depending on when its tree loaded.
    // Remember which endpoint it reported and recheck it before writing.
    internal static bool EmptyPrompt(string hint,string full,int start,int end) {
        return !String.IsNullOrWhiteSpace(hint) && hint.Length<=512 &&
            !Regex.IsMatch(hint,@"[\p{Cc}\u2028\u2029\uFFFC\u200B]") &&
            !FieldPolicy.Sensitive(hint) && !FieldPolicy.Recipient(hint) &&
            full==hint+"\n" && (start==0 || start==hint.Length) && end==start;
    }
    // A single editable paragraph can appear as Group (no ARIA role) or
    // Edit (role=textbox). Older Chromium represents the paragraph as Text
    // and may expose its trailing layout space only through TextPattern.
    bool Paragraph(UIA.IUIAutomationElement first,out bool br) {
        br=false;
        if (first==null) return false;
        var walker=client.RawViewWalker;
        if (walker.GetNextSiblingElement(first)!=null) return false;
        var leaf=walker.GetFirstChildElement(first);
        if (leaf==null) return false;
        var next=walker.GetNextSiblingElement(leaf);
        if (next!=null) {
            // Accept exactly a generated text wrapper followed by the editor's
            // empty line break. Ordinary adjacent text and rich spans stay out.
            if (first.CurrentControlType!=ControlType.Group.Id ||
                !Regex.IsMatch(controlClass??"",@"(?:^|\s)ProseMirror(?:\s|$)") ||
                leaf.CurrentControlType!=ControlType.Group.Id || !String.IsNullOrEmpty(leaf.CurrentClassName) ||
                !String.IsNullOrEmpty(leaf.CurrentName) || leaf.CurrentIsKeyboardFocusable!=0 ||
                next.CurrentControlType!=ControlType.Text.Id || next.CurrentClassName!="ProseMirror-trailingBreak" ||
                next.CurrentName!="\n" || walker.GetNextSiblingElement(next)!=null ||
                walker.GetFirstChildElement(next)!=null) return false;
            var hint=walker.GetFirstChildElement(leaf);
            if (hint==null || hint.CurrentControlType!=ControlType.Text.Id ||
                walker.GetNextSiblingElement(hint)!=null || walker.GetFirstChildElement(hint)!=null) return false;
            placeholder=hint.CurrentName;
            br=true;
            return !String.IsNullOrEmpty(placeholder);
        }
        if (walker.GetFirstChildElement(leaf)!=null) return false;
        if (first.CurrentControlType==ControlType.Group.Id && leaf.CurrentControlType==ControlType.Text.Id) {
            br=leaf.CurrentClassName=="ProseMirror-trailingBreak";
            return true;
        }
        if (first.CurrentControlType!=ControlType.Text.Id) return false;
        br=leaf.CurrentControlType==ControlType.Custom.Id;
        return br || leaf.CurrentControlType==ControlType.Text.Id;
    }
    bool ReadComposer(UIA.IUIAutomationElement edit,UIA.IUIAutomationTextPattern text,bool paragraph,bool br) {
        if (setter!=null && setter.CurrentIsReadOnly!=0) return false;
        string raw=setter==null ? null : setter.CurrentValue;
        if (raw!=null && raw.Length>MaxField) return false;
        unicode=true;
        if (text==null) {
            // With no accessible range the only unambiguous insertion point
            // is the sole break in an otherwise empty, writable paragraph.
            if (placeholder!=null || !paragraph || !br || raw!="\n") return false;
            value="";
            return true;
        }
        var doc=text.DocumentRange;
        var readOnly=doc.GetAttributeValue(TextPattern.IsReadOnlyAttribute.Id);
        if (!(readOnly is bool) || (bool)readOnly || doc.GetChildren().Length!=0) return false;
        string full=doc.GetText(MaxField+2) ?? "";
        if (raw==null && (!paragraph || !(edit.CurrentAriaProperties??"").Contains("multiline=true"))) return false;
        if (raw!=null && raw!=full && (!paragraph || full!=raw+" ")) return false;
        value=raw ?? full;
        if (full.Length>MaxField+1 || !ReadRange(text,full,full.Length-value.Length)) return false;
        if (placeholder!=null) {
            if (!EmptyPrompt(placeholder,full,start,end)) return false;
            value="";
            promptOffset=start;
            start=end=0;
        }
        if (value=="\n" && start==0 && end==0) value="";
        return value.IndexOfAny(new[]{'\r','\n','\uFFFC','\u200B','\0'})<0;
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
        int role=edit.CurrentControlType;
        bool group=browser && role==ControlType.Group.Id;
        bool editor=role==ControlType.Document.Id || role==ControlType.Custom.Id ||
            role==ControlType.Pane.Id || role==ControlType.Group.Id;
        // Search sites often expose an editable textarea as a combobox.
        // Only consider the focused search edit, never a list or its items.
        search=browser && edit.CurrentControlType==ControlType.ComboBox.Id &&
            edit.CurrentAriaRole=="combobox" && Regex.IsMatch(edit.CurrentName??"",@"\bsearch\b",RegexOptions.IgnoreCase) &&
            !(edit.CurrentAriaProperties??"").Contains("expanded=true");
        if (edit.CurrentProcessId!=pid || edit.CurrentHasKeyboardFocus==0 ||
            edit.CurrentIsPassword!=0 || edit.CurrentIsEnabled==0 || edit.CurrentIsOffscreen!=0 ||
            (!editor && !search && role!=ControlType.Edit.Id)) return false;
        identity=edit.GetRuntimeId().Cast<int>().ToArray();
        if (identity.Length==0) return false;
        framework=edit.CurrentFrameworkId;
        paste=(!browser && framework!="WPF" && framework!="XAML" && framework!="WinUI") ||
            (editor && !group);
        controlClass=edit.CurrentClassName;
        help=edit.CurrentHelpText;
        name=edit.CurrentName;
        automationId=edit.CurrentAutomationId;
        var label=edit.CurrentLabeledBy;
        if (label!=null) {
            labelName=label.CurrentName;
            labelId=label.CurrentAutomationId;
        }
        if (FieldPolicy.ProtectedField(title,name,automationId,labelName,labelId) ||
            FieldPolicy.Sensitive(help ?? "") || FieldPolicy.Recipient(help) ||
            FieldPolicy.Sensitive(controlClass ?? "") || FieldPolicy.Recipient(controlClass,true) || !AutomationHost(edit,browser)) return false;
        if (locate) {
            try {
                var bounds=edit.GetCurrentPropertyValue(AutomationElement.BoundingRectangleProperty.Id) as double[];
                if (bounds!=null && bounds.Length==4 && bounds[2]>0 && bounds[3]>0)
                    placement=Placement(new System.Windows.Rect(bounds[0],bounds[1],bounds[2],bounds[3]));
            } catch (COMException) { placement=""; }
        }
        setter=(UIA.IUIAutomationValuePattern)edit.GetCurrentPattern(ValuePattern.Pattern.Id);
        var text=(UIA.IUIAutomationTextPattern)edit.GetCurrentPattern(TextPattern.Pattern.Id);
        if (search && (document==null || text==null || client.RawViewWalker.GetFirstChildElement(edit)!=null)) return false;
        if (!paste && ReadDirect(edit,text,browser,group))return true;
        // Fall back only during discovery, never after a write. Keep strict
        // context, browser chrome and picker rules on the original path.
        if(contextMode || address || search || placeholder!=null || (browser && document==null))return false;
        return ReadPaste(edit,text,role);
    }
    bool ReadDirect(UIA.IUIAutomationElement edit,UIA.IUIAutomationTextPattern text,bool browser,bool group) {
        if (browser && document!=null) {
            var child=client.RawViewWalker.GetFirstChildElement(edit);
            bool br;
            bool paragraph=Paragraph(child,out br);
            bool bareBreak=!group && child!=null && setter!=null && setter.CurrentValue=="\n" &&
                (child.CurrentControlType==ControlType.Text.Id || child.CurrentControlType==ControlType.Custom.Id) &&
                client.RawViewWalker.GetNextSiblingElement(child)==null && client.RawViewWalker.GetFirstChildElement(child)==null;
            if (group || paragraph || bareBreak)
                return (paragraph || bareBreak) && ReadComposer(edit,text,paragraph,br);
            // Never replace an unrecognized ProseMirror tree with SetValue.
            if (Regex.IsMatch(controlClass??"",@"(?:^|\s)ProseMirror(?:\s|$)") || automationId=="prompt-textarea") return false;
        }
        if (setter==null || setter.CurrentIsReadOnly!=0) return false;
        value=setter.CurrentValue;
        if (value!=null && value.Length>MaxField || browser && EmptyMarker(value)) return false;
        // Empty, childless Edits have only one possible caret. Require
        // affirmative evidence of an empty string, not just absent patterns.
        // Chromium can expose a null BSTR for an empty field on one API.
        if (String.IsNullOrEmpty(value) && client.RawViewWalker.GetFirstChildElement(edit)==null) {
            // Chromium can expose a search prompt or accessible label as
            // document text. Require the actual writable value to be empty,
            // no child content and one collapsed caret at the start.
            if (browser && value=="" && text!=null) {
                var documentRange=text.DocumentRange;
                var selections=text.GetSelection();
                if (documentRange.GetChildren().Length!=0 || selections.Length!=1) return false;
                // SetValue can silently bypass a web composer's input
                // event. Use verified Unicode for empty rich textboxes.
                var aria=edit.CurrentAriaProperties??"";
                unicode=document!=null && edit.CurrentAriaRole=="textbox" &&
                    (aria.Length==0 || aria.Contains("multiline=true"));
                var caret=selections.GetElement(0);
                return caret.CompareEndpoints(Endpoint.TextPatternRangeEndpoint_Start,documentRange,Endpoint.TextPatternRangeEndpoint_Start)==0 &&
                    caret.CompareEndpoints(Endpoint.TextPatternRangeEndpoint_End,documentRange,Endpoint.TextPatternRangeEndpoint_Start)==0;
            }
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
        // An omnibox uses multiple colors to distinguish parts of a URL.
        if (!address) {
            foreach (var attr in new [] { TextPattern.FontNameAttribute, TextPattern.FontSizeAttribute,
                    TextPattern.FontWeightAttribute, TextPattern.IsItalicAttribute, TextPattern.UnderlineStyleAttribute,
                    TextPattern.ForegroundColorAttribute, TextPattern.BackgroundColorAttribute }) {
                if (Object.ReferenceEquals(doc.GetAttributeValue(attr.Id),client.ReservedMixedAttributeValue)) return false;
            }
        }
        return ReadRange(text,doc.GetText(MaxField+1) ?? "",0);
    }
    // Accommodate custom controls, formatted text and multi-paragraph
    // editors without replacing the application's entire document.
    bool ReadPaste(UIA.IUIAutomationElement edit,UIA.IUIAutomationTextPattern text,int role) {
        if(edit.CurrentIsKeyboardFocusable==0 || (setter!=null && setter.CurrentIsReadOnly!=0))return false;
        var aria=edit.CurrentAriaProperties ?? "";
        if(aria.Contains("readonly=true") || aria.Contains("disabled=true"))return false;
        var selection=text==null ? null : text.GetSelection();
        if(selection!=null && selection.Length>1)return false;
        var doc=text==null ? null : text.DocumentRange;
        object readOnly=doc==null ? null : doc.GetAttributeValue(TextPattern.IsReadOnlyAttribute.Id);
        if(readOnly is bool && (bool)readOnly)return false;
        // A generic pane, group or document may just be a viewer. Require
        // affirmative writable text evidence, never a caret or role alone.
        bool editable=readOnly is bool && !(bool)readOnly;
        if(!editable && (setter==null || (role!=ControlType.Edit.Id && edit.CurrentAriaRole!="textbox")))return false;
        if(role!=ControlType.Edit.Id && (selection==null || selection.Length!=1))return false;
        if(Regex.IsMatch(controlClass??"",@"(?:^|\s)ProseMirror(?:\s|$)") || automationId=="prompt-textarea"){
            // Keep the stricter single-paragraph prompt checks, including
            // protected generated labels and non-editable lookalikes.
            var first=client.RawViewWalker.GetFirstChildElement(edit);
            if(first==null || client.RawViewWalker.GetNextSiblingElement(first)==null)return false;
        }
        paste=true;
        unicode=false;
        pasteText=text;
        value=doc!=null ? doc.GetText(MaxField+1) : setter.CurrentValue;
        if(value==null || value.Length>MaxField || value.Contains('\0'))return false;
        start=end=-1;
        if(selection!=null && selection.Length==1){
            var range=selection.GetElement(0);
            var left=text.DocumentRange;
            left.MoveEndpointByRange(Endpoint.TextPatternRangeEndpoint_End,range,Endpoint.TextPatternRangeEndpoint_Start);
            string prefix=left.GetText(MaxField+1) ?? "", selected=range.GetText(MaxField+1) ?? "";
            if(!value.StartsWith(prefix+selected,StringComparison.Ordinal))return false;
            start=prefix.Length;
            end=start+selected.Length;
            if(!AtBoundary(value,start) || !AtBoundary(value,end))return false;
        }
        return true;
    }
    bool ReadRange(UIA.IUIAutomationTextPattern text,string full,int padding) {
        // Use separate document ranges for the prefix and suffix. Mutating
        // their endpoints does not change the application's selection.
        var ranges=text.GetSelection();
        if (ranges.Length!=1) return false;
        var selection=ranges.GetElement(0);
        string selected=selection.GetText(-1) ?? "";
        var left=text.DocumentRange;
        left.MoveEndpointByRange(Endpoint.TextPatternRangeEndpoint_End,selection,Endpoint.TextPatternRangeEndpoint_Start);
        string prefix=left.GetText(-1) ?? "";
        var right=text.DocumentRange;
        right.MoveEndpointByRange(Endpoint.TextPatternRangeEndpoint_Start,selection,Endpoint.TextPatternRangeEndpoint_End);
        string suffix=right.GetText(-1) ?? "";
        if (padding==1 && suffix.EndsWith(" ",StringComparison.Ordinal)) {
            suffix=suffix.Substring(0,suffix.Length-1);
            full=full.Substring(0,full.Length-1);
        }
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
        if(contextMode){
            // Edit and RichEdit have real HWNDs. A provider's raw UIA tree
            // can omit the form or insert anonymous non-HWND wrappers.
            // Bind every native container up to the saved window instead.
            IntPtr container=t.field;
            for(int i=0;container!=t.window;i++){
                uint owner;
                container=GetAncestor(container,1); // GA_PARENT
                if(i>=40 || container==IntPtr.Zero ||
                    GetWindowThreadProcessId(container,out owner)==0 || owner!=t.pid)return null;
                t.path.Add(container.ToInt64().ToString(CultureInfo.InvariantCulture));
                if(container==t.window)break; // title, PID and HWND already checked
                var parent=AutomationElement.FromHandle(container);
                if(parent.Current.ProcessId!=t.pid)return null;
                t.path.Add(String.Join(".",parent.GetRuntimeId()));
                t.path.Add(parent.Current.AutomationId);
                t.path.Add(parent.Current.Name);
            }
        }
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
        if (FieldPolicy.ProtectedField(t.title,t.name,t.automationId,t.labelName,t.labelId) ||
            FieldPolicy.Sensitive(t.help ?? "") || FieldPolicy.Recipient(t.help)) return null;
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
    bool SameElement(Target other) {
        return other!=null && window==other.window && field==other.field && pid==other.pid &&
            paste==other.paste && unicode==other.unicode && search==other.search && address==other.address && framework==other.framework && controlClass==other.controlClass &&
            className==other.className && help==other.help &&
            (document==null ? other.document==null : other.document!=null && document.SequenceEqual(other.document)) &&
            rich==other.rich && style==other.style && title==other.title && name==other.name && automationId==other.automationId &&
            labelName==other.labelName && labelId==other.labelId &&
            path.SequenceEqual(other.path) && identity.SequenceEqual(other.identity);
    }
    bool Unchanged(Target other) {
        return SameElement(other) && placeholder==other.placeholder && promptOffset==other.promptOffset &&
            value==other.value && start==other.start && end==other.end;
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
        // existing suffix. Use paste for length-growing splices.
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
        if (windowOnly) return GetWindowThreadProcessId(active,out current)!=0 && current==pid
            ? Restore.Ready : Restore.Changed;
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
    // Contenteditable editors need an actual text input event at the caret.
    // ValuePattern.SetValue replaces the whole DOM tree without an input event.
    // Submit one Unicode batch only after checking the saved selection twice.
    // INPUT contains a union. MOUSEINPUT determines its native size on both
    // 32- and 64-bit Windows even though we only populate KEYBDINPUT.
    [StructLayout(LayoutKind.Sequential)] struct KeyboardInput {
        public ushort key, scan;
        public uint flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] struct MouseInput {
        public int x, y;
        public uint data, flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Explicit)] struct InputData {
        [FieldOffset(0)] public KeyboardInput keyboard;
        [FieldOffset(0)] public MouseInput mouse;
    }
    [StructLayout(LayoutKind.Sequential)] struct Input {
        public uint type;
        public InputData data;
    }
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] batch, int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    internal static int InputSize { get { return Marshal.SizeOf(typeof(Input)); } }
    internal static bool Printable(string text) {
        return !String.IsNullOrWhiteSpace(text) && text.Length<=16384 &&
            !Regex.IsMatch(text,@"[\p{Cc}\u2028\u2029]");
    }
    static bool ModifiersUp() {
        foreach (int key in new[]{0x10,0x11,0x12,0x5b,0x5c})
            if (GetAsyncKeyState(key)<0) return false;
        return true;
    }
    static Input[] UnicodeBatch(string text) {
        var batch=new Input[2*text.Length];
        for (int i=0;i<batch.Length;i++) {
            batch[i].type=1; // INPUT_KEYBOARD
            batch[i].data.keyboard.scan=text[i/2];
            batch[i].data.keyboard.flags=(i%2==0 ? 4u : 6u); // UNICODE, then UNICODE | KEYUP
        }
        return batch;
    }
    bool InsertUnicode(uint ownPid,string text) {
        if (!Printable(text)) return false;
        string expected=Replacement(value,start,end,text,false,MaxField);
        if (expected==null) return false;
        var batch=UnicodeBatch(text);
        // The alternative shortcut or Alt+Shift+Z may still be held.
        var clock=Stopwatch.StartNew();
        while (!ModifiersUp() && clock.ElapsedMilliseconds<500) {
            if (!StillFocused(ownPid)) return false;
            Thread.Sleep(15);
        }
        if (!Unchanged(Read(ownPid)) || !StillFocused(ownPid) || !ModifiersUp()) return false;
        if (SendInput((uint)batch.Length,batch,InputSize)!=batch.Length) return false;
        // Allow Chromium's accessibility cache to settle. Never send again
        // on an unconfirmed or partial edit.
        clock.Restart();
        do {
            Thread.Sleep(35);
            if (!StillFocused(ownPid)) return false;
            if (setter!=null && placeholder==null) {
                if (setter.CurrentValue==expected) return true;
            } else {
                var result=Read(ownPid);
                if (SameElement(result) && result.placeholder==null && result.value==expected) return true;
            }
        } while (clock.ElapsedMilliseconds<900);
        return false;
    }
    static Input Key(ushort code,bool up) {
        var input=new Input{type=1};
        input.data.keyboard.key=code;
        input.data.keyboard.flags=up ? 2u : 0u;
        return input;
    }
    bool InsertPaste(uint ownPid,string text) {
        if(contextMode || address || String.IsNullOrWhiteSpace(text) || text.Length>16384 ||
            Regex.IsMatch(text,@"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]"))return false;
        var clock=Stopwatch.StartNew();
        while(!ModifiersUp() && clock.ElapsedMilliseconds<500){
            if(!StillFocused(ownPid))return false;
            Thread.Sleep(15);
        }
        Func<bool> ready=()=>ModifiersUp() && GetAsyncKeyState(0x56)>=0 &&
            (windowOnly || Unchanged(Read(ownPid))) && StillFocused(ownPid);
        if(!ready())return false;
        var batch=new[]{Key(0x11,false),Key(0x56,false),Key(0x56,true),Key(0x11,true)};
        string clipboardText=Regex.Replace(text,@"\r\n?|\n","\r\n");
        Func<bool> send=()=>SendInput((uint)batch.Length,batch,InputSize)==batch.Length;
        if(windowOnly){
            // SendInput queues keystrokes. Give the app time to read the clipboard
            // before restoring it. No readback or retry, even if it ignores paste.
            return Paste.Deliver(
                dispatch=>Paste.Once(clipboardText,ready,dispatch,()=>{Thread.Sleep(500);return true;}),
                send,()=>{
                    if(!Printable(text))return false;
                    var keys=UnicodeBatch(text);
                    return ready() && SendInput((uint)keys.Length,keys,InputSize)==keys.Length;
                });
        }
        string normalized=Regex.Replace(text,@"\r\n?|\n",value.Contains("\r\n") ? "\r\n" : value.Contains("\r") ? "\r" : "\n");
        return Paste.Once(clipboardText,ready,send,()=>{
                clock.Restart();
                do {
                    Thread.Sleep(35);
                    if(!StillFocused(ownPid))return false;
                    string after=pasteText!=null ? pasteText.DocumentRange.GetText(MaxField+1) : setter.CurrentValue;
                    if(Paste.Matches(value,after,normalized,start,end))return true;
                } while(clock.ElapsedMilliseconds<1100);
                return false;
            });
    }
    bool Insert(uint ownPid, string text) {
        var clock=Stopwatch.StartNew();
        if (!WaitForFocus(()=>FocusState(ownPid),()=>clock.ElapsedMilliseconds,Thread.Sleep)) return false;
        if (windowOnly || paste) return InsertPaste(ownPid,text);
        if (unicode) return InsertUnicode(ownPid,text);
        var current=Read(ownPid);
        if (!Unchanged(current)) return false;
        string expected;
        if (setter!=null) {
            text=Regex.Replace(text,@"\r\n?|\n",value.Contains("\r\n") ? "\r\n" : "\n");
            expected=address ? AddressReplacement(value,start,end,text) : BrowserReplacement(value,start,end,text);
            // Let the app splice a longer replacement at the caret. SetValue
            // could truncate an existing suffix if the field has a limit.
            if(expected==null && !address && !contextMode && end<value.Length && text.Length>end-start && Printable(text))
                return InsertPaste(ownPid,text);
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
        if (windowOnly || (!paste && !unicode && setter==null)) return true;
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
            contextMode=args.Length==2 && args[1]=="--context";
            bool shortcut=args.Length==2 && args[1]=="--paste";
            if ((!contextMode && !shortcut && args.Length!=1) || !UInt32.TryParse(args[0],out ownPid)) return 1;
            Target t;
            if (shortcut) {
                t=new Target {windowOnly=true,window=GetForegroundWindow()};
                if (t.window==IntPtr.Zero || GetWindowThreadProcessId(t.window,out t.pid)==0 || t.pid==ownPid) return 1;
                Console.WriteLine("Active window");
            } else {
                t=Read(ownPid,true);
                if (t==null || !t.StillFocused(ownPid)) return 1;
                string app=Regex.Replace(Process.GetProcessById((int)t.pid).ProcessName,@"[^\w .-]","");
                Console.WriteLine(app+(t.address?" - address bar":" - text field")+(t.end>t.start?" - replace "+(t.end-t.start)+" characters":"")+t.placement);
            }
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
