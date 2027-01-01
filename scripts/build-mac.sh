#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export MACOSX_DEPLOYMENT_TARGET=13.0
npm run build
mkdir -p dist/mac
swift=(xcrun swiftc -O -parse-as-library -target "$(uname -m)-apple-macosx13.0" apps/desktop/mac/SignFlowAX.swift)
"${swift[@]}" -o dist/mac/SignFlowAX
for name in SignFlowLocate SignFlowVision SignFlowNova; do
  "${swift[@]}" -D AX_LIBRARY "apps/desktop/mac/$name.swift" -o "dist/mac/$name"
done
# Run the private Dock binding checks without opening apps or asking for permissions.
sed '/^@main @MainActor struct SignFlowNova/,$d' apps/desktop/mac/SignFlowNova.swift > dist/mac/DockTests.swift
cat tests/mac/DockTests.swift >> dist/mac/DockTests.swift
xcrun swiftc -parse-as-library -D AX_LIBRARY apps/desktop/mac/SignFlowAX.swift dist/mac/DockTests.swift -o dist/mac/DockTests
dist/mac/DockTests
node --test tests/mac/package.test.mjs tests/nova-dock.test.mjs
node scripts/package-mac.mjs
