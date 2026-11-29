// From web/: node --test test-market-missing-data.mjs (no server or fetches).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const identity = (x) => x
const i18n = { useT: () => identity, fmtCompactL: String }
const tz = { locDec: identity, numLocale: () => 'en' }

// Render the real JSX with deterministic poll snapshots and local UI state.
function load(path, imports) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  const loadImport = (id) => {
    if (id === 'react/jsx-runtime') return require(id)
    assert.ok(Object.hasOwn(imports, id), `Unexpected import: ${id}`)
    return imports[id]
  }
  new Function('require', 'exports', outputText)(loadImport, exports)
  return exports
}

const fixtures = [
  { s: 'MISSING' },
  { s: 'UP', oi1h: 0.04, oi24h: 0.12, funding: 0.0004 },
  { s: 'NULL', oi1h: null, oi24h: null, funding: null },
  { s: 'DOWN', oi1h: -0.08, oi24h: -0.24, funding: -0.0008 },
  { s: 'ZERO', oi1h: 0, oi24h: 0, funding: 0 },
].map((r) => ({ i: r.s, px: 100, qv: 1, ...r }))

function screenerRows(preset, sort) {
  const state = [preset, '', sort, new Set()]
  const { Screener } = load('./src/pages/market/Screener.tsx', {
    react: { useMemo: (fn) => fn(), useState: () => [state.shift()] },
    '../../lib/i18n': i18n,
    '../../lib/scan': { useScan: () => ({ rows: fixtures, events: [] }), loadStars: () => new Set() },
    '../../lib/format': { fmtPrice: identity },
    '../../lib/route': {},
    '../../ui/Seg': { Seg: () => null },
    '../../lib/tz': tz,
  })
  const html = renderToStaticMarkup(createElement(Screener))
  return Array.from(html.matchAll(/data-sc-row="([^"]+)"/g), (m) => m[1])
}

for (const c of ['oi1h', 'oi24h', 'funding']) {
  test(`${c}: signed ascending order with missing last`, () => {
    assert.deepEqual(screenerRows('all', { c, desc: false }), ['DOWN', 'ZERO', 'UP', 'MISSING', 'NULL'])
  })
  test(`${c}: signed descending order with missing last`, () => {
    assert.deepEqual(screenerRows('all', { c, desc: true }), ['UP', 'ZERO', 'DOWN', 'MISSING', 'NULL'])
  })
}

for (const preset of ['funding', 'oi']) {
  test(`${preset} preset: filter by magnitude, sort by signed value`, () => {
    assert.deepEqual(screenerRows(preset, null), ['UP', 'DOWN'])
  })
}

function chainHtml(status, data) {
  const { ChainBody } = load('./src/pages/ChainPanel.tsx', {
    react: { useState: (initial) => [typeof initial === 'function' ? false : initial], useEffect: () => {} },
    '../charts/LiqMapChart': {},
    '../charts/scale': { fmtNum: String },
    '../lib/gfx': { clock: String },
    '../lib/i18n': i18n,
    '../lib/follow': { usePoll: (url) => url.startsWith('/api/onchain/events?') ? { status, data } : { status: 0, data: null } },
    '../ui/Seg': {},
    '../lib/tz': tz,
  })
  return renderToStaticMarkup(createElement(ChainBody, { coin: 'BTC', dec: 2 }))
}

for (const data of [null, []]) {
  test(`chain events: HTTP 200 ${JSON.stringify(data)} renders the empty state`, () => {
    assert.match(chainHtml(200, data), /cn\.noEvents/)
  })
}

test('chain events: pending is loading, not empty', () => {
  const html = chainHtml(0, null)
  assert.match(html, /common\.loading/)
  assert.doesNotMatch(html, /cn\.noEvents/)
})

test('chain events: non-success status is unavailable, even with a cached empty array', () => {
  for (const [status, data] of [[503, null], [500, []]]) {
    const html = chainHtml(status, data)
    assert.match(html, /td\.na/)
    assert.doesNotMatch(html, /cn\.noEvents|common\.loading/)
  }
})

test('chain events: successful nonempty response renders a row', () => {
  const html = chainHtml(200, [{ time: 1, address: '0xabc', kind: 'open', to_size: 1, value: 50000, price: 100, lag_ms: 1000 }])
  assert.match(html, /class="cn-ev"/)
  assert.doesNotMatch(html, /cn\.noEvents|common\.loading|td\.na/)
})
