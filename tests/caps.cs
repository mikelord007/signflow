using System;
using System.Diagnostics;
using System.Threading;

internal static class CapsTests {
    // Timestamps alternate key-down and key-up. No simulated input is sent to Windows.
    static void Check(int expected, params long[] edges) {
        var gesture = new CapsGesture(false);
        int count = 0;
        for (int i = 0; i < edges.Length; ++i) {
            bool down = i % 2 == 0;
            if (gesture.Sample(down, edges[i])) {
                if (down) throw new Exception("Gesture fired before release");
                count++;
            }
            if (gesture.Sample(down, edges[i] + 1)) throw new Exception("Key repeat fired");
        }
        if (count != expected) throw new Exception("Wrong count for " + String.Join(",", edges));
    }

    // Each synthetic Windows state is sampled 15 ms after the last one.
    // Test both the normal high bit and a short tap missed between polls.
    static void Poll(int expected, params short[] states) {
        var gesture = new CapsGesture(false);
        int count = 0;
        for (int i=0; i<states.Length; i++) {
            if (gesture.Poll(states[i], (i+1)*15)) count++;
        }
        if (count!=expected) throw new Exception("Wrong count for polled states");
    }

    public static int Main() {
        const short up=0, brief=1, down=Int16.MinValue, pressed=Int16.MinValue+1;
        Poll(1, brief,up,up,brief);
        Poll(1, brief,up,pressed,down,up);
        Poll(1, down,up,up,brief);
        Poll(1, pressed,pressed,down,up,up,pressed,up);
        Poll(0, pressed,down,pressed,brief);
        Poll(0, brief,brief);
        Poll(1, brief,up,brief,up,brief,up,brief);
        var delayed=new CapsGesture(false);
        if (delayed.Poll(brief,15) || delayed.Poll(brief,200))
            throw new Exception("Stale hint after process suspension");
        var startup=new CapsGesture(true);
        if (startup.Poll(brief,15) || startup.Poll(up,30) || startup.Poll(brief,45))
            throw new Exception("Startup key release counted as a tap");
        Check(0, 100, 140);
        Check(1, 10, 65, 130, 210);
        Check(0, 10, 50, 440, 500);
        Check(0, 10, 310, 365, 420);
        Check(0, 10, 80, 150, 520);
        Check(0, 10, 50, 55, 98);
        Check(1, 10, 55, 120, 165, 210, 260, 340, 390);
        Check(2, 10, 55, 120, 165, 800, 850, 900, 950);
        var held = new CapsGesture(true);
        if (held.Sample(false, 5) || held.Sample(true, 80) || held.Sample(false, 140))
            throw new Exception("Held key at startup counted as a tap");
        using (var owner = new Mutex(false, @"Local\SignFlow.DoubleCapsLock")) {
            if (SignFlowCaps.Main(new string[] { Process.GetCurrentProcess().Id.ToString() }) != 2)
                throw new Exception("Duplicate profile should not activate");
        }
        Console.WriteLine("Caps Lock timing, short taps, hold, repeat, startup and duplicate-owner checks passed.");
        return 0;
    }
}
