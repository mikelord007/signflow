// One foreground observation or one verified operation per process.
// No command lines, model-supplied paths or clipboard. Requests travel on stdin.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

internal static class NovaComputer {
    internal class Request {
        public string op {get;set;}
        public string kind {get;set;}
        public string value {get;set;}
        public string stamp {get;set;}
        public string window {get;set;}
        public int x {get;set;}
        public int y {get;set;}
        public int toX {get;set;}
        public int toY {get;set;}
        public bool ripple {get;set;}
    }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] events,int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] static extern bool SetSystemCursor(IntPtr cursor,uint id);
    [DllImport("user32.dll")] static extern IntPtr CopyIcon(IntPtr icon);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon,out IconInfo info);
    [DllImport("user32.dll")] static extern IntPtr CreateIconIndirect(ref IconInfo info);
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action,uint param,IntPtr value,uint flags);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr handle);
    [StructLayout(LayoutKind.Sequential)] struct IconInfo {public bool icon;public int x,y;public IntPtr mask,color;}
    // While a task runs, the Windows pointer itself is drawn as Nova. There is
    // one pointer on screen, it is the one that clicks, and Windows keeps it
    // above Start, Search and every other surface. The user's own pointer
    // scheme comes back when the task ends, when SignFlow exits and at the
    // next start, so a crash cannot leave it behind.
    static void RestorePointer(){SystemParametersInfo(0x57,0,IntPtr.Zero,0);}
    // ring is 0 for the resting pointer. From 0 to 1 it draws one frame of a
    // ripple spreading out from the tip, shown as the pointer clicks.
    static IntPtr NovaPointer(double ring=0){
        float k;
        using(var g=Graphics.FromHwnd(IntPtr.Zero))k=Math.Max(1f,g.DpiX/96f);
        int pad=ring>0?34:0;
        int size=(int)((30+2*pad)*k);
        using(var bitmap=new Bitmap(size,size,PixelFormat.Format32bppArgb))
        using(var g=Graphics.FromImage(bitmap))
        using(var arrow=new System.Drawing.Drawing2D.GraphicsPath()){
            g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.ScaleTransform(k,k);
            g.TranslateTransform(pad,pad);
            if(ring>0){
                float r=(float)(5+26*ring);
                int fade=(int)(235*(1-ring*ring));
                using(var halo=new Pen(Color.FromArgb(fade*3/4,255,255,255),5f))g.DrawEllipse(halo,4-r,3-r,2*r,2*r);
                using(var wave=new Pen(Color.FromArgb(fade,0x5b,0x55,0xe0),2.6f))g.DrawEllipse(wave,4-r,3-r,2*r,2*r);
                if(ring<.5)using(var core=new SolidBrush(Color.FromArgb((int)(120*(1-2*ring)),0x5b,0x55,0xe0)))g.FillEllipse(core,4-r,3-r,2*r,2*r);
            }
            // A small rounded pointer in SignFlow's iris with a white edge, which
            // reads on light and dark backgrounds, and a soft shadow under it.
            arrow.AddPolygon(new[]{new PointF(4,3),new PointF(4,24.5f),new PointF(10.2f,18.8f),new PointF(19.6f,18.8f)});
            var round=System.Drawing.Drawing2D.LineJoin.Round;
            using(var shade=new System.Drawing.Drawing2D.GraphicsPath()){
                shade.AddPath(arrow,false);
                using(var move=new System.Drawing.Drawing2D.Matrix()){move.Translate(.8f,1.8f);shade.Transform(move);}
                using(var soft=new Pen(Color.FromArgb(34,0,0,20),5.4f){LineJoin=round})g.DrawPath(soft,shade);
                using(var dark=new Pen(Color.FromArgb(52,0,0,20),3f){LineJoin=round})g.DrawPath(dark,shade);
            }
            using(var edge=new Pen(Color.White,3.6f){LineJoin=round})g.DrawPath(edge,arrow);
            using(var fill=new System.Drawing.Drawing2D.LinearGradientBrush(new PointF(4,3),new PointF(16,24),Color.FromArgb(0x5b,0x55,0xe0),Color.FromArgb(0x3a,0x35,0xa8)))
            using(var body=new Pen(fill,1.2f){LineJoin=round}){g.FillPath(fill,arrow);g.DrawPath(body,arrow);}
            IntPtr icon=bitmap.GetHicon();
            IconInfo info;
            GetIconInfo(icon,out info);
            info.icon=false;info.x=(int)((4+pad)*k);info.y=(int)((3+pad)*k);
            IntPtr cursor=CreateIconIndirect(ref info);
            DeleteObject(info.mask);DeleteObject(info.color);DestroyIcon(icon);
            return cursor;
        }
    }
    static bool Wear(double ring){
        IntPtr cursor=NovaPointer(ring);
        if(cursor==IntPtr.Zero)return false;
        // Arrow, text, wait, cross, hand, working, help, unavailable and the resize pointers.
        foreach(uint id in new uint[]{32512,32513,32514,32515,32516,32642,32643,32644,32645,32646,32648,32649,32650,32651})
            SetSystemCursor(CopyIcon(cursor),id);
        DestroyIcon(cursor);
        return true;
    }
    // The pointer is a system surface, so the ripple shows over Start and
    // Search too, where an ordinary overlay window cannot be seen.
    static void Ripple(){
        try{
            foreach(double ring in new[]{.12,.3,.48,.66,.84,1})
            {Wear(ring);System.Threading.Thread.Sleep(42);}
        }finally{Wear(0);}
    }
    internal static void WearPointer(uint owner,Func<bool> enablePhysicalCoordinates){
        RestorePointer();
        if(owner==0)return;
        enablePhysicalCoordinates();
        AppDomain.CurrentDomain.ProcessExit+=(a,b)=>RestorePointer();
        if(!Wear(0))return;
        Console.Write("on");
        Console.Out.Flush();
        // Ends when SignFlow closes the pipe or is no longer running.
        var closed=new System.Threading.ManualResetEvent(false);
        var reader=new System.Threading.Thread(()=>{try{while(Console.In.Read()>=0){}}catch{}closed.Set();}){IsBackground=true};
        reader.Start();
        try{
            using(var parent=Process.GetProcessById((int)owner))
                while(!closed.WaitOne(250)&&!parent.HasExited){}
        }catch{ /* The owner is already gone. */ }
        RestorePointer();
    }
    // Move the pointer to the target the way a hand would, so the user can
    // follow it. Stops if the user moves the mouse on the way.
    static bool Glide(Point to){
        Point from;
        if(!GetCursorPos(out from))return true;
        double far=Math.Sqrt(Math.Pow(to.X-from.X,2)+Math.Pow(to.Y-from.Y,2));
        int steps=far<6?0:(int)Math.Min(22,Math.Max(8,far/70));
        Point last=from;
        for(int i=1;i<=steps;i++){
            Point now;
            if(GetCursorPos(out now)&&(Math.Abs(now.X-last.X)>8||Math.Abs(now.Y-last.Y)>8))return false;
            double t=1-Math.Pow(1-(double)i/steps,3);
            last=new Point((int)(from.X+(to.X-from.X)*t),(int)(from.Y+(to.Y-from.Y)*t));
            SetCursorPos(last.X,last.Y);
            System.Threading.Thread.Sleep(13);
        }
        if(steps>0)System.Threading.Thread.Sleep(90);
        return true;
    }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int x,y,data; public uint flags,time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct Keyboard { public ushort key,scan; public uint flags,time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct Data {
        [FieldOffset(0)] public Mouse mouse;
        [FieldOffset(0)] public Keyboard key;
    }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint type; public Data data; }
    static Input Key(ushort key,bool up,bool text=false){
        var input=new Input {type=1};
        input.data.key=new Keyboard{key=text?(ushort)0:key,scan=text?key:(ushort)0,flags=(up?2u:0u)|(text?4u:0u)};
        return input;
    }
    static Input Pointer(uint flags,int delta=0){
        var input=new Input();
        input.data.mouse=new Mouse{flags=flags,data=delta};
        return input;
    }
    static Input Move(Point point){
        var r=SystemInformation.VirtualScreen;
        var input=Pointer(0xC001);
        input.data.mouse.x=(int)((point.X-r.X+.5)*65536/r.Width);
        input.data.mouse.y=(int)((point.Y-r.Y+.5)*65536/r.Height);
        return input;
    }
    static Input[] Events(Request r,Point point){
        if(r.kind=="type"){
            if(String.IsNullOrWhiteSpace(r.value)||r.value.Length>1500||r.value.Any(Char.IsControl))return null;
            return r.value.SelectMany(c=>new[]{Key(c,false,true),Key(c,true,true)}).ToArray();
        }
        if(r.kind=="key"){
            // A fixed table. No arbitrary key codes, Win+R or other shell
            // shortcuts. Keep in step with allowedKeys in nova.cjs.
            var keys=new System.Collections.Generic.Dictionary<string,ushort[]>{
                {"escape",new ushort[]{27}},{"f5",new ushort[]{116}},
                {"windows+i",new ushort[]{91,73}},{"windows+e",new ushort[]{91,69}},{"windows+d",new ushort[]{91,68}},
                {"windows+s",new ushort[]{91,83}},{"windows+a",new ushort[]{91,65}},
                {"alt+left",new ushort[]{18,37}},{"alt+right",new ushort[]{18,39}},
                {"ctrl+tab",new ushort[]{17,9}},{"ctrl+shift+tab",new ushort[]{17,16,9}},
                {"ctrl+home",new ushort[]{17,36}},{"ctrl+end",new ushort[]{17,35}},
                {"ctrl+c",new ushort[]{17,67}},{"ctrl+v",new ushort[]{17,86}},{"ctrl+x",new ushort[]{17,88}},
                {"ctrl+n",new ushort[]{17,78}},{"ctrl+r",new ushort[]{17,82}},{"ctrl+w",new ushort[]{17,87}},
                {"enter",new ushort[]{13}},{"tab",new ushort[]{9}},{"space",new ushort[]{32}},
                {"delete",new ushort[]{46}},{"backspace",new ushort[]{8}},{"up",new ushort[]{38}},{"down",new ushort[]{40}},
                {"left",new ushort[]{37}},{"right",new ushort[]{39}},{"home",new ushort[]{36}},
                {"end",new ushort[]{35}},{"page up",new ushort[]{33}},{"page down",new ushort[]{34}},
                {"windows",new ushort[]{91}},{"shift+tab",new ushort[]{16,9}},{"alt+tab",new ushort[]{18,9}},
                {"ctrl+a",new ushort[]{17,65}},{"ctrl+f",new ushort[]{17,70}},{"ctrl+l",new ushort[]{17,76}},
                {"ctrl+t",new ushort[]{17,84}},{"ctrl+z",new ushort[]{17,90}},{"ctrl+s",new ushort[]{17,83}}
            };
            ushort[] codes;
            if(r.value==null||!keys.TryGetValue(r.value,out codes))return null;
            return codes.Select(k=>Key(k,false)).Concat(codes.Reverse().Select(k=>Key(k,true))).ToArray();
        }
        var move=Move(point);
        switch(r.kind){
            case "click": case "label":return new[]{move,Pointer(2),Pointer(4)};
            case "double_click":return new[]{move,Pointer(2),Pointer(4),Pointer(2),Pointer(4)};
            case "right_click":return new[]{move,Pointer(8),Pointer(16)};
            case "move":return new[]{move};
            case "scroll":return new[]{move,Pointer(0x800,r.value=="up"?480:-480)};
            case "drag":return new[]{move,Pointer(2),Move(new Point(r.toX,r.toY)),Pointer(4)};
            default:return null;
        }
    }
    static uint Owner(IntPtr hwnd,uint excluded){
        uint pid;
        if(hwnd==IntPtr.Zero||GetWindowThreadProcessId(hwnd,out pid)==0||pid==excluded)throw new Exception();
        return pid;
    }
    static string Window(IntPtr hwnd,uint excluded){
        return hwnd.ToInt64()+","+Owner(hwnd,excluded);
    }
    static bool Sensitive(AutomationElement e){
        var c=e.Current;
        return c.IsPassword||FieldPolicy.Sensitive((c.Name??"")+" "+(c.AutomationId??""));
    }
    static string Id(AutomationElement e){
        return String.Join(".",e.GetRuntimeId())+"|"+e.Current.AutomationId+"|"+e.Current.Name;
    }
    // An icon or caption may be the hit, with the actionable name on a
    // parent button. Include both identities in the revalidation stamp.
    static AutomationElement ControlAt(AutomationElement hit){
        var node=hit;
        for(int i=0;i<5;i++){
            var role=node.Current.ControlType;
            if(role==ControlType.Button||role==ControlType.MenuItem||role==ControlType.CheckBox||
               role==ControlType.Hyperlink||role==ControlType.TabItem)return node;
            if(role!=ControlType.Text&&role!=ControlType.Image&&role!=ControlType.Group&&
               role!=ControlType.Custom&&role!=ControlType.Pane)break;
            node=TreeWalker.RawViewWalker.GetParent(node);
            if(node==null)break;
        }
        return hit;
    }
    // True when the element belongs to this top-level window. A packaged
    // app's content runs in another process but is still a child window.
    static bool Inside(AutomationElement e,IntPtr owner){
        var node=e;
        for(int i=0;node!=null&&i<64;i++){
            int handle=node.Current.NativeWindowHandle;
            if(handle!=0)return GetAncestor(new IntPtr(handle),2)==owner;
            node=TreeWalker.RawViewWalker.GetParent(node);
        }
        return false;
    }
    static Point Center(AutomationElement e){
        var r=e.Current.BoundingRectangle;
        if(r.IsEmpty||r.Width<2||r.Height<2)throw new Exception();
        return new Point((int)(r.X+r.Width/2),(int)(r.Y+r.Height/2));
    }
    static bool InputIdle(){
        return !new[]{1,2,16,17,18,91,92}.Any(k=>GetAsyncKeyState(k)<0);
    }
    static void Reply(object obj){
        Console.Write(new JavaScriptSerializer().Serialize(obj));
    }
    static string Fingerprint(string value){
        using(var sha=System.Security.Cryptography.SHA256.Create())
            return Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(value)));
    }
    // Resolve the actual installed Start entry. Never run a path supplied by a user or model.
    static void App(Request r){
        var type=Type.GetTypeFromProgID("Shell.Application");
        dynamic shell=Activator.CreateInstance(type);
        dynamic apps=shell.NameSpace("shell:AppsFolder").Items();
        dynamic found=null;
        foreach(dynamic app in apps){
            if(!String.Equals((string)app.Name,r.value,StringComparison.OrdinalIgnoreCase))continue;
            if(found!=null)return;
            found=app;
        }
        if(found==null)return;
        string stamp=Fingerprint((string)found.Path);
        if(r.op=="prepare"){Reply(new{stamp});return;}
        if(r.op=="apply"&&r.stamp==stamp){found.InvokeVerb("");Reply(new{ok=true});}
    }
    internal static void Run(uint excluded,Func<bool> enablePhysicalCoordinates){
        Console.OutputEncoding=new UTF8Encoding(false);
        var r=new JavaScriptSerializer().Deserialize<Request>(Encoding.UTF8.GetString(Convert.FromBase64String(Console.ReadLine())));
        if(r.kind=="open"){
            var thread=new System.Threading.Thread(()=>{try{App(r);}catch{ /* No unverified launch. */ }});
            thread.SetApartmentState(System.Threading.ApartmentState.STA);
            thread.Start();
            thread.Join();
            return;
        }
        bool globalKey=r.kind=="key"&&r.value!=null&&(r.value=="alt+tab"||r.value.StartsWith("windows"));
        if(!globalKey&&!enablePhysicalCoordinates())return;
        IntPtr hwnd=GetForegroundWindow();
        var window=Window(hwnd,excluded);
        if(!String.IsNullOrEmpty(r.window)&&r.window!=window){
            if(r.op=="prepare")Reply(new{windowChanged=true});
            return;
        }
        // Start and app switching are addressed to the desktop. Recheck
        // the window, but don't require a caret, focused widget or bounds.
        if(globalKey){
            string token=Fingerprint(window+"|"+r.value);
            if(r.op=="prepare"){
                using(var process=Process.GetProcessById((int)Owner(hwnd,excluded)))
                    Reply(new{stamp=token,window,app=process.ProcessName});
            }else if(r.op=="apply"&&token==r.stamp&&InputIdle()&&GetForegroundWindow()==hwnd){
                var keys=Events(r,Point.Empty);
                if(keys!=null&&SendInput((uint)keys.Length,keys,Marshal.SizeOf(typeof(Input)))==keys.Length)
                    Reply(new{ok=true});
            }
            return;
        }
        var bounds=Screen.FromHandle(hwnd).Bounds;
        var focused=AutomationElement.FocusedElement;
        if(r.op=="look"){
            if(focused!=null && Sensitive(focused))return;
            double scale=Math.Min(1,1440.0/Math.Max(bounds.Width,bounds.Height));
            using(var full=new Bitmap(bounds.Width,bounds.Height))
            using(var g=Graphics.FromImage(full))
            using(var stream=new MemoryStream()){
                g.CopyFromScreen(bounds.Location,Point.Empty,bounds.Size);
                using(var small=new Bitmap(full,(int)(bounds.Width*scale),(int)(bounds.Height*scale))){
                    small.Save(stream,ImageFormat.Jpeg);
                    if(stream.Length>900000||GetForegroundWindow()!=hwnd)return;
                    Reply(new{window,left=bounds.X,top=bounds.Y,width=bounds.Width,height=bounds.Height,
                        w=small.Width,h=small.Height,image=Convert.ToBase64String(stream.ToArray())});
                }
            }
            return;
        }
        Point point=new Point(r.x,r.y);
        string identity=window+"|"+AutomationElement.FromHandle(hwnd).Current.Name;
        bool navigation=false;
        string control="", roleName="";
        var destination=hwnd;
        bool keyboard=r.kind=="key"||r.kind=="type";
        if(keyboard){
            if(focused==null||Sensitive(focused)||!focused.Current.HasKeyboardFocus)return;
            var root=AutomationElement.FromHandle(hwnd);
            var node=focused;
            for(int i=0;node!=null&&i<64&&!Automation.Compare(node,root);i++)
                node=TreeWalker.RawViewWalker.GetParent(node);
            // Start and Search draw in a XAML island whose elements don't lead
            // back to the window's own automation root. Accept focus that
            // belongs to the foreground window's process as well.
            if((node==null||!Automation.Compare(node,root))&&(uint)focused.Current.ProcessId!=Owner(hwnd,excluded))return;
            if(r.kind=="type"){
                var c=focused.Current;
                if(c.ControlType!=ControlType.Edit&&c.ControlType!=ControlType.Document&&
                    c.ControlType!=ControlType.Group&&c.ControlType!=ControlType.ComboBox)return;
                object pattern;
                if(focused.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)&&((ValuePattern)pattern).Current.IsReadOnly)return;
                if(FieldPolicy.Recipient(c.Name)||FieldPolicy.Recipient(c.AutomationId,true))return;
            }
            // Start's search box reports no bounds. The point only places
            // Nova's pointer for keyboard input, so fall back to the screen.
            try{point=Center(focused);}
            catch{point=new Point(bounds.X+bounds.Width/2,bounds.Y+bounds.Height/2);}
            roleName=focused.Current.ControlType.ProgrammaticName;
            control=focused.Current.Name??"";
            identity+="|"+Id(focused)+"|"+roleName;
            object value;
            if(r.kind=="key"&&focused.TryGetCurrentPattern(ValuePattern.Pattern,out value))
                identity+="|"+((ValuePattern)value).Current.Value;
        }else{
            AutomationElement named=null;
            if(r.kind=="label"){
                var root=AutomationElement.FromHandle(hwnd);
                var matches=root.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.NameProperty,r.value,PropertyConditionFlags.IgnoreCase));
                foreach(AutomationElement item in matches){
                    var c=item.Current;
                    if(c.IsOffscreen||!c.IsEnabled||c.ControlType==ControlType.Text||c.ControlType==ControlType.Image||c.BoundingRectangle.IsEmpty)continue;
                    if(named!=null)return;
                    named=item;
                }
                if(named==null)return;
                point=Center(named);
            }
            if(r.kind=="scroll"&&String.IsNullOrEmpty(r.window))point=Center(AutomationElement.FromHandle(hwnd));
            if(!bounds.Contains(point)||r.kind=="drag"&&!bounds.Contains(r.toX,r.toY))return;
            var owner=GetAncestor(WindowFromPoint(point),2);
            if((r.kind=="label"||String.IsNullOrEmpty(r.window))&&owner!=hwnd)return;
            var hit=AutomationElement.FromPoint(new System.Windows.Point(point.X,point.Y));
            if(hit==null||hit.Current.IsPassword||!hit.Current.IsEnabled)return;
            destination=owner;
            var element=named??ControlAt(hit);
            if(element.Current.IsPassword||!element.Current.IsEnabled)return;
            var role=element.Current.ControlType;
            bool sensitive=Sensitive(element)||Sensitive(hit);
            // UI Automation can miss a XAML surface such as Start and return
            // the window underneath it. A name from another window would
            // mislabel the click, so report none and let the screenshot decide.
            if(!sensitive&&Inside(element,owner)){
                roleName=role.ProgrammaticName;
                control=element.Current.Name??"";
            }
            navigation=owner==hwnd&&!sensitive&&(role==ControlType.Edit||role==ControlType.TabItem);
            identity+="|"+role.Id+"|"+navigation+"|"+Id(element);
            if(named!=null){
                var candidate=hit;
                for(int i=0;candidate!=null&&i<8&&!Automation.Compare(candidate,named);i++)
                    candidate=TreeWalker.RawViewWalker.GetParent(candidate);
                if(candidate==null||!Automation.Compare(candidate,named))return;
            }
            identity+="|"+Window(owner,excluded)+"|"+Id(hit)+"|"+point;
            if(r.kind=="drag"){
                var drop=AutomationElement.FromPoint(new System.Windows.Point(r.toX,r.toY));
                if(drop==null||Sensitive(drop))return;
                identity+="|"+Window(GetAncestor(WindowFromPoint(new Point(r.toX,r.toY)),2),excluded)+"|"+Id(drop);
            }
        }
        var stamp=Fingerprint(identity);
        if(GetForegroundWindow()!=hwnd)return;
        if(r.op=="prepare"){
            using(var process=Process.GetProcessById((int)Owner(destination,excluded)))
                Reply(new{stamp,window,x=point.X,y=point.Y,app=process.ProcessName,navigation,roleName,control=control.Length>100?"":control});
            return;
        }
        // Why a step was not performed goes to the local activity record only.
        if(r.op!="apply")return;
        if(stamp!=r.stamp){Console.Error.Write("target changed");return;}
        var events=Events(r,point);
        if(events==null)return;
        if(!InputIdle()){Console.Error.Write("a key or mouse button is held");return;}
        if(GetForegroundWindow()!=hwnd){Console.Error.Write("another window came forward");return;}
        if(r.kind!="type"&&r.kind!="key"&&!Glide(point)){Console.Error.Write("the mouse was moved");return;}
        if(!InputIdle()){Console.Error.Write("a key or mouse button is held");return;}
        if(GetForegroundWindow()!=hwnd){Console.Error.Write("another window came forward");return;}
        if(SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Input)))!=events.Length)return;
        Reply(new{ok=true});
        Console.Out.Flush();
        if(r.ripple&&(r.kind=="click"||r.kind=="double_click"||r.kind=="right_click"))Ripple();
    }
}
