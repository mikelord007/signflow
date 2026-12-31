using System;
using System.Drawing;
using System.Linq;
using Source=SignFlowSource;

// Synthetic physical rectangles only. Never inspect the build host's screen.
internal static class SourceTests {
    static void Check(bool ok,[System.Runtime.CompilerServices.CallerLineNumber]int line=0){
        if(!ok)throw new InvalidOperationException("Source guard failed at line "+line);
    }
    static void Main(){
        var second=new Rectangle(-2400,-300,2400,1350); // 1600 x 900 at 150%
        var crop=Source.Crop(second,new[]{.25,.2,.5,.5});
        Check(crop==new Rectangle(-1800,-30,1200,675));
        Check(Source.Matches(second,new[]{-1200,375,2400,1350}));
        Check(!Source.Matches(second,new[]{-800,250,1600,900}));
        Check(!Source.Matches(second,new[]{1200,375,2400,1350}));
        foreach(var values in new[]{new[]{0,0,0,1.0},new[]{double.NaN,0,1,1},new[]{0,.9,1,.11}}){
            try{Source.Crop(second,values);Check(false);}catch(ArgumentException){}
        }
        var overlay=new Rectangle(-1680,-30,250,150);
        var password=new Rectangle(-1250,300,240,60);
        var pieces=Source.Visible(crop,new[]{second},new[]{overlay,password});
        Check(pieces.All(r=>crop.Contains(r)&&!r.IntersectsWith(overlay)&&!r.IntersectsWith(password)));
        Check(pieces.Sum(r=>r.Width*r.Height)==1200*675-250*150-240*60);
        Check(Source.Visible(second,new[]{second},new[]{second}).Length==0);
        Check(Source.Safe("Thursday at 3 PM"));
        foreach(var value in new[]{"","Password: example","code 4111 1111 1111 1111",
            "API key = example","\u202e reversed","\u200bPIN\u200b","Private key","Credential"})
            Check(!Source.Safe(value));
        var a=new Source.Line("bottom",new Rectangle(-2000,120,20,10));
        var b=new Source.Line("right",new Rectangle(-1000,20,20,10));
        var c=new Source.Line("left",new Rectangle(-2000,20,20,10));
        Check(Source.Ordered(new[]{a,b,c}).SequenceEqual(new[]{c,b,a}));
        Console.WriteLine("Windows source masking, physical display crop, scale, reading order and sensitive text checks passed.");
    }
}
