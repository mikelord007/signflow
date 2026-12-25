'use strict'

const doubleCaps = 'Double Caps Lock'

function shortcutName(value) {
  if (typeof value !== 'string' || value.length > 34) return ''
  if (/^double\s+caps\s+lock$/i.test(value.trim())) return doubleCaps
  const parts = value.replace(/\s+/g, '').toUpperCase().split('+')
  const key = parts.pop()
  if (!/^(?:[A-Z0-9]|SPACE|F[1-9]|F1[0-2])$/.test(key)) return ''
  const mods = parts.map(m => m === 'CONTROL' ? 'CTRL' : m)
  if (!mods.includes('CTRL') || mods.length < 2 || new Set(mods).size !== mods.length ||
      !mods.every(m => ['CTRL','SHIFT','ALT'].includes(m))) return ''
  return ['Ctrl', mods.includes('SHIFT') && 'Shift', mods.includes('ALT') && 'Alt',
    key === 'SPACE' ? 'Space' : key].filter(Boolean).join('+')
}

function safeText(value) {
  return typeof value === 'string' && value.length <= 16384 && value.trim().length > 0 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
}

module.exports = {shortcutName, safeText, doubleCaps}
