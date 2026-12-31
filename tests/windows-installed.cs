// Disposable runner only. Query and capture just the installed main window.
// Never read the desktop, insert text, start signing or drive any other app.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

static class InstalledWindow {
    struct Rect { public int Left, Top, Right, Bottom; }
    delegate bool WindowCallback(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback visit, IntPtr param);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect bounds);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder s, int length);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, int flags);

    static IntPtr Find(string exe) {
        IntPtr result=IntPtr.Zero;
        EnumWindows(delegate(IntPtr hwnd, IntPtr param){
            Rect r;
            if(!IsWindowVisible(hwnd)||!GetWindowRect(hwnd,out r)||r.Right-r.Left<340||r.Bottom-r.Top<400)return true;
            var title=new StringBuilder(128);
            GetWindowText(hwnd,title,title.Capacity);
            if(!title.ToString().StartsWith("SignFlow",StringComparison.Ordinal))return true;
            int pid;
            GetWindowThreadProcessId(hwnd,out pid);
            using(var p=Process.GetProcessById(pid)){
                if(!String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase))return true;
            }
            result=hwnd;
            return false;
        },IntPtr.Zero);
        return result;
    }

    static AutomationElement Button(IntPtr hwnd, string name) {
        return AutomationElement.FromHandle(hwnd).FindFirst(TreeScope.Descendants,new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
            new PropertyCondition(AutomationElement.NameProperty, name)));
    }

    static bool Invoke(AutomationElement element) {
        object pattern;
        if(element==null||!element.TryGetCurrentPattern(InvokePattern.Pattern,out pattern))return false;
        ((InvokePattern)pattern).Invoke();
        return true;
    }

    static void Capture(IntPtr hwnd,string path) {
        Rect r;
        if(!GetWindowRect(hwnd,out r))throw new Exception("Lost installed window");
        using(var image=new Bitmap(r.Right-r.Left,r.Bottom-r.Top,PixelFormat.Format24bppRgb)){
            using(var surface=Graphics.FromImage(image)){
                IntPtr device=surface.GetHdc();
                try {
                    if(!PrintWindow(hwnd,device,2))throw new Exception("Window capture failed");
                } finally { surface.ReleaseHdc(device); }
            }
            // Ignore borders and native title bar when rejecting blank output.
            int dark=0,light=0;
            for(int y=60;y<image.Height-20;y+=3)for(int x=20;x<image.Width-20;x+=3){
                var pixel=image.GetPixel(x,y);
                if(pixel.G<120)dark++;
                if(pixel.G>180)light++;
            }
            if(dark<80||light<80)throw new Exception("No legible installed window pixels");
            image.Save(path,ImageFormat.Png);
            Console.WriteLine("Saved {0} ({1} x {2})",Path.GetFileName(path),image.Width,image.Height);
        }
    }

    [STAThread]
    static int Main(string[] args) {
        if(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
           Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true")return 1;
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        var hwnd=IntPtr.Zero;
        for(int i=0;i<120 && hwnd==IntPtr.Zero;i++){Thread.Sleep(200);hwnd=Find(args[0]);}
        if(hwnd==IntPtr.Zero)throw new Exception("No installed SignFlow main window");
        string prefix=Path.Combine(args[1],args[2]);
        bool first=args[2]=="before"||args[2]=="fresh";
        Thread.Sleep(1300);
        AutomationElement skip=null,settings=null;
        for(int i=0;i<24;i++){
            skip=Button(hwnd,"Skip tour");
            settings=Button(hwnd,"Settings & privacy");
            if(first ? skip!=null : settings!=null)break;
            Thread.Sleep(200);
        }
        if(first){
            Capture(hwnd,prefix+"-tour.png");
            // Older Electron accessibility providers may omit Invoke.
            if(!Invoke(skip)){
                if(Find(args[0])!=hwnd||GetForegroundWindow()!=hwnd)throw new Exception("Lost tour focus");
                SendKeys.SendWait("{ESC}");
            }
            Thread.Sleep(2500); // allow the tour preference to persist
        }
        Capture(hwnd,prefix+"-editor.png");
        if(Button(hwnd,"Skip tour")!=null)throw new Exception("Tour still open on return");
        settings=Button(hwnd,"Settings & privacy");
        if(Invoke(settings)){
            Thread.Sleep(900);
            Capture(hwnd,prefix+"-settings.png");
        }else{
            Console.WriteLine("::warning::Settings Invoke unavailable. Review installed editor screenshot manually.");
        }
        return 0;
    }
}
