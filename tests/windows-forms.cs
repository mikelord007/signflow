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
    static async Task Exercise(Form form,TextBoxBase field,string[] args) {
        const string initial="Hello Maya!";
        field.Text=initial;
        Check(field.Focus(),"Could not focus the fixture.");
        field.Select(6,4);
        await Task.Delay(200);
        Focused(form,field);
        Check(field.SelectedText=="Maya","Incorrect initial selection.");
        var counter=new WriteCounter();
        counter.AssignHandle(field.Handle);
        int keys=0;
        field.KeyDown+=(s,e)=>keys++;
        using(var helper=Process.Start(new ProcessStartInfo(args[0],args[1]) {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true
        })) {
            try {
                var line=helper.StandardOutput.ReadLineAsync();
                Check(await Task.WhenAny(line,Task.Delay(15000))==line,"Field capture timed out.");
                string label=await line;
                Check(label!=null && label.Split('\t')[0]=="SignFlowFormsFixture - text field - replace 4 characters",
                    "The helper did not identify the fixture selection.");
                Focused(form,field);
                Check(field.Text==initial && field.SelectedText=="Maya" && counter.Writes==0,"Selection changed before insertion.");
                string draft=field.Multiline ? "Kai\nFriday" : "Kai";
                helper.StandardInput.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(draft)));
                helper.StandardInput.Close();
                Check(await Task.Run(()=>helper.WaitForExit(6000)) && helper.ExitCode==0,"Insertion was not confirmed.");
                Focused(form,field);
                string newline=field is RichTextBox ? "\n" : "\r\n";
                Check(field.Text=="Hello "+draft.Replace("\n",newline)+"!","Unexpected replacement or surrounding text.");
                Check(counter.Writes==1 && keys==0,"Expected exactly one native replacement and no keyboard events.");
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
                    foreach(var field in fields){
                        Console.WriteLine("Testing "+field.Name);
                        await Exercise(form,field,args);
                    }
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
