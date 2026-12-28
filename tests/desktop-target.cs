using System;
using System.Windows.Forms;
using System.Windows.Automation;

internal static class DesktopTargetTests {
    static void Check(bool result) {
        if (!result) throw new InvalidOperationException("Native guard failed.");
    }
    [STAThread]
    static void Main() {
        Check(Target.Replacement("ABC",1,2,"Thursday",false,25)=="AThursdayC");
        Check(Target.Replacement("ABC",1,1,"Thursday",false,25)=="AThursdayBC");
        Check(Target.Replacement("ABC",1,1,"Thursday",false,7)==null);
        Check(Target.Replacement("ABC",1,1,"X\r\nY",false,25)==null);
        Check(Target.Replacement("ABC",1,1,"X\r\nY",true,25)=="AX\r\nYBC");
        Check(Target.Replacement("ABC",1,5,"X",true,25)==null);
        Check(Target.Replacement("ABC",1,1,"X\0Y",true,25)==null);
        Check(!Target.Sensitive("Workshop invitation - reply"));
        foreach (var s in new [] {"Security code","credit card","Secret","PIN","password","OTP","Payment details"}) {
            Check(Target.Sensitive(s));
        }
        foreach (var hint in new [] {"To:", "&To", "To (required)", "Send to", "cc", "C&c:", "Bcc",
                "B\u200bcc", "Blind carbon copy", "Recipient", "Addressees", "ToField", "MailToEdit",
                "txtTo", "header_to_address", "inputCC", "BccRecipients", "rowBCCTextBox2", "form.cc",
                "txtto", "toaddress", "ccinput", "mailbcc", "txtRecipientEntry", "\uff34\uff4f:"}) {
            Check(Target.ProtectedField("New message",hint,"field",null,null));
            Check(Target.ProtectedField("New message","Edit",hint,null,null));
            Check(Target.ProtectedField("New message","Edit","field",hint,"label"));
            Check(Target.ProtectedField("New message","Edit","field","label",hint));
        }
        foreach (var hint in new [] {"Reply to Maya", "Message body", "Notes", "Workshop invitation",
                "editedText", "Tomorrow", "topic", "Toolbox", "Accessibility", "BodyTextBox"}) {
            Check(!Target.ProtectedField("Reply to Maya",hint,"bodyText","Message","bodyLabel"));
        }
        Check(!Target.ProtectedField("Invitation",null,null,null,null));
        Check(Target.ProtectedField("Compose","Edit","header_to_people",null,null));
        Check(Target.ProtectedField("Compose","Edit","field","Label","mailToPlaceholder"));
        Check(Target.ProtectedField("Invitation","Edit","field","Verification code","label"));
        Check(Target.Placement(System.Windows.Rect.Empty)=="");
        Check(Target.Placement(new System.Windows.Rect(0,0,0,32))=="");
        Check(Target.Placement(new System.Windows.Rect(0,0,Double.PositiveInfinity,32))=="");
        Check(Target.Placement(new System.Windows.Rect(-846.5,8.1,500.75,33.2))=="\t-847,8,502,34");
        long elapsed=0;
        Check(Target.WaitForFocus(()=>elapsed<375 ? Target.Restore.Waiting : Target.Restore.Ready,
            ()=>elapsed,ms=>elapsed+=ms));
        Check(elapsed==375);
        elapsed=0;
        Check(!Target.WaitForFocus(()=>Target.Restore.Waiting,()=>elapsed,ms=>elapsed+=ms));
        Check(elapsed==500);
        elapsed=0;
        Check(!Target.WaitForFocus(()=>elapsed<75 ? Target.Restore.Waiting : Target.Restore.Changed,
            ()=>elapsed,ms=>elapsed+=ms));
        Check(elapsed==75);
        Check(Target.SupportedRole(ControlType.Edit,0));
        Check(Target.SupportedRole(ControlType.Document,4));
        Check(!Target.SupportedRole(ControlType.Document,0));
        Check(!Target.SupportedRole(ControlType.Pane,4));
        using (var box=new TextBox {Multiline=true}) {
            Check(Target.MultilineText(box.Handle)=="");
            box.Text="Reply\r\nThursday \u2014 \ud83d\udc4b";
            Check(Target.MultilineText(box.Handle)==box.Text);
            box.Text=new string('X',30001);
            Check(Target.MultilineText(box.Handle)==null);
        }
        // Never show a window or query an external application. Exercise the
        // same native edit messages against our own isolated Windows control.
        using (var field=new TextBox()) {
            field.Text="ABC";
            field.MaxLength=100;
            var handle=field.Handle;
            field.Select(1,1);
            Check(Target.Message(handle,Target.GETSEL,null)==0x00020001);
            Check(Target.Message(handle,Target.GETLIMITTEXT,null)==100);
            int keys=0;
            field.KeyDown+=(sender,eventArgs)=>keys++;
            Target.Message(handle,Target.REPLACESEL,"Thursday");
            Check(field.Text=="AThursdayC" && keys==0);
            field.Undo();
            Check(field.Text=="ABC");
        }
        Console.WriteLine("Windows field guards, placement, bounded focus wait and hidden Edit replacement passed.");
    }
}
