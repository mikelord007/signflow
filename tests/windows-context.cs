// Disposable native text editor. Only the isolated CI runner may launch it.
using System;
using System.Windows.Forms;
class ContextEditor {
    [STAThread] static void Main(){
        if(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
           Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true")return;
        var app=new Form{Text="SignFlow Composer Fixture",Width=680,Height=200};
        var reply=new TextBox{Multiline=true,Dock=DockStyle.Fill,AccessibleName="Reply"};
        int changes=0;
        reply.TextChanged+=delegate{Console.WriteLine(++changes==1 && reply.Text=="I can do Thursday at 3 PM. Could we meet online."?"wrong punctuation":
            changes==1 && reply.Text=="I can do Thursday at 3 PM. Could we meet online?"?"exact":"unexpected");};
        app.Controls.Add(reply);
        app.Shown+=delegate{app.Activate();reply.Focus();Console.WriteLine("ready");};
        Application.Run(app);
    }
}
