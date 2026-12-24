import {test} from 'node:test'
import assert from 'node:assert/strict'
import guard from '../apps/desktop/guard.cjs'

test('desktop shortcut accepts a narrow modifier and key grammar', () => {
  assert.equal(guard.shortcutName('control+shift+space'), 'Ctrl+Shift+Space')
  assert.equal(guard.shortcutName('alt + ctrl + f12'), 'Ctrl+Alt+F12')
  for (const key of ['a', 'Ctrl+a', 'ctrl+alt+delete', 'ctrl+ctrl+F1', 'Ctrl+Alt+F13', {}, null]) {
    assert.equal(guard.shortcutName(key), '')
  }
})

test('desktop insertion IPC accepts bounded plain text', () => {
  for (const text of ['a\nb', 'Hey, Maya!', '🟣', 'Ctrl+Enter']) assert(guard.safeText(text))
  for (const text of [null, 42, ' ', 'a'.repeat(16385), 'a\0b', '\u001b']) assert(!guard.safeText(text))
})
