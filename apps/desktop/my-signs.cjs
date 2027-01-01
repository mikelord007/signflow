'use strict'
// Personal signs stay in this user's application data on this computer.
// Only normalized landmark templates and their text are stored. Camera
// frames and recordings never reach this file, a log or the network.
const { readFileSync, writeFileSync, renameSync, mkdirSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const path = require('node:path')

const version = 1
const maxSigns = 500, maxExamples = 3, maxText = 200
const maxFrames = 64, minFrames = 5

function validTemplate(t) {
  return !!t && typeof t === 'object' && t.v === 1 && Number.isInteger(t.ms) && t.ms >= 200 && t.ms <= 20000 &&
    Object.keys(t).length === 3 && Array.isArray(t.frames) && t.frames.length >= minFrames && t.frames.length <= maxFrames &&
    t.frames.every(frame => Array.isArray(frame) && (frame.length === 1 || frame.length === 2) &&
      frame.every(hand => Array.isArray(hand) && hand.length === 42 &&
        hand.every(n => Number.isInteger(n) && n >= -30000 && n <= 30000)))
}
// Text is typed into other apps. Allow ordinary lines, never control codes.
function cleanText(value) {
  if (typeof value !== 'string') return ''
  const text = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  return text && text.length <= maxText && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(text) ? text : ''
}
const key = text => text.toLowerCase()
const validId = id => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)
function validSign(sign) {
  return !!sign && typeof sign === 'object' && validId(sign.id) && cleanText(sign.text) === sign.text &&
    Number.isSafeInteger(sign.updated) && Array.isArray(sign.examples) && sign.examples.length >= 1 &&
    sign.examples.length <= maxExamples && sign.examples.every(validTemplate)
}

function createSigns(dir, now = Date.now) {
  const file = path.join(dir, 'my-signs.json')
  let state
  function load() {
    if (state) return state
    state = { enabled: true, signs: [], skipped: 0, locked: false }
    let raw
    try { raw = readFileSync(file, 'utf8') } catch { return state }
    try {
      const data = JSON.parse(raw)
      if (!data || typeof data !== 'object' || !Number.isInteger(data.version) || !Array.isArray(data.signs)) throw Error()
      // A newer build wrote this file. Leave it untouched and stay empty.
      if (data.version > version) { state.locked = true; return state }
      state.enabled = data.enabled !== false
      const seen = new Set(), texts = new Set()
      for (const sign of data.signs.slice(0, maxSigns)) {
        if (!validSign(sign) || seen.has(sign.id) || texts.has(key(sign.text))) { state.skipped++; continue }
        seen.add(sign.id); texts.add(key(sign.text))
        state.signs.push({ id: sign.id, text: sign.text, updated: sign.updated, examples: sign.examples })
      }
      state.skipped += Math.max(0, data.signs.length - maxSigns)
    } catch {
      // Keep the unreadable file beside the new one instead of deleting it.
      try { renameSync(file, path.join(dir, 'my-signs.damaged.json')) } catch { /* start empty */ }
      state.skipped = 1
    }
    return state
  }
  function save() {
    const { enabled, signs } = state
    mkdirSync(dir, { recursive: true })
    const draft = file + '.tmp'
    writeFileSync(draft, JSON.stringify({ version, enabled, signs }))
    renameSync(draft, file)
  }
  const view = () => {
    const { enabled, signs, skipped, locked } = load()
    return { enabled, skipped, locked, signs: signs.map(sign => ({ ...sign })) }
  }
  function change(fn) {
    const current = load()
    if (current.locked) return { error: 'These signs were saved by a newer SignFlow. Update SignFlow to change them.' }
    const before = JSON.stringify({ enabled: current.enabled, signs: current.signs })
    const error = fn(current)
    if (!error) try { save() } catch {
      Object.assign(current, JSON.parse(before))
      return { error: 'SignFlow couldn’t save your signs. Check your disk space and try again.' }
    }
    return error ? { error } : view()
  }
  const taken = (current, text, except) => current.signs.some(sign => sign.id !== except && key(sign.text) === key(text))
  const examplesOf = value => Array.isArray(value) && value.length >= 1 && value.length <= maxExamples && value.every(validTemplate) ? value : null

  // Every request is checked here, at the process boundary.
  function request(input) {
    if (!input || typeof input !== 'object' || typeof input.op !== 'string') throw Error('Unavailable')
    const find = current => validId(input.id) ? current.signs.find(sign => sign.id === input.id) : undefined
    const missing = 'That sign is no longer saved.'
    switch (input.op) {
      case 'list': return view()
      case 'enable':
        if (typeof input.value !== 'boolean') throw Error('Unavailable')
        return change(current => { current.enabled = input.value })
      case 'add': {
        const text = cleanText(input.text), examples = examplesOf(input.examples)
        if (!text || !examples || examples.length < 2) throw Error('Unavailable')
        return change(current => {
          if (taken(current, text)) return 'You already have a sign for that text.'
          if (current.signs.length >= maxSigns) return 'You’ve reached the limit of ' + maxSigns + ' signs.'
          current.signs.push({ id: randomUUID(), text, updated: now(), examples })
        })
      }
      case 'example': {
        if (!validTemplate(input.example)) throw Error('Unavailable')
        return change(current => {
          const sign = find(current)
          if (!sign) return missing
          sign.examples = [...sign.examples, input.example].slice(-maxExamples)
          sign.updated = now()
        })
      }
      case 'retrain': {
        const examples = examplesOf(input.examples)
        if (!examples || examples.length < 2) throw Error('Unavailable')
        return change(current => {
          const sign = find(current)
          if (!sign) return missing
          sign.examples = examples
          sign.updated = now()
        })
      }
      case 'rename': {
        const text = cleanText(input.text)
        if (!text) throw Error('Unavailable')
        return change(current => {
          const sign = find(current)
          if (!sign) return missing
          if (taken(current, text, sign.id)) return 'You already have a sign for that text.'
          sign.text = text
          sign.updated = now()
        })
      }
      case 'delete':
        return change(current => {
          const sign = find(current)
          if (!sign) return missing
          current.signs = current.signs.filter(item => item !== sign)
        })
      default: throw Error('Unavailable')
    }
  }
  // Live dictation only reads. It receives nothing when the feature is off.
  function active() {
    const { enabled, signs } = load()
    return enabled ? signs.map(({ id, text, examples }) => ({ id, text, examples })) : []
  }
  return { request, active }
}

module.exports = { createSigns, validTemplate, cleanText }
