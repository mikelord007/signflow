#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export MACOSX_DEPLOYMENT_TARGET=13.0
npm run build
mkdir -p dist/mac
swift=(xcrun swiftc -O -parse-as-library -target "$(uname -m)-apple-macosx13.0" apps/desktop/mac/SignFlowAX.swift)
"${swift[@]}" -o dist/mac/SignFlowAX
for name in SignFlowLocate SignFlowVision; do
  "${swift[@]}" -D AX_LIBRARY "apps/desktop/mac/$name.swift" -o "dist/mac/$name"
done
bash tests/mac/ax-test.sh
dist/mac/SignFlowVision --self-test
node --test tests/mac/package.test.mjs
node scripts/package-mac.mjs
