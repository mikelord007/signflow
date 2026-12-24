using System;
using System.Windows.Forms;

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
        Console.WriteLine("Windows field guards and hidden Edit control replacement passed.");
    }
}
