// Disposable native text editor. Only the isolated CI runner may launch it.
using System;
using System.Windows.Forms;
class ContextEditor {
    [STAThread] static void Main(){
        if(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
           Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true")return;
        var app=new Form{Text="SignFlow Composer Fixture",Width=680,Height=200};
        var reply=new TextBox{Name="ReplyBody",Multiline=true,WordWrap=false,MaxLength=4096,
            Dock=DockStyle.Fill,AccessibleName="Message body"};
        int changes=0;
        reply.TextChanged+=delegate{Console.WriteLine(++changes==1 &&
            reply.Text=="I can do Thursday at 3 PM. Could we meet online?"?"exact":"unexpected");};
        app.Controls.Add(reply);
        app.Shown+=async delegate{
            app.Activate();
            reply.Focus();
            await System.Threading.Tasks.Task.Delay(200);
            Console.WriteLine(reply.Focused && app.Visible && reply.Visible ? "ready" : "unfocused");
        };
        Application.Run(app);
    }
}
