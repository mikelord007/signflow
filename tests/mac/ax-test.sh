#!/bin/bash
# Offline only. Never prompt for Accessibility or modify the privacy database.
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export MACOSX_DEPLOYMENT_TARGET=13.0
xcrun swiftc -parse-as-library -D AX_TEST apps/desktop/mac/SignFlowAX.swift tests/mac/AXTests.swift -o "$work/AXTests"
"$work/AXTests"

xcrun swiftc -parse-as-library -D AX_LIBRARY apps/desktop/mac/SignFlowAX.swift tests/mac/PasteTests.swift -o "$work/PasteTests"
"$work/PasteTests"

# Exercise the production entry point without opening an external window.
if [[ -x dist/mac/SignFlowAX ]]; then
  node <<'NODE'
const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const {once} = require('node:events')
const helper = 'dist/mac/SignFlowAX'
function probe(args) {
  const result = spawnSync(helper, args, {encoding: 'utf8', timeout: 3000})
  assert.ifError(result.error)
  assert.equal(result.stdout, '')
  return result.status
}
const permission = probe(['--trusted'])
assert.ok([0,2].includes(permission))
assert.equal(probe(['0', '--context']), permission || 1)
if (permission === 2) {
  assert.equal(probe([String(process.pid)]), 2)
  assert.equal(probe([String(process.pid), '--paste']), 2)
  assert.equal(probe([String(process.pid), 'selection', '-', '0,0,1,1', 'auto', '-']), 2)
  console.log('PASS denied AX access returns no destination or source')
}
;(async () => {
  const child = spawn(helper,['--caps'],{stdio:['ignore','pipe','ignore']})
  const timer = setTimeout(()=>child.kill(),3000)
  try {
    let data = ''
    for await (const bytes of child.stdout) {
      data += bytes
      if (data.includes('\n')) break
    }
    assert.equal(data,'ready\n')
    console.log('PASS Caps watcher starts independently of AX permission')
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && !child.signalCode) {
      const exit = once(child,'exit')
      child.kill()
      await exit
    }
  }
})().catch(error=>{console.error(error);process.exitCode=1})
NODE
fi
