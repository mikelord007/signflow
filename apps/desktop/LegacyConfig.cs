// Read the previous launcher's embedded project path without loading any
// project code, opening its configuration or running the launcher.
using System;
using System.IO;
using System.Reflection;
using System.Text;

internal static class LegacyConfig {
    private const string Suffix = @"\apps\desktop\local-live.mjs";

    private static string ProjectRoot(string broker) {
        if (String.IsNullOrEmpty(broker) || !broker.EndsWith(Suffix, StringComparison.OrdinalIgnoreCase))
            return null;
        // IsPathRooted also accepts drive-relative, device and UNC paths.
        char drive = Char.ToUpperInvariant(broker[0]);
        if (drive < 'A' || drive > 'Z' || broker[1] != ':' || broker[2] != '\\') return null;
        foreach (string part in broker.Substring(3).Split('\\')) {
            if (part.Length == 0 || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                part.EndsWith(".") || part.EndsWith(" ") ||
                part.IndexOfAny(new char[] {'\u0085','\u2028','\u2029'}) >= 0) return null;
        }
        if (!String.Equals(Path.GetFullPath(broker), broker, StringComparison.OrdinalIgnoreCase)) return null;
        return broker.Substring(0, Math.Max(3, broker.Length - Suffix.Length));
    }

    private static int Main(string[] args) {
        if (args.Length != 0) return 1;
        try {
            string path = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,
                @"..\..\SignFlowLauncher.exe"));
            FileInfo file = new FileInfo(path);
            if (!file.Exists || (file.Attributes & FileAttributes.ReparsePoint) != 0 ||
                file.Length > 4 * 1024 * 1024) return 1;
            Assembly launcher = Assembly.ReflectionOnlyLoad(File.ReadAllBytes(path));
            if (launcher.GetName().Name != "SignFlowLauncher" ||
                launcher.ManifestModule.ScopeName != "SignFlowLauncher.exe" ||
                launcher.EntryPoint.DeclaringType.FullName != "LiveLauncher") return 1;
            bool product = false;
            foreach (CustomAttributeData attr in launcher.GetCustomAttributesData()) {
                if (attr.Constructor.DeclaringType == typeof(AssemblyProductAttribute) &&
                    (string)attr.ConstructorArguments[0].Value == "SignFlow") product = true;
            }
            if (!product) return 1;
            Type paths = launcher.ManifestModule.GetType("LocalPaths");
            FieldInfo broker = paths.GetField("Broker", BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.DeclaredOnly);
            if (!broker.IsLiteral || broker.FieldType != typeof(string)) return 1;
            string root = ProjectRoot(broker.GetRawConstantValue() as string);
            if (root == null) return 1;
            byte[] line = new UTF8Encoding(false, true).GetBytes(root + "\n");
            using (Stream output = Console.OpenStandardOutput()) output.Write(line, 0, line.Length);
            return 0;
        } catch {
            // No exceptions, paths or partial results on a malformed launcher.
            return 1;
        }
    }
}
