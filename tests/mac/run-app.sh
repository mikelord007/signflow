#!/bin/bash
set -euo pipefail
[[ "$RUNNER_ENVIRONMENT" == github-hosted && "$GITHUB_ACTIONS" == true && "$(uname)" == Darwin ]]
arch=$(node -p process.arch)
version=$(node -p 'require("./package.json").version')
app="release/mac-$arch/SignFlow.app"
evidence="$PWD/release/mac-evidence-$arch"
mkdir -p "$HOME/Applications" "$evidence"
work="$(mktemp -d)"
install="$(mktemp -d "$HOME/Applications/SignFlow-XXXXXXXX")"
pid=
cleanup(){
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  rm -rf "$work" "$install"
}
trap cleanup EXIT
flags=(--mute-audio --disable-background-networking '--host-resolver-rules=MAP * ~NOTFOUND' --use-fake-device-for-media-stream)
# package-mac places the verified, extracted archive here. Check the actual
# renderer against this commit's build before launching that exact payload.
(cd release && shasum -a 256 -c "SignFlow-$version-mac-$arch.zip.sha256")
ditto "$app" "$install/SignFlow.app"
codesign --verify --deep --strict "$install/SignFlow.app"
for part in app.js style.css index.html framing.js hands.js vision_wasm_internal.js vision_wasm_internal.wasm hand_landmarker.task; do
  cmp "dist/desktop/$part" "$install/SignFlow.app/Contents/Resources/app/$part"
done
{
  echo "SignFlow $version $arch $GITHUB_SHA"
  cat "release/SignFlow-$version-mac-$arch.zip.sha256"
  shasum -a 256 dist/desktop/{index.html,app.js,style.css,framing.js,hands.js,vision_wasm_internal.js,vision_wasm_internal.wasm,hand_landmarker.task}
  echo "installed-* = window of the unmodified archive launched via Launch Services, if screen capture allowed"
  echo "fixture-* = separate re-signed bundle with a simulated camera, transcription and assistant"
} | tee "$evidence/build.txt"
mkdir "$work/clean" "$work/test"
xcrun swiftc -parse-as-library tests/mac/Launch.swift -o "$work/Launch"
"$work/Launch" "$install/SignFlow.app" "$work/clean" "$evidence/installed-first.png" "$version"
xcrun swiftc -parse-as-library tests/mac/Draft.swift -o "$work/test/ExampleDraft"
ditto "$app" "$work/SignFlow.app"
cp tests/mac/smoke.cjs "$work/SignFlow.app/Contents/Resources/app/start.cjs"
codesign --force --sign - --timestamp=none "$work/SignFlow.app"
"$work/SignFlow.app/Contents/MacOS/SignFlow" --user-data-dir="$work/test" --allow-loopback-in-peer-connection --disable-features=WebRtcHideLocalIpsWithMdns --autoplay-policy=no-user-gesture-required "${flags[@]}" &
pid=$!
for n in {1..105}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
if [[ -f "$work/test/result.txt" ]]; then cat "$work/test/result.txt"; fi
cp "$work/test"/fixture-*.png "$evidence/"
grep -q '^PASS ' "$work/test/result.txt"
wait "$pid"
pid=
# The disposable fixture completed the tour and changed real preferences.
"$work/Launch" "$install/SignFlow.app" "$work/test" "$evidence/installed-returning.png" "$version"
codesign --verify --deep --strict "$install/SignFlow.app"
codesign --verify --deep --strict "$app"
