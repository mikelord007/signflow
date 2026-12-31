#!/bin/bash
# Offline only. Never prompt for Accessibility or modify the privacy database.
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export MACOSX_DEPLOYMENT_TARGET=13.0
xcrun swiftc -parse-as-library -D AX_TEST apps/desktop/mac/SignFlowAX.swift tests/mac/AXTests.swift -o "$work/AXTests"
"$work/AXTests"
