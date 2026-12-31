using System;
using System.Windows.Forms;
using System.Windows.Automation;

internal static class DesktopTargetTests {
    static void Check(bool result, [System.Runtime.CompilerServices.CallerLineNumber] int line=0) {
        if (!result) throw new InvalidOperationException("Native guard failed at line "+line);
    }
    // Count the actual write message. A hidden control need not emit
    // reflected TextChanged notifications to its managed parent.
    sealed class TestEdit : TextBox {
        internal int writes;
        protected override void WndProc(ref Message m) {
            if (m.Msg==Target.REPLACESEL) writes++;
            base.WndProc(ref m);
        }
    }
    [STAThread]
    static void Main() {
        PasteTests.Run();
        Check(Target.InputSize==(IntPtr.Size==8 ? 40 : 28));
        Check(Target.Printable("Zo\u00eb \ud83d\udc4b"));
        foreach(string blocked in new[]{"\r","\n","\t","A\u001b","abc\u2028","a\u2029","A\b","\0"})
            Check(!Target.Printable(blocked));
        Check(Target.Replacement("ABC",1,2,"Thursday",false,25)=="AThursdayC");
        Check(Target.Replacement("ABC",1,1,"Thursday",false,25)=="AThursdayBC");
        Check(Target.Replacement("ABC",1,1,"Thursday",false,7)==null);
        Check(Target.Replacement("ABC",1,1,"X\r\nY",false,25)==null);
        Check(Target.Replacement("ABC",1,1,"X\r\nY",true,25)=="AX\r\nYBC");
        Check(Target.Replacement("ABC",1,5,"X",true,25)==null);
        Check(Target.Replacement("ABC",1,1,"X\0Y",true,25)==null);
        Check(Target.Replacement("A\ud83d\udc4bB",2,2,"X",false,25)==null);
        Check(Target.Replacement("A\r\nB",1,2,"X",true,25)==null);
        foreach (var marker in new [] {"\uFFFC","\u200B","\r","\n","\r\n"}) Check(Target.EmptyMarker(marker));
        foreach (var actual in new [] {"A","A\n","\uFFFC!","placeholder","0",null}) Check(!Target.EmptyMarker(actual));
        Check(Target.EmptyPrompt("Ask anything","Ask anything\n",12,12));
        Check(Target.EmptyPrompt("Type a reply","Type a reply\n",12,12));
        Check(Target.EmptyPrompt("Ask anything","Ask anything\n",0,0));
        Check(!Target.EmptyPrompt("Ask anything","Ask anything\n",1,1));
        Check(!Target.EmptyPrompt("Ask anything","Ask anything\n",13,13));
        Check(!Target.EmptyPrompt("Ask anything","Ask anything\n",0,12));
        Check(!Target.EmptyPrompt("Ask anything","Ask anything\n",12,13));
        Check(!Target.EmptyPrompt("Ask anything","Ask anything!\n",12,12));
        Check(!Target.EmptyPrompt("Ask anything","Ask anything",12,12));
        foreach (var hint in new[]{"", " ", "To", "Cc", "Password", "PIN", "Account number", "A\nB", "A\uFFFC", new string('A',513)})
            Check(!Target.EmptyPrompt(hint,hint+"\n",hint.Length,hint.Length));
        Check(Target.Partition("Hello Maya!", "Hello Maya!", "Hello ","Maya","!"));
        Check(Target.Partition("A\ud83d\udc4bB", "A\ud83d\udc4bB", "A\ud83d\udc4b","","B"));
        Check(Target.Partition("", "", "","",""));
        Check(!Target.Partition("Hello!", "Hello!", "Hello","?","!"));
        Check(!Target.Partition("Hello!", "Hello!\r", "Hello","","!"));
        Check(!Target.Partition("A\uFFFCB", "A\uFFFCB", "A","\uFFFC","B"));
        Check(!Target.Partition("ABC", "ABC", null,"","ABC"));
        Check(Target.BrowserReplacement("Hello Maya!",6,10,"Kai")=="Hello Kai!");
        Check(Target.BrowserReplacement("Hello Maya!",6,10,"Robert")==null);
        Check(Target.BrowserReplacement("Hello",5,5," Maya")=="Hello Maya");
        Check(Target.BrowserReplacement("",0,0,"First")=="First");
        Check(Target.BrowserReplacement("Hello!",5,5," Maya")==null);
        Check(Target.BrowserReplacement("Hello",5,5,"\nMaya")==null);
        Check(Target.BrowserReplacement("Hello\nMaya",6,10,"Kai\nFriday")=="Hello\nKai\nFriday");
        foreach (var app in new [] {"chrome","msedge","Comet","CometBrowser","comet_browser","Perplexity Comet"}) {
            Check(Target.AddressBox(app,"OmniboxViewViews","LocationBarView",1,2,false));
            Check(Target.AddressBox(app,"OmniboxView","LocationBarView",3,5,false));
            Check(!Target.AddressBox(app,"OmniboxViewViews","LocationBarView",1,-1,false));
            Check(!Target.AddressBox(app,"OmniboxViewViews","LocationBarView",3,2,false));
            Check(!Target.AddressBox(app,"OmniboxViewViews","LocationBarView",1,2,true));
            Check(!Target.AddressBox(app,"OmniboxViewViews","SearchView",1,2,false));
            Check(!Target.AddressBox(app,"Textfield","LocationBarView",1,2,false));
        }
        Check(Target.AddressBox("comet","CometOmniboxViewViews","CometLocationBarView",2,3,false));
        Check(!Target.AddressBox("chrome","CometOmniboxViewViews","CometLocationBarView",2,3,false));
        foreach (var app in new [] {"electron","comet-helper","comet.exe","fake comet","comet\n"})
            Check(!Target.AddressBox(app,"OmniboxViewViews","LocationBarView",1,2,false));
        Check(Target.AddressReplacement("red fox",4,4,"little ")=="red little fox");
        Check(Target.AddressReplacement("red fox",0,7,"safe search")=="safe search");
        Check(Target.AddressReplacement("",0,0,"one\ntwo")==null);
        Check(Target.AddressReplacement("",0,0,"one\ttwo")==null);
        Check(Target.PreserveFocus(Target.Restore.Waiting,()=>false));
        Check(!Target.PreserveFocus(Target.Restore.Changed,()=>true));
        Check(!Target.PreserveFocus(Target.Restore.Ready,()=>false));
        Check(Target.PreserveFocus(Target.Restore.Ready,()=>true));
        Check(!FieldPolicy.Sensitive("Workshop invitation - reply"));
        foreach (var s in new [] {"Security code","credit card","Secret","PIN","password","OTP","Payment details","otpCode","userPIN","Pin_Code","C\u200bvv"}) {
            Check(FieldPolicy.Sensitive(s));
        }
        foreach (var hint in new [] {"To:", "&To", "To (required)", "Send to", "cc", "C&c:", "Bcc", "E-mail address","Email","emailAddress",
                "B\u200bcc", "Blind carbon copy", "Recipient", "Addressees", "ToField", "MailToEdit",
                "txtTo", "header_to_address", "inputCC", "BccRecipients", "rowBCCTextBox2", "form.cc",
                "txtto", "toaddress", "ccinput", "mailbcc", "txtRecipientEntry", "\uff34\uff4f:"}) {
            Check(FieldPolicy.ProtectedField("New message",hint,"field",null,null));
            Check(FieldPolicy.ProtectedField("New message","Edit",hint,null,null));
            Check(FieldPolicy.ProtectedField("New message","Edit","field",hint,"label"));
            Check(FieldPolicy.ProtectedField("New message","Edit","field","label",hint));
        }
        foreach (var hint in new [] {"Reply to Maya", "Message body", "Notes", "Workshop invitation",
                "editedText", "Tomorrow", "topic", "Toolbox", "Accessibility", "BodyTextBox"}) {
            Check(!FieldPolicy.ProtectedField("Reply to Maya",hint,"bodyText","Message","bodyLabel"));
        }
        Check(!FieldPolicy.ProtectedField("Invitation",null,null,null,null));
        Check(FieldPolicy.ProtectedField("Compose","Edit","header_to_people",null,null));
        Check(FieldPolicy.ProtectedField("Compose","Edit","field","Label","mailToPlaceholder"));
        Check(FieldPolicy.ProtectedField("Invitation","Edit","field","Verification code","label"));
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
        foreach (var cls in new [] {"RichEdit20W","RICHEDIT50W","RichEditD2DPT","RichEditD2D","WindowsForms10.RichEdit20W.app.0.test"})
            Check(Target.RichEdit(cls));
        foreach (var cls in new [] {"RichEdit","RichEdit20A","Edit","RichEdit50W.foo","FakeRichEditD2DPT","Chrome_RenderWidgetHostHWND"})
            Check(!Target.RichEdit(cls));
        Check(Target.Replacement(new string('A',29998),0,0,"B\r",true,32000,true)==null);
        Check(Target.Replacement(new string('A',29997),0,0,"B\r",true,32000,true)!=null);
        using (var box=new TestEdit {Multiline=true,WordWrap=false}) {
            Check(Target.MultilineText(box.Handle)=="");
            box.Text="Reply\r\nThursday \u2014 \ud83d\udc4b";
            Check(Target.MultilineText(box.Handle)==box.Text);
            box.MaxLength=200;
            box.Select(7,8);
            Check(Target.Message(box.Handle,Target.GETSEL,null)==0x000f0007);
            box.writes=0;
            Target.Message(box.Handle,Target.REPLACESEL,"Friday");
            Check(Target.MultilineText(box.Handle)=="Reply\r\nFriday \u2014 \ud83d\udc4b");
            Check(box.writes==1);
            box.Undo();
            Check(Target.MultilineText(box.Handle)=="Reply\r\nThursday \u2014 \ud83d\udc4b");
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
        using (var box=new RichTextBox()) {
            box.Text="Hello\r\nTom \ud83d\udc4b";
            box.MaxLength=200;
            box.Select(6,3);
            var handle=box.Handle;
            Check(Target.Message(handle,Target.GETPASSWORDCHAR,null)==0);
            var raw=Target.MultilineText(handle,true);
            Check(raw=="Hello\rTom \ud83d\udc4b");
            var selection=Target.Message(handle,Target.GETSEL,null);
            Check(selection==0x00090006);
            var expected=Target.Replacement(raw,(int)(selection&65535),(int)(selection>>16),"Maya\rThursday",true,
                Target.Message(handle,Target.GETLIMITTEXT,null),true);
            Check(expected=="Hello\rMaya\rThursday \ud83d\udc4b");
            int keys=0;
            box.KeyDown+=(sender,eventArgs)=>keys++;
            Target.Message(handle,Target.REPLACESEL,"Maya\rThursday");
            Check(Target.MultilineText(handle,true)==expected && keys==0);
            box.Undo();
            Check(Target.MultilineText(handle,true)==raw);
        }
        Console.WriteLine("Windows field and browser range guards, placement, bounded focus wait and hidden Edit and Rich Edit replacement passed.");
    }
}
