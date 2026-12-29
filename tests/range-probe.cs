// Read-only probe on the hosted synthetic field. Report only dimensions.
using System;
using UIA;
class Probe {
    [MTAThread] static void Main() {
        if (Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted")return;
        var client = (IUIAutomation)new CUIAutomation();
        var edit = client.GetFocusedElement();
        Console.WriteLine("Native UIA focus={0}, role={1}", edit.CurrentHasKeyboardFocus,edit.CurrentControlType);
        if(edit.CurrentIsPassword!=0 || edit.CurrentControlType!=50004)return;
        var text=(IUIAutomationTextPattern)edit.GetCurrentPattern(10014);
        if(text==null)return;
        var selection=text.GetSelection().GetElement(0);
        var left=text.DocumentRange;
        left.MoveEndpointByRange(TextPatternRangeEndpoint.TextPatternRangeEndpoint_End,selection,TextPatternRangeEndpoint.TextPatternRangeEndpoint_Start);
        Console.WriteLine("Native UIA prefix={0}, selection={1}, full={2}",left.GetText(-1).Length,selection.GetText(-1).Length,text.DocumentRange.GetText(-1).Length);
    }
}
