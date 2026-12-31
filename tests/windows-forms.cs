// Isolated GitHub-hosted Windows only. Run the staged helper as a separate
// process while this UI thread continues pumping accessibility and edit messages.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

class FormsFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetFocus();

    static void Check(bool ok,string message) {
        if(!ok)throw new InvalidOperationException(message);
    }
    static void Focused(Form form,TextBoxBase field) {
        Check(GetForegroundWindow()==form.Handle && GetFocus()==field.Handle && field.Focused,
            "Expected the fixture control to retain keyboard focus.");
    }
    // Count the native write itself. A multiline control can send several
    // change notifications while handling a single replacement.
    sealed class WriteCounter : NativeWindow {
        public int Writes;
        protected override void WndProc(ref Message m) {
            if(m.Msg==0xC2)Writes++; // EM_REPLACESEL
            base.WndProc(ref m);
        }
    }
    [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent,IntPtr child);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window,StringBuilder text,int size);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window,int msg,IntPtr wp,IntPtr lp);
    static string Value(IntPtr window) {
        var text=new StringBuilder(256);
        GetWindowText(window,text,text.Capacity);
        return text.ToString();
    }

    // Exercise a real modal common dialog in this process. Its file name is
    // editable. The previous target must still be rejected even though the
    // process has not changed. Never approve a file operation.
    static void SaveAs(Form form,Process helper,string draft) {
        const string name="sample-draft";
        var clock=Stopwatch.StartNew();
        Exception failure=null;
        bool checkedDialog=false,submitted=false;
        IntPtr filename=IntPtr.Zero;
        var writes=new WriteCounter();
        uint owner;
        GetWindowThreadProcessId(form.Handle,out owner);
        using(var dialog=new SaveFileDialog {FileName=name,Title="Save As",
                AutoUpgradeEnabled=false,RestoreDirectory=true,InitialDirectory=Application.StartupPath})
        using(var timer=new Timer {Interval=30}) {
            dialog.FileOk+=(s,e)=>{e.Cancel=true;failure=new Exception("Unexpected file operation.");};
            timer.Tick+=(s,e)=>{
                var popup=GetLastActivePopup(form.Handle);
                uint pid;
                if(popup==form.Handle || popup==IntPtr.Zero ||
                    GetWindowThreadProcessId(popup,out pid)==0 || pid!=owner) {
                    if(clock.ElapsedMilliseconds>12000)Environment.Exit(2);
                    return;
                }
                try {
                    Check(clock.ElapsedMilliseconds<9000,"Save As target timed out.");
                    if(!submitted){
                        filename=GetFocus();
                        if(GetForegroundWindow()!=popup || !IsChild(popup,filename) ||
                           Value(filename)!=name)return;
                        writes.AssignHandle(filename);
                        submitted=true;
                        // The focus monitor can already have rejected the snapshot.
                        if(!helper.HasExited){
                            try {
                                helper.StandardInput.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(draft)));
                                helper.StandardInput.Close();
                            }catch(System.IO.IOException){ /* verify rejection below */ }
                        }
                        return;
                    }
                    if(!helper.HasExited)return;
                    Check(helper.ExitCode==1,"The helper accepted a target after Save As opened.");
                    Check(Value(filename)==name && writes.Writes==0,"The file name was modified.");
                    checkedDialog=true;
                }catch(Exception error){failure=error;}
                timer.Stop();
                if(writes.Handle!=IntPtr.Zero)writes.ReleaseHandle();
                PostMessage(popup,0x111,(IntPtr)2,IntPtr.Zero); // WM_COMMAND IDCANCEL
            };
            timer.Start();
            Check(dialog.ShowDialog(form)==DialogResult.Cancel,"Save As was not canceled.");
        }
        if(failure!=null)throw failure;
        Check(checkedDialog,"The file name target was not checked.");
    }

    static async Task Exercise(Form form,TextBoxBase field,string[] args,bool redirect=false,bool context=false,bool shortcut=false) {
        const string initial="Hello Maya!";
        field.Text=initial;
        Check(field.Focus(),"Could not focus the fixture.");
        field.Select(6,4);
        await Task.Delay(200);
        Focused(form,field);
        Check(field.SelectedText=="Maya","Incorrect initial selection.");
        var counter=new WriteCounter();
        counter.AssignHandle(field.Handle);
        int keys=0,pastes=0;
        if(shortcut)Clipboard.SetText("previous clipboard");
        field.KeyDown+=(s,e)=>{keys++;if(e.Control&&e.KeyCode==Keys.V)pastes++;};
        using(var helper=Process.Start(new ProcessStartInfo(args[0],args[1]+(shortcut?" --paste":context?" --context":"")) {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true
        })) {
            try {
                var line=helper.StandardOutput.ReadLineAsync();
                Check(await Task.WhenAny(line,Task.Delay(15000))==line,"Field capture timed out.");
                string label=await line;
                if(shortcut)Check(label=="Active window","Missing window target.");
                else Check(label!=null && label.Split('\t')[0]=="SignFlowFormsFixture - text field - replace 4 characters",
                    "The helper did not identify the fixture selection.");
                Focused(form,field);
                Check(field.Text==initial && field.SelectedText=="Maya" && counter.Writes==0,"Selection changed before insertion.");
                string draft=field.Multiline ? "Kai\nFriday" : shortcut ? "Yes." : "Kai";
                if(redirect){
                    SaveAs(form,helper,draft);
                    Check(field.Text==initial && counter.Writes==0 && keys==0,"The original field changed during Save As.");
                    Console.WriteLine("Save As rejected. Neither field changed. Retrying only on a fresh capture.");
                    return;
                }
                helper.StandardInput.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(draft)));
                helper.StandardInput.Close();
                Check(await Task.Run(()=>helper.WaitForExit(6000)) && helper.ExitCode==0,"Insertion was not confirmed.");
                Focused(form,field);
                string newline=field is RichTextBox ? "\n" : "\r\n";
                Check(field.Text=="Hello "+draft.Replace("\n",newline)+"!","Unexpected replacement or surrounding text.");
                if(shortcut){
                    Check(pastes==1,"Expected one Ctrl+V.");
                    Check(Clipboard.GetText()=="previous clipboard","Original clipboard was lost.");
                }else Check(counter.Writes==1 && keys==0,"Expected exactly one native replacement and no keyboard events.");
                Check(field.CanUndo,"Expected an undoable replacement.");
                field.Undo();
                Check(field.Text==initial,"Undo did not restore the original text.");
                Console.WriteLine("Verified one focused replacement and Undo in "+field.Name+".");
            } finally {
                counter.ReleaseHandle();
                if(!helper.HasExited)helper.Kill();
            }
        }
    }

    [STAThread] static int Main(string[] args) {
        if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted")return 1;
        // Framework constructs a StreamWriter on process startup. Setting
        // its encoding before launch keeps its BOM out of the Base64 line.
        Console.InputEncoding=Encoding.ASCII;
        int result=1;
        using(var form=new Form {Text="SignFlow test draft",Width=540,Height=370,TopMost=true}) {
            var fields=new TextBoxBase[]{
                new TextBox {Name="SingleLineTextBox"},
                new TextBox {Name="MultilineTextBox",Multiline=true},
                new RichTextBox {Name="RichTextBox",Multiline=true,DetectUrls=false}
            };
            for(int i=0;i<fields.Length;i++){
                var field=fields[i];
                field.WordWrap=false;
                field.MaxLength=4096;
                field.AccessibleName="Message body";
                field.SetBounds(15,15+i*100,460,75);
                form.Controls.Add(field);
            }
            form.Shown+=async (sender,e)=>{
                try{
                    form.Activate();
                    await Exercise(form,fields[0],args,true);
                    foreach(var field in fields){
                        Console.WriteLine("Testing "+field.Name);
                        await Exercise(form,field,args);
                    }
                    await Exercise(form,fields[1],args,false,true);
                    foreach(var field in fields)await Exercise(form,field,args,shortcut:true);
                    result=0;
                }catch(Exception error){
                    Console.Error.WriteLine(error.Message);
                }finally{form.Close();}
            };
            Application.Run(form);
        }
        return result;
    }
}
