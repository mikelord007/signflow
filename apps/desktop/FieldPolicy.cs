using System;
using System.Text;
using System.Text.RegularExpressions;

// Keep source selections and writable targets under the same field policy.
internal static class FieldPolicy {
    internal static bool Sensitive(string label) {
        label=Regex.Replace(label.Normalize(NormalizationForm.FormKC), @"[&\p{Cf}]", "");
        label=Regex.Replace(label, @"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|_", " ");
        return Regex.IsMatch(label, @"pass(word|code|phrase)?|credential|secret|account|auth|security|payment|card|billing|cv[vc]|one.?time|debit|routing|bank|verification|social.?security|\b(pin|otp|ssn|cc|csc)\b|token", RegexOptions.IgnoreCase);
    }
    internal static bool Recipient(string hint, bool identifier=false) {
        if (String.IsNullOrEmpty(hint)) return false;
        // Each UIA property is a separate hint. Normalize Windows mnemonics,
        // identifiers such as txtBccField and ALL_CAPS names before matching.
        string s=Regex.Replace(hint.Normalize(NormalizationForm.FormKC), @"[&\p{Cf}]", "");
        s=Regex.Replace(s, @"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ");
        s=Regex.Replace(s, @"[^\p{L}]+", " ").Trim().ToLowerInvariant();
        const string prefix=@"(?:txt|edit|mail|email|address|input)";
        const string suffix=@"(?:address(?:es)?|field|box|input|edit|line|header|label|picker|text(?:box)?|entry|control)";
        return (identifier && Regex.IsMatch(s, @"\bto\b")) ||
            Regex.IsMatch(s, @"^(?:to|send to)\b|\b(?:b?cc|recipients?|addressees?|(?:blind )?carbon copy|blind copy|e ?mail address(?:es)?)\b|^(?:e ?mail|mailbox)$") ||
            Regex.IsMatch(s, @"\bto(?:$| ?"+suffix+@"\b)") ||
            Regex.IsMatch(s, @"\b"+prefix+@"(?:to|b?cc|recipients?)"+suffix+@"?\b") ||
            Regex.IsMatch(s, @"\b(?:b?cc|recipients?)"+suffix+@"\b");
    }
    internal static bool ProtectedField(string title,string name,string id,string label,string labelId) {
        return Sensitive(title+" "+name+" "+id+" "+label+" "+labelId) ||
            Recipient(name) || Recipient(id,true) || Recipient(label) || Recipient(labelId,true);
    }
}
