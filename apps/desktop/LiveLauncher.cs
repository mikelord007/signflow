// Local developer install only. The setup script compiles in absolute Node and
// source-checkout locations through the generated LocalPaths class. No keys.
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using System.Reflection;

[assembly:AssemblyTitle("SignFlow Live")]
[assembly:AssemblyProduct("SignFlow Live")]
[assembly:AssemblyVersion("0.3.0.0")]

internal static class LiveLauncher {
    static int Fail(string message) {
        MessageBox.Show(message, "SignFlow Live", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        return 1;
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            string baseDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "SignFlow Live", "0.3.0");
            if (args.Length != 0 || !String.Equals(baseDir, Path.GetDirectoryName(Application.ExecutablePath),
                    StringComparison.OrdinalIgnoreCase) || !File.Exists(Path.Combine(baseDir,"SignFlow.exe")))
                return Fail("Open SignFlow Live from the Start menu. If the problem continues, reinstall the local preview.");
            if (!Path.IsPathRooted(LocalPaths.Node) || !File.Exists(LocalPaths.Node) ||
                !Path.IsPathRooted(LocalPaths.Broker) || !File.Exists(LocalPaths.Broker))
                return Fail("SignFlow Live needs the original project folder and Node.js installation. Restore them or reinstall the local preview.");
            var info = new ProcessStartInfo {
                FileName=LocalPaths.Node,
                Arguments="\""+LocalPaths.Broker+"\" --live --side-by-side",
                WorkingDirectory=Path.GetDirectoryName(LocalPaths.Broker),
                UseShellExecute=false, CreateNoWindow=true, WindowStyle=ProcessWindowStyle.Hidden,
                RedirectStandardOutput=true, RedirectStandardError=true, RedirectStandardInput=true
            };
            info.EnvironmentVariables.Clear();
            foreach(string name in new[]{"SystemRoot","SystemDrive","windir","TEMP","TMP","ProgramData",
                "ProgramFiles","ProgramFiles(x86)","CommonProgramFiles","PROCESSOR_ARCHITECTURE","OS","NUMBER_OF_PROCESSORS"}) {
                string value=Environment.GetEnvironmentVariable(name);
                if (!String.IsNullOrEmpty(value)) info.EnvironmentVariables[name]=value;
            }
            info.EnvironmentVariables["APPDATA"]=Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            info.EnvironmentVariables["LOCALAPPDATA"]=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            info.EnvironmentVariables["USERPROFILE"]=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            using (var child = new Process {StartInfo=info}) {
                if (!child.Start()) return Fail("The local session could not start. Try opening SignFlow Live again.");
                // Never persist child output or display raw exception messages.
                child.BeginOutputReadLine();
                child.BeginErrorReadLine();
                child.StandardInput.Close();
                child.WaitForExit();
                switch (child.ExitCode) {
                    case 0: return 0;
                    case 10: return Fail("The project is missing its server key. Configure the local broker before starting a take.");
                    case 11: return Fail("Live access needs a confirmed spending limit on the provider account.");
                    case 12: return Fail("Live access needs a positive take allowance in the project settings.");
                    case 13: return Fail("The local broker requires a persistent usage ledger.");
                    case 14: return Fail("The local preview is incomplete. Reinstall SignFlow Live.");
                    default: return Fail("SignFlow Live stopped unexpectedly. Quit its tray window and reopen it. You can still use the separate offline app.");
                }
            }
        } catch {
            return Fail("SignFlow Live could not open the local session. Check that Node.js and the original project are still available.");
        }
    }
}
