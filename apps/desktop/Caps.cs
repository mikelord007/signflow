using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

internal sealed class CapsGesture {
    private bool down;
    private long pressed = -1;
    private long released = -1;
    private long cooldown;
    private long lastPoll;

    internal CapsGesture(bool initiallyDown) {
        // Ignore a key already held when the process starts.
        down = initiallyDown;
    }

    internal bool Poll(short state, long ms) {
        bool isDown = state < 0;
        // A press and release can both fit between polls. The Windows low
        // bit is a best-effort hint that another process may consume. Only
        // use it between two nearby up samples, never alongside a down
        // edge, repeat, held-key release or long scheduling pause.
        if (!down && !isDown && (state & 1) != 0 && ms-lastPoll <= 60)
            Sample(true, ms);
        lastPoll = ms;
        return Sample(isDown, ms);
    }

    internal bool Sample(bool isDown, long ms) {
        if (down == isDown) return false;
        down = isDown;
        if (down) {
            pressed = ms < cooldown ? -1 : ms;
            if (released >= 0 && (ms - released < 25 || ms - released > 350)) released = -1;
            return false;
        }
        if (pressed < 0 || ms - pressed > 250) {
            released = -1;
            return false;
        }
        if (released < 0) {
            released = ms;
            return false;
        }
        released = -1;
        cooldown = ms + 450;
        return true;
    }
}

internal static class SignFlowCaps {
    private const int VK_CAPITAL = 0x14;
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);

    public static int Main(string[] args) {
        int pid;
        if (args.Length != 1 || !Int32.TryParse(args[0], out pid) || pid <= 0) return 1;
        try {
            bool created;
            // The installed app and local profile share one gesture owner.
            using (var mutex = new Mutex(true, @"Local\SignFlow.DoubleCapsLock", out created))
            using (var owner = Process.GetProcessById(pid)) {
                if (!created || owner.HasExited) return 2;
                // Drain any stale press hint before watching new taps.
                var gesture = new CapsGesture(GetAsyncKeyState(VK_CAPITAL) < 0);
                var clock = Stopwatch.StartNew();
                Console.WriteLine("ready");
                while (!owner.WaitForExit(12)) {
                    if (gesture.Poll(GetAsyncKeyState(VK_CAPITAL), clock.ElapsedMilliseconds)) Console.WriteLine("tap");
                }
            }
            return 0;
        } catch (IOException) { return 3; }
          catch (ArgumentException) { return 4; }
          catch (UnauthorizedAccessException) { return 5; }
          catch (System.ComponentModel.Win32Exception) { return 6; }
    }
}
