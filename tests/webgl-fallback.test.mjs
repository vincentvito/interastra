import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PRIMARY_SPACE_GL,
  FALLBACK_SPACE_GL,
  createWebGL2,
  resolveGraphicsFailure,
  clearGraphicsFailure,
  graphicsGuidance
} from '../src/webgl.ts'

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: k => { map.delete(k) }
  }
}

function fakeCanvas(handler) {
  const listeners = new Map()
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) ?? []) fn(event)
    },
    getContext(kind, attrs) {
      return handler(kind, attrs, this)
    }
  }
}

test('createWebGL2 returns primary context when available', () => {
  const prev = globalThis.WebGL2RenderingContext
  globalThis.WebGL2RenderingContext = function () {}
  try {
    const sentinel = { tag: 'primary-gl' }
    const calls = []
    const canvas = fakeCanvas((kind, attrs) => {
      calls.push([kind, attrs])
      return sentinel
    })
    const res = createWebGL2(canvas, PRIMARY_SPACE_GL, FALLBACK_SPACE_GL)
    assert.equal(res.context, sentinel)
    assert.equal(res.fallback, false)
    assert.deepEqual(res.attrs, PRIMARY_SPACE_GL)
    assert.equal(calls.length, 1)
  } finally {
    if (prev === undefined) delete globalThis.WebGL2RenderingContext
    else globalThis.WebGL2RenderingContext = prev
  }
})

test('createWebGL2 falls back to default/non-AA context when primary fails', () => {
  const prev = globalThis.WebGL2RenderingContext
  globalThis.WebGL2RenderingContext = function () {}
  try {
    const sentinel = { tag: 'fallback-gl' }
    const calls = []
    const canvas = fakeCanvas((kind, attrs) => {
      calls.push([kind, attrs])
      return attrs.antialias ? null : sentinel
    })
    const res = createWebGL2(canvas, PRIMARY_SPACE_GL, FALLBACK_SPACE_GL)
    assert.equal(res.context, sentinel)
    assert.equal(res.fallback, true)
    assert.deepEqual(res.attrs, FALLBACK_SPACE_GL)
    assert.equal(calls.length, 2)
  } finally {
    if (prev === undefined) delete globalThis.WebGL2RenderingContext
    else globalThis.WebGL2RenderingContext = prev
  }
})

test('createWebGL2 captures webglcontextcreationerror and missing WebGL2RenderingContext', () => {
  const prev = globalThis.WebGL2RenderingContext
  try {
    delete globalThis.WebGL2RenderingContext
    const missing = createWebGL2(fakeCanvas(() => null), PRIMARY_SPACE_GL, FALLBACK_SPACE_GL)
    assert.equal(missing.context, null)
    assert.equal(missing.unsupported, true)

    globalThis.WebGL2RenderingContext = function () {}
    const canvas = fakeCanvas((_kind, _attrs, c) => {
      c.dispatch('webglcontextcreationerror', { statusMessage: 'GPU disabled' })
      return null
    })
    const err = createWebGL2(canvas, PRIMARY_SPACE_GL, FALLBACK_SPACE_GL)
    assert.equal(err.context, null)
    assert.equal(err.eventFired, true)
    assert.equal(err.statusMessage, 'GPU disabled')
  } finally {
    if (prev === undefined) delete globalThis.WebGL2RenderingContext
    else globalThis.WebGL2RenderingContext = prev
  }
})

test('resolveGraphicsFailure stops retry loop after one reload or immediately on creation error', () => {
  const store = memoryStorage()
  const first = resolveGraphicsFailure({ eventFired: false, unsupported: false, storage: store, ua: 'Mozilla/5.0 (Macintosh)' })
  assert.equal(first.persistent, false)
  const second = resolveGraphicsFailure({ eventFired: false, unsupported: false, storage: store, ua: 'Mozilla/5.0 (Macintosh)' })
  assert.equal(second.persistent, true)

  clearGraphicsFailure(store)
  const immediate = resolveGraphicsFailure({ eventFired: true, unsupported: false, storage: store, ua: 'Mozilla/5.0 (iPhone)' })
  assert.equal(immediate.persistent, true)

  const blockedStorage = {
    getItem() { throw Error('denied') },
    setItem() { throw Error('denied') },
    removeItem() {}
  }
  const blocked = resolveGraphicsFailure({ eventFired: false, unsupported: false, storage: blockedStorage, ua: 'Mozilla/5.0' })
  assert.equal(blocked.persistent, true)
})

test('graphicsGuidance tailors advice for in-app webviews, iOS, Android, and desktop', () => {
  assert.match(graphicsGuidance('Mozilla/5.0 (iPhone) Twitter for iPhone'), /in-app browser/i)
  assert.match(graphicsGuidance('Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit'), /in-app browser/i)
  assert.match(graphicsGuidance('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari'), /Safari or Chrome/i)
  assert.match(graphicsGuidance('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0'), /Chrome or Firefox/i)
  assert.match(graphicsGuidance('Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0'), /hardware acceleration/i)
})
