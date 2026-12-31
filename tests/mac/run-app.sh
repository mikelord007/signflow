#!/bin/bash
set -euo pipefail
[[ "$RUNNER_ENVIRONMENT" == github-hosted && "$GITHUB_ACTIONS" == true && "$(uname)" == Darwin ]]
app="release/mac-$(node -p process.arch)/SignFlow.app"
work="$(mktemp -d)"
pid=
cleanup(){
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
flags=(--disable-background-networking '--host-resolver-rules=MAP * ~NOTFOUND' --use-fake-device-for-media-stream)
# Start the verified, unmodified bundle from the delivery archive first.
mkdir "$work/clean" "$work/test"
"$app/Contents/MacOS/SignFlow" --user-data-dir="$work/clean" "${flags[@]}" &
pid=$!
sleep 6
kill -0 "$pid"
pgrep -P "$pid" -f 'type=renderer' >/dev/null
kill "$pid"
wait "$pid" || true
pid=
echo "PASS fresh unmodified bundle starts with a renderer"
xcrun swiftc -parse-as-library tests/mac/Draft.swift -o "$work/test/ExampleDraft"
ditto "$app" "$work/SignFlow.app"
cp tests/mac/smoke.cjs "$work/SignFlow.app/Contents/Resources/app/start.cjs"
codesign --force --sign - --timestamp=none "$work/SignFlow.app"
"$work/SignFlow.app/Contents/MacOS/SignFlow" --user-data-dir="$work/test" --allow-loopback-in-peer-connection --disable-features=WebRtcHideLocalIpsWithMdns --autoplay-policy=no-user-gesture-required "${flags[@]}" &
pid=$!
for n in {1..80}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
if [[ -f "$work/test/result.txt" ]]; then cat "$work/test/result.txt"; fi
grep -q '^PASS ' "$work/test/result.txt"
wait "$pid"
pid=
codesign --verify --deep --strict "$app"
