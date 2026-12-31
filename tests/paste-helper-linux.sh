#!/usr/bin/env bash
# Run the actual managed executable and stdin protocol against simulated
# desktop calls. No access to the host clipboard, keyboard or user session.
set -euo pipefail
dotnet=$1
helper=$2
work=$(mktemp -d "$3/paste.XXXXXXXX")
cp "$helper" "$work/SignFlowTarget.exe"
printf '%s\n' '{"runtimeOptions":{"tfm":"net8.0","framework":{"name":"Microsoft.NETCore.App","version":"8.0.12"}}}' > "$work/SignFlowTarget.runtimeconfig.json"
cc -std=c11 -shared -fPIC -o "$work/user32.dll.so" tests/paste-win32.c
cp "$work/user32.dll.so" "$work/kernel32.dll.so"
for scenario in close copy busy partial; do
    status=0
    # UTF-8 "Yes." in the desktop's base64 line protocol.
    PASTE_CASE="$scenario" "$dotnet" "$work/SignFlowTarget.exe" 55 --paste \
        >"$work/label" 2>"$work/keys" <<<WWVzLg== || status=$?
    expected=paste
    code=0
    if [[ $scenario == busy ]]; then expected=typed; fi
    if [[ $scenario == partial ]]; then code=1; fi
    if [[ $status != "$code" || $(cat "$work/label") != 'Active window' || $(cat "$work/keys") != "$expected" ]]; then
        echo "Windows paste helper failed simulated $scenario (exit $status)." >&2
        cat "$work/keys" >&2
        exit 1
    fi
done
echo "Packaged paste helper passed simulated clipboard close, newer copy, busy clipboard and partial dispatch."
