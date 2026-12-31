// One opt-in read. The only output is a local text preview with line bounds.
// Never focus, scroll, invoke a control, touch the clipboard or store an image.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;
using Element=UIA.IUIAutomationElement;

internal sealed class SignFlowSource {
    [StructLayout(LayoutKind.Sequential)] struct Box {
        public int l,t,r,b;
        public Rectangle Bounds {get{return Rectangle.FromLTRB(l,t,r,b);}}
    }
    delegate bool Visit(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int size);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit,IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Box box);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Box box);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr h,out uint affinity);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int key);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int key,out int value,int size);

    internal static Rectangle Crop(Rectangle bounds,double[] v){
        if(v.Length!=4 || v.Any(n=>!(n>=0 && n<=1)) || v[0]+v[2]>1 || v[1]+v[3]>1)
            throw new ArgumentException();
        // Percent inputs are decimal. Round inward after adding the
        // endpoints, without dropping a pixel at a binary rounding boundary.
        decimal x=(decimal)v[0],y=(decimal)v[1],w=(decimal)v[2],h=(decimal)v[3];
        var r=Rectangle.FromLTRB(bounds.Left+(int)Math.Ceiling(x*bounds.Width),
            bounds.Top+(int)Math.Ceiling(y*bounds.Height),
            bounds.Left+(int)Math.Floor((x+w)*bounds.Width),
            bounds.Top+(int)Math.Floor((y+h)*bounds.Height));
        if(r.Width<2 || r.Height<2)throw new ArgumentException();
        return r;
    }
    internal static bool Matches(Rectangle r,int[] screen){
        return screen.Length==4 && Math.Abs(r.Width-screen[2])<=3 && Math.Abs(r.Height-screen[3])<=3 &&
            Math.Abs(r.X+r.Width/2-screen[0])<=3 && Math.Abs(r.Y+r.Height/2-screen[1])<=3;
    }
    internal static bool Safe(string text){
        return !String.IsNullOrWhiteSpace(text) && text.Length<=4096 && !FieldPolicy.Sensitive(text) &&
            !Regex.IsMatch(text,@"[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069\ufffc]|(?:\d[ -]?){13,}|(?:api[ _-]?key|bearer|access[ _-]?code|private key|sk-[\w-]{12})",RegexOptions.IgnoreCase);
    }
    internal sealed class Line {
        public string text;
        public int x,y,width,height;
        internal Line(string value,Rectangle r){text=value;x=r.X;y=r.Y;width=r.Width;height=r.Height;}
        internal Rectangle Bounds { get{return new Rectangle(x,y,width,height);} }
    }
    internal static Line[] Ordered(IEnumerable<Line> lines){
        return lines.OrderBy(l=>l.y).ThenBy(l=>l.x).ToArray();
    }

    sealed class Window {
        internal IntPtr hwnd;
        internal uint pid;
        internal Rectangle bounds;
        internal Rectangle Client {
            get {
                Box box;
                Point p=new Point();
                if(!GetClientRect(hwnd,out box)||!ClientToScreen(hwnd,ref p))throw new InvalidOperationException();
                return new Rectangle(p,box.Bounds.Size);
            }
        }
        internal string Identity {
            get {
                using(var process=Process.GetProcessById((int)pid))
                    return hwnd.ToInt64()+","+pid+","+process.StartTime.ToUniversalTime().Ticks;
            }
        }
        internal bool Allowed(uint own){
            if(pid==own || pid==0)return false;
            // Layered/transparent windows cannot be isolated from the pixels behind them.
            uint affinity;
            int style=GetWindowLong(hwnd,-20);
            return (style&(0x80000|0x20|0x80|0x8000000))==0 &&
                (!GetWindowDisplayAffinity(hwnd,out affinity)||affinity==0);
        }
    }
    static List<Window> WindowsInFront(){
        var list=new List<Window>();
        if(!EnumWindows(delegate(IntPtr h,IntPtr data){
            Box rect;
            int cloaked;
            uint pid;
            if(!IsWindowVisible(h)||IsIconic(h)||DwmGetWindowAttribute(h,14,out cloaked,4)==0 && cloaked!=0)return true;
            if(!GetWindowRect(h,out rect)||GetWindowThreadProcessId(h,out pid)==0)return false;
            if(rect.r>rect.l && rect.b>rect.t)list.Add(new Window {hwnd=h,pid=pid,bounds=rect.Bounds});
            return list.Count<256;
        },IntPtr.Zero))throw new InvalidOperationException();
        return list;
    }

    static Rectangle Rect(double[] values,int i){
        if(values==null || values.Length<i+4 || !(values[i+2]>0 && values[i+3]>0))return Rectangle.Empty;
        return Rectangle.FromLTRB(checked((int)Math.Floor(values[i])),checked((int)Math.Floor(values[i+1])),
            checked((int)Math.Ceiling(values[i]+values[i+2])),checked((int)Math.Ceiling(values[i+1]+values[i+3])));
    }
    static Rectangle Bounds(Element e){
        return Rect(e.GetCurrentPropertyValue(AutomationElement.BoundingRectangleProperty.Id) as double[],0);
    }
    readonly UIA.IUIAutomation client=(UIA.IUIAutomation)new UIA.CUIAutomation();
    readonly List<Line> lines=new List<Line>();
    readonly List<Rectangle> blocked=new List<Rectangle>();
    readonly List<Rectangle> allowed=new List<Rectangle>();
    Rectangle area;
    uint own;
    int visited;
    bool incomplete;
    string app,document;
    static string Fingerprint(string value){
        using(var hash=SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-","");
    }
    static string DocumentId(Element e){
        var id=e.GetRuntimeId().Cast<int>().ToArray();
        if(id.Length==0)throw new InvalidOperationException();
        return Fingerprint(String.Join(".",id));
    }
    static bool Field(Element e,int role){
        return role==ControlType.Edit.Id || role==ControlType.ComboBox.Id || role==ControlType.Spinner.Id ||
            e.CurrentAriaRole=="textbox" || e.CurrentAriaRole=="searchbox" ||
            (role==ControlType.Group.Id && e.CurrentIsKeyboardFocusable!=0);
    }
    static bool Private(Element e){
        if(e.CurrentIsPassword!=0)return true;
        var label=e.CurrentLabeledBy;
        return FieldPolicy.ProtectedField(e.CurrentHelpText,e.CurrentName,e.CurrentAutomationId,
            label==null?null:label.CurrentName,label==null?null:label.CurrentAutomationId);
    }
    void Mask(Rectangle r){
        if(r.IsEmpty)throw new InvalidOperationException();
        r.Inflate(3,3);
        blocked.Add(r);
    }
    // Only static text leaves. No DocumentRange, control ValuePattern,
    // accessibility descriptions, browser chrome, nested frames or edit contents.
    void VisitText(Element e,uint pid,int depth){
        if(++visited>1200 || depth>42)throw new InvalidOperationException();
        if(e.CurrentIsOffscreen!=0)return;
        var r=Bounds(e);
        if(!r.IsEmpty && !area.IntersectsWith(r))return;
        int role=e.CurrentControlType;
        if(e.CurrentProcessId!=pid || e.CurrentIsPassword!=0 || Field(e,role) ||
            role==ControlType.Document.Id || role==ControlType.ToolBar.Id || role==ControlType.MenuBar.Id ||
            role==ControlType.TitleBar.Id || role==ControlType.Window.Id){
            Mask(r);
            return;
        }
        if(role==ControlType.Text.Id){
            if(!area.Contains(r)||r.IsEmpty)return;
            string value=e.CurrentName;
            if(Safe(value))lines.Add(new Line(value,r));
            else if(!String.IsNullOrWhiteSpace(value))Mask(r);
            return;
        }
        if(role==ControlType.Image.Id)incomplete=true;
        var walker=client.RawViewWalker;
        for(var child=walker.GetFirstChildElement(e);child!=null;child=walker.GetNextSiblingElement(child))
            VisitText(child,pid,depth+1);
    }
    void Selection(Window window,Element root){
        Element e=client.GetFocusedElement();
        if(e.CurrentHasKeyboardFocus==0||e.CurrentIsOffscreen!=0||e.CurrentProcessId!=window.pid||Private(e))return;
        var walker=client.RawViewWalker;
        var node=e;
        UIA.IUIAutomationTextPattern pattern=null;
        for(int depth=0;depth<42;depth++){
            if(node==null||node.CurrentProcessId!=window.pid||node.CurrentIsPassword!=0||node.CurrentIsOffscreen!=0)return;
            if(node.CurrentControlType==ControlType.ToolBar.Id)return;
            if(pattern==null){
                if(Field(node,node.CurrentControlType)&&Private(node))return;
                pattern=(UIA.IUIAutomationTextPattern)node.GetCurrentPattern(TextPattern.Pattern.Id);
            }
            if(client.CompareElements(node,root)!=0)break;
            if(depth==41)return;
            node=walker.GetParentElement(node);
        }
        if(pattern==null)return;
        var ranges=pattern.GetSelection();
        if(ranges.Length!=1)return;
        var selected=ranges.GetElement(0);
        if(selected.GetChildren().Length!=0)return;
        var hidden=selected.GetAttributeValue(TextPattern.IsHiddenAttribute.Id);
        if(hidden is bool ? (bool)hidden : Object.ReferenceEquals(hidden,client.ReservedMixedAttributeValue))return;
        var boxes=selected.GetBoundingRectangles().Cast<double>().ToArray();
        if(boxes.Length==0||boxes.Length%4!=0)return;
        var bounds=Rect(boxes,0);
        for(int i=0;i<boxes.Length;i+=4){
            var b=Rect(boxes,i);
            if(b.IsEmpty || !area.Contains(b))return;
            bounds=Rectangle.Union(bounds,b);
        }
        string value=selected.GetText(4097);
        if(Safe(value))lines.Add(new Line(value,bounds));
    }

    // Use the same physical mask for accessible text and pixel extraction.
    // Higher windows (including every SignFlow surface) also occlude lower ones.
    internal static Rectangle[] Visible(Rectangle area,IEnumerable<Rectangle> screens,IEnumerable<Rectangle> covered){
        using(var region=new Region())
        using(var matrix=new Matrix()){
            region.MakeEmpty();
            foreach(var screen in screens)region.Union(screen);
            region.Intersect(area);
            foreach(var box in covered)region.Exclude(box);
            return region.GetRegionScans(matrix).Select(Rectangle.Round).ToArray();
        }
    }
    static bool Inside(Rectangle r,Rectangle[] pieces){
        return pieces.Sum(p=>{var v=Rectangle.Intersect(p,r);return (long)v.Width*v.Height;})==(long)r.Width*r.Height;
    }
    void Read(Window window,Rectangle region,List<Rectangle> covered,bool selection,string previousDocument){
        var screens=Screen.AllScreens.Select(s=>s.Bounds);
        area=Rectangle.Intersect(region,window.Client);
        if(area.Width<2||area.Height<2||Visible(area,screens,covered).Length==0)return;
        var root=client.ElementFromHandle(window.hwnd);
        var name=new StringBuilder(256);
        if(GetClassName(window.hwnd,name,name.Capacity)==0)return;
        string cls=name.ToString();
        if(root.CurrentProcessId!=window.pid||root.CurrentIsOffscreen!=0||root.CurrentIsPassword!=0||
            Regex.IsMatch(cls,@"^(?:Progman|WorkerW|Shell_.*TrayWnd|#32770)$") ||
            FieldPolicy.Sensitive(root.CurrentName??""))return;
        using(var process=Process.GetProcessById((int)window.pid))app=process.ProcessName;
        if(app.Equals("SignFlow",StringComparison.OrdinalIgnoreCase))return;
        blocked.Clear();
        int first=lines.Count;
        if(selection){
            document=DocumentId(root);
            Selection(window,root);
        }else {
            var content=root;
            if(cls.StartsWith("Chrome_WidgetWin_",StringComparison.Ordinal)){
                var docs=root.FindAll((UIA.TreeScope)4,client.CreatePropertyCondition(
                    AutomationElement.ControlTypeProperty.Id,ControlType.Document.Id));
                content=null;
                for(int i=0;i<docs.Length;i++){
                    var doc=docs.GetElement(i);
                    if(doc.CurrentIsOffscreen!=0 || !area.IntersectsWith(Bounds(doc)))continue;
                    if(content!=null)return; // No unambiguous document surface.
                    content=doc;
                }
                if(content==null||content.CurrentProcessId!=window.pid||content.CurrentIsPassword!=0)return;
                area=Rectangle.Intersect(area,Bounds(content));
            }
            // A different tab can share the same HWND and process. Check
            // the document runtime ID before reading *any* replacement text.
            document=DocumentId(content);
            if(previousDocument!=null && document!=previousDocument)throw new InvalidOperationException();
            var walker=client.RawViewWalker;
            var child=walker.GetFirstChildElement(content);
            if(child==null)return; // No way to identify protected fields.
            for(;child!=null;child=walker.GetNextSiblingElement(child))
                VisitText(child,window.pid,0);
        }
        var pieces=Visible(area,screens,covered.Concat(blocked));
        if(pieces.Length>256)throw new InvalidOperationException();
        for(int i=lines.Count-1;i>=first;i--)if(!Inside(lines[i].Bounds,pieces))lines.RemoveAt(i);
        allowed.AddRange(pieces);
    }

    internal static IEnumerable<Line> Recognize(Bitmap image,Rectangle region){
        var engine=OcrEngine.TryCreateFromUserProfileLanguages();
        if(engine==null)throw new InvalidOperationException();
        var data=image.LockBits(new Rectangle(Point.Empty,image.Size),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        byte[] pixels;
        try{
            if(data.Stride!=image.Width*4)throw new InvalidOperationException();
            pixels=new byte[checked(data.Stride*data.Height)];
            Marshal.Copy(data.Scan0,pixels,0,pixels.Length);
        }finally{image.UnlockBits(data);}
        try{
            using(var writer=new DataWriter()){
                writer.WriteBytes(pixels);
                using(var bitmap=SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(),BitmapPixelFormat.Bgra8,
                    image.Width,image.Height,BitmapAlphaMode.Ignore)){
                    var task=engine.RecognizeAsync(bitmap);
                    try{
                        while(task.Status==Windows.Foundation.AsyncStatus.Started)Thread.Sleep(10);
                        foreach(var line in task.GetResults().Lines){
                            if(!Safe(line.Text) || line.Words.Count==0)continue;
                            Rectangle bounds=Rectangle.Empty;
                            foreach(var word in line.Words){
                                var r=word.BoundingRect;
                                var box=Rectangle.FromLTRB(region.Left+(int)Math.Floor(r.X),region.Top+(int)Math.Floor(r.Y),
                                    region.Left+(int)Math.Ceiling(r.X+r.Width),region.Top+(int)Math.Ceiling(r.Y+r.Height));
                                bounds=bounds.IsEmpty?box:Rectangle.Union(bounds,box);
                            }
                            yield return new Line(line.Text,bounds);
                        }
                    }finally{task.Close();}
                }
            }
        }finally{Array.Clear(pixels,0,pixels.Length);}
    }
    void Pixels(Rectangle region,Action verify){
        if(region.Width>OcrEngine.MaxImageDimension || region.Height>OcrEngine.MaxImageDimension ||
            (long)region.Width*region.Height>16000000 || allowed.Count==0)throw new InvalidOperationException();
        using(var image=new Bitmap(region.Width,region.Height,PixelFormat.Format32bppRgb)){
            using(var graphics=Graphics.FromImage(image)){
                graphics.Clear(Color.White);
                // Copy only disjoint approved rectangles, never the whole
                // desktop followed by a crop or post-capture redaction.
                foreach(var r in allowed)graphics.CopyFromScreen(r.Location,
                    new Point(r.X-region.X,r.Y-region.Y),r.Size,CopyPixelOperation.SourceCopy);
            }
            verify();
            var pieces=allowed.ToArray();
            var result=Recognize(image,region).Where(l=>Inside(l.Bounds,pieces)).ToArray();
            if(result.Length==0)throw new InvalidOperationException();
            lines.Clear();
            lines.AddRange(result);
        }
    }
    static string Layout(IEnumerable<Window> list,Rectangle region){
        return String.Join(";",list.Where(w=>w.bounds.IntersectsWith(region))
            .Select(w=>w.hwnd.ToInt64()+","+w.pid+","+w.bounds.ToString()));
    }
    string Run(string[] args,IntPtr foreground){
        own=UInt32.Parse(args[0]);
        bool selection=args[1]=="selection",display=args[1]=="display",ocr=args[4]=="ocr";
        if(!display&&!selection&&args[1]!="window" || selection&&ocr || own==0)return null;
        var crop=args[3].Split(',').Select(s=>Double.Parse(s,CultureInfo.InvariantCulture)).ToArray();
        var windows=WindowsInFront();
        Window active=null;
        Rectangle region;
        string identity;
        if(display){
            var monitor=args[2].Split(',').Select(Int32.Parse).ToArray();
            var screen=Screen.AllScreens.Single(s=>Matches(s.Bounds,monitor));
            region=Crop(screen.Bounds,crop);
            identity=screen.Bounds.Left+","+screen.Bounds.Width+","+screen.Bounds.Height;
            document=Fingerprint(screen.DeviceName+","+screen.Bounds.Top);
        }else{
            var handle=args[5]=="-"?foreground:new IntPtr(Int64.Parse(args[5].Split(',')[0]));
            active=windows.Single(w=>w.hwnd==handle);
            if(!active.Allowed(own))return null;
            identity=active.Identity;
            region=Crop(active.Client,crop);
        }
        string previousDocument=null;
        if(args[5]!="-"){
            if(!args[5].StartsWith(identity+",",StringComparison.Ordinal))return null;
            previousDocument=args[5].Substring(identity.Length+1);
            if(display && previousDocument!=document)return null;
        }
        var monitorId=document;
        var covered=new List<Rectangle>();
        foreach(var w in windows){
            if(!w.bounds.IntersectsWith(region))continue;
            if(w==active || display && w.Allowed(own))Read(w,region,covered,selection,display?null:previousDocument);
            if(w==active)break;
            covered.Add(w.bounds);
        }
        // A nonactivating bar may appear or move during UIA extraction.
        // It cannot be in the source tree. Reapply its exclusions immediately
        // before OCR, then require an unchanged z-order across the pixel copy.
        var layout=Layout(windows.Where(w=>w.pid!=own),region);
        Func<List<Window>> verify=delegate{
            var current=WindowsInFront();
            if((active!=null && (active.Identity!=identity || Crop(active.Client,crop)!=region ||
                args[5]=="-" && GetForegroundWindow()!=foreground)) ||
                Layout(current.Where(w=>w.pid!=own),region)!=layout)throw new InvalidOperationException();
            return current;
        };
        var latest=verify();
        if(!selection && (ocr || lines.Count==0 || incomplete)){
            var before=Layout(latest,region);
            var pieces=Visible(region,allowed,latest.Where(w=>w.pid==own).Select(w=>w.bounds));
            allowed.Clear();
            allowed.AddRange(pieces);
            try{
                Pixels(region,delegate{
                    if(Layout(verify(),region)!=before)throw new InvalidOperationException();
                });
                ocr=true;
            }catch(Exception){if(ocr||lines.Count==0)throw;}
            verify();
        }
        if(lines.Count==0 || lines.Count>160 || lines.Sum(l=>l.text.Length+1)>16384)return null;
        return new JavaScriptSerializer().Serialize(new {identity=identity+","+(display?monitorId:document),app=display?"Display":app,
            method=ocr?"ocr":"uia",lines=selection?lines.ToArray():Ordered(lines)});
    }
    [MTAThread]
    static int Main(string[] args){
        try{
            if(args.Length!=6||!SetProcessDpiAwarenessContext(new IntPtr(-4)))return 1;
            var foreground=GetForegroundWindow();
            var output=new SignFlowSource().Run(args,foreground);
            if(output==null)return 1;
            Console.OutputEncoding=new UTF8Encoding(false,true);
            Console.Write(output);
            return 0;
        }catch(Exception){return 1;}
    }
}
