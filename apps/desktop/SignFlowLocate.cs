// A single query of the foreground window. Return geometry and identity only.
// An explicit second invocation may invoke an allowlisted UIA button iff the
// foreground, element identity, visible label and bounds all match the review.
using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation;

internal static class SignFlowLocate {
    [StructLayout(LayoutKind.Sequential)] struct Point32 { public int x,y; }
    [StructLayout(LayoutKind.Sequential)] struct Rect32 { public int left,top,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct TitleInfo {
        public int size;
        public Rect32 bar;
        [MarshalAs(UnmanagedType.ByValArray,SizeConst=6)] public uint[] state;
        [MarshalAs(UnmanagedType.ByValArray,SizeConst=6)] public Rect32[] rect;
    }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr FindWindow(string cls,string title);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point32 point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(
        IntPtr hwnd,uint message,IntPtr wp,ref TitleInfo info,uint flags,uint timeout,out UIntPtr result);

    static bool Clickable(string label) {
        switch(label.ToLowerInvariant()){
            case "help": case "settings": case "preferences": case "back": case "forward":
            case "next page": case "previous page": case "zoom in": case "zoom out":
            case "view": case "menu": case "more options": return true;
            default: return false;
        }
    }
    static bool Supported(ControlType type) {
        return type==ControlType.Button || type==ControlType.Hyperlink || type==ControlType.MenuItem ||
            type==ControlType.TabItem || type==ControlType.RadioButton || type==ControlType.CheckBox ||
            type==ControlType.ComboBox || type==ControlType.SplitButton || type==ControlType.ListItem ||
            type==ControlType.TreeItem || type==ControlType.Edit || type==ControlType.Slider;
    }
    static bool Foreground(IntPtr window,uint pid){
        uint current;
        return GetForegroundWindow()==window && GetWindowThreadProcessId(window,out current)!=0 &&
            current==pid && IsWindowVisible(window) && IsWindowEnabled(window) && !IsIconic(window);
    }
    static string Snapshot(IntPtr hwnd,uint pid,Rect r,string identity) {
        if(r.IsEmpty || r.Width<2 || r.Height<2 || r.Width>32768 || r.Height>32768)return null;
        int x=checked((int)Math.Floor(r.X)),y=checked((int)Math.Floor(r.Y));
        int w=checked((int)Math.Ceiling(r.Right)-x),h=checked((int)Math.Ceiling(r.Bottom)-y);
        var center=new Point32 {x=x+w/2,y=y+h/2};
        if(GetAncestor(WindowFromPoint(center),2)!=hwnd)return null;
        return String.Format(CultureInfo.InvariantCulture,"{0},{1},{2},{3},{4},{5},{6}",x,y,w,h,hwnd.ToInt64(),pid,identity);
    }

    // Standard caption close button only. Never estimate a position or send
    // a close command. WM_GETTITLEBARINFOEX supplies physical screen bounds.
    static string Caption(IntPtr hwnd,uint pid){
        var info=new TitleInfo {size=Marshal.SizeOf(typeof(TitleInfo)),state=new uint[6],rect=new Rect32[6]};
        UIntPtr result;
        if(SendMessageTimeout(hwnd,0x33f,IntPtr.Zero,ref info,0x22,150,out result)==IntPtr.Zero ||
            (info.state[5] & 0x18001)!=0)return null;
        var c=info.rect[5];
        if(c.right<=c.left || c.bottom<=c.top)return null;
        return Snapshot(hwnd,pid,new Rect(c.left,c.top,c.right-c.left,c.bottom-c.top),"0");
    }
    static string CloseCaption(AutomationElement root,IntPtr hwnd,uint pid){
        // On an Exit request, never substitute an arbitrary Close button
        // from the document or a dialog. Restrict the alias to the title bar.
        var bars=root.FindAll(TreeScope.Children,new PropertyCondition(
            AutomationElement.ControlTypeProperty,ControlType.TitleBar));
        if(bars.Count>1)return null;
        if(bars.Count==1){
            var close=bars[0].FindAll(TreeScope.Descendants,new AndCondition(
                new PropertyCondition(AutomationElement.NameProperty,"Close",PropertyConditionFlags.IgnoreCase),
                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button)));
            if(close.Count>1)return null;
            if(close.Count==1)return Describe(close[0],hwnd,pid,"Close");
        }
        return Caption(hwnd,pid);
    }
    static string Describe(AutomationElement element,IntPtr hwnd,uint pid,string label) {
        var current=element.Current;
        if(current.ProcessId!=pid || !Supported(current.ControlType) || current.IsPassword ||
            !current.IsEnabled || current.IsOffscreen || !String.Equals(current.Name,label,StringComparison.OrdinalIgnoreCase))
            return null;
        var id=element.GetRuntimeId();
        if(id==null || id.Length==0 || id.Length>64)return null;
        return Snapshot(hwnd,pid,current.BoundingRectangle,String.Join(".",id));
    }
    static bool Hit(AutomationElement target){
        var r=target.Current.BoundingRectangle;
        var hit=AutomationElement.FromPoint(new Point(r.X+r.Width/2,r.Y+r.Height/2));
        for(int i=0;hit!=null && i<8;i++){
            if(Automation.Compare(hit,target))return true;
            hit=TreeWalker.RawViewWalker.GetParent(hit);
        }
        return false;
    }

    [MTAThread]
    static void Main(string[] args) {
        try {
            if(args.Length==2 && args[0]=="--nova"){
                uint own;
                if(UInt32.TryParse(args[1],out own)&&own!=0)NovaComputer.Run(own,()=>SetProcessDpiAwarenessContext(new IntPtr(-4)));
                return;
            }
            if(args.Length==2 && args[0]=="--nova-pointer"){
                uint own;
                if(UInt32.TryParse(args[1],out own))NovaComputer.WearPointer(own,()=>SetProcessDpiAwarenessContext(new IntPtr(-4)));
                return;
            }
            // Only the trusted main process requests a focus handoff. The
            // identifier contains no title, document text or control labels.
            if(args.Length==2 && args[0]=="--foreground"){
                var target=GetForegroundWindow();
                uint owner;
                if(target!=IntPtr.Zero && GetWindowThreadProcessId(target,out owner)!=0 &&
                    owner.ToString()!=args[1] && Foreground(target,owner))
                    Console.Write(target.ToInt64()+","+owner);
                return;
            }
            if(args.Length==2 && args[0]=="--return"){
                var pair=args[1].Split(',');
                var target=new IntPtr(Int64.Parse(pair[0]));
                uint owner;
                // A nonactivating Electron window can yield to the taskbar.
                // Never displace another app selected while the request ran.
                var active=GetForegroundWindow();
                if(active!=IntPtr.Zero && active==FindWindow("Shell_TrayWnd",null) &&
                    GetWindowThreadProcessId(target,out owner)!=0 && owner==UInt32.Parse(pair[1]) &&
                    IsWindowVisible(target) && IsWindowEnabled(target) && !IsIconic(target) &&
                    GetForegroundWindow()==active)SetForegroundWindow(target);
                return;
            }
            if(args.Length!=1 && args.Length!=3 && args.Length!=5)return;
            string label=args[0].Trim();
            if(label.Length==0 || args[0].Length>64 || Array.Exists(label.ToCharArray(),Char.IsControl))return;
            uint excluded=0,pid;
            if(args.Length>=3 && (args[1]!="--exclude-pid" || !UInt32.TryParse(args[2],out excluded) || excluded==0))return;
            bool invoke=args.Length==5;
            if(invoke && (args[3]!="--invoke" || !Clickable(label)))return;
            if(!SetProcessDpiAwarenessContext(new IntPtr(-4)))return;
            IntPtr hwnd=GetForegroundWindow();
            if(hwnd==IntPtr.Zero || GetWindowThreadProcessId(hwnd,out pid)==0 || pid==excluded || !Foreground(hwnd,pid))return;
            var root=AutomationElement.FromHandle(hwnd);
            if(root.Current.ProcessId!=pid)return;
            var matches=root.FindAll(TreeScope.Descendants,new PropertyCondition(
                AutomationElement.NameProperty,label,PropertyConditionFlags.IgnoreCase));
            AutomationElement match=null;
            string snapshot=null;
            foreach(AutomationElement candidate in matches){
                var description=Describe(candidate,hwnd,pid,label);
                if(description==null)continue;
                if(match!=null)return;
                match=candidate;
                snapshot=description;
            }
            if(match==null && matches.Count==0 && (label.Equals("exit",StringComparison.OrdinalIgnoreCase) ||
                label.Equals("close",StringComparison.OrdinalIgnoreCase)))snapshot=CloseCaption(root,hwnd,pid);
            if(snapshot==null || !Foreground(hwnd,pid))return;
            if(invoke){
                object pattern;
                if(snapshot!=args[4] || match==null || match.Current.ControlType!=ControlType.Button ||
                    !match.TryGetCurrentPattern(InvokePattern.Pattern,out pattern) || !Hit(match) ||
                    Describe(match,hwnd,pid,label)!=snapshot || !Foreground(hwnd,pid))return;
                ((InvokePattern)pattern).Invoke();
            }
            Console.Write(snapshot);
        } catch(Exception) { /* Disappeared, changed or inaccessible. No fallback click. */ }
    }
}
