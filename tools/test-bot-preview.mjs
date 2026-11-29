// Offline source-level regression: node --test tools/test-bot-preview.mjs (with web deps installed).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from '../web/node_modules/typescript/lib/typescript.js'

const compile = (path) => new Function('require', 'exports', 'window', ts.transpileModule(
  readFileSync(new URL(path, import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } },
).outputText)
const loadBots = compile('../web/src/lib/bots.ts')
const loadPanel = compile('../web/src/pages/trade/BotPanel.tsx')
const jsx = createRequire(new URL('../web/package.json', import.meta.url))('react/jsx-runtime')
const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))

function panel() {
  let cursor, tree
  const slots = [], effects = [], timers = new Set(), previews = [], starts = [], overlays = []
  const react = {
    useState(value) { const i = cursor++; slots[i] ??= { value }; return [slots[i].value, (v) => { slots[i].value = v }] },
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value } },
    useMemo(make, deps) { const i = cursor++; if (!same(deps, slots[i]?.deps)) slots[i] = { value: make(), deps }; return slots[i].value },
    useEffect(effect, deps) {
      const i = cursor++
      if (!same(deps, slots[i]?.deps)) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: effect() } })
    },
  }
  react.useLayoutEffect = react.useEffect
  const api = (method, path, body) => {
    if (method === 'GET' && path === '/api/bots') return Promise.resolve({ bots: [], order: [] })
    assert.equal(method, 'POST')
    if (path === '/api/bots') { starts.push(structuredClone(body)); return Promise.resolve({}) }
    assert.equal(path, '/api/bots/preview')
    return new Promise((resolve, reject) => previews.push({ body: structuredClone(body), resolve, reject }))
  }
  function Dialog() {}
  const stubs = {
    react, 'react/jsx-runtime': jsx, session: { api }, i18n: {
      acctName: String, errText: String, latinWord: String,
      useT: () => (key, args) => args ? `${key} ${Object.values(args).join(' ')}` : key,
    },
    format: { baseOf: (s) => s.split('-')[0] }, Dialog: { Dialog }, Money: { Money() {} }, Seg: { Seg() {} },
    privacy: { toast() {} }, trade: {}, tz: { numLocale: () => 'en-US' }, bots: {},
  }
  const requireMock = (name) => {
    const key = name.startsWith('.') ? name.split('/').at(-1) : name
    assert.ok(Object.hasOwn(stubs, key), `Unmocked import: ${name}`)
    return stubs[key]
  }
  const window = { setTimeout: (f, ms) => { assert.equal(ms, 250); timers.add(f); return f }, clearTimeout: (f) => timers.delete(f) }
  loadBots(requireMock, stubs.bots, window)
  const exports = {}
  loadPanel(requireMock, exports, window)
  const props = {
    busy: false, hasPos: false, inst: 'BTC-SPOT', last: 100, dec: 2, spot: true, current: { id: 1, name: 'A' },
    kind: 'spot_grid', form: { instrument: 'BTC-SPOT', invest: '100' },
    setForm: (form) => { props.form = form }, setKind: (kind) => { props.kind = kind }, onPlan: (p) => overlays.push(p),
  }
  const flushEffects = () => effects.splice(0).forEach((f) => f())
  const render = (patch, commit = true) => {
    Object.assign(props, patch); cursor = 0; tree = exports.BotPanel(props)
    if (commit) flushEffects()
  }
  const find = (predicate, node) => {
    if (Array.isArray(node)) return node.map((n) => find(predicate, n)).find(Boolean)
    if (!node?.props) return
    return predicate(node) ? node.props : find(predicate, node.props.children)
  }
  return {
    props, render, flushEffects, starts, previews, overlays,
    tick() { for (const f of [...timers]) { timers.delete(f); void f() } },
    start: () => find((n) => 'data-bot-start' in n.props, tree),
    dialog: () => find((n) => n.type === Dialog, tree),
    confirm: () => find((n) => 'data-bot-confirm' in n.props, tree),
    text: () => find((n) => n.props.className === 'dlg-text', tree)?.children,
    error: () => find((n) => 'data-bot-err' in n.props, tree)?.children,
  }
}

const ok = async (req, need = '100') => { req.resolve({ need, warn: [] }); await Promise.resolve() }
async function ready() {
  const p = panel()
  p.render(); p.tick(); await ok(p.previews[0]); p.render()
  assert.equal(p.start().disabled, false)
  return p
}

test('a form edit hides the old result before effects; A → B → A needs a fresh preview', async () => {
  const p = await ready()
  const a = p.props.form
  p.render({ form: { ...a, invest: '200' } }, false)
  assert.equal(p.start().disabled, true)
  p.flushEffects(); assert.equal(p.overlays.at(-1), null)
  p.tick()
  p.render({ form: { ...a } }); p.tick()
  assert.equal(p.start().disabled, true)
  await ok(p.previews[2], '101'); p.render()
  p.previews[1].reject({ code: 'STALE' }); await Promise.resolve(); p.render()
  assert.equal(p.error(), undefined)
  assert.equal(p.overlays.at(-1).need, '101')
})

test('an old success cannot replace a current error, which clears on the next edit', async () => {
  const p = panel()
  p.render(); p.tick()
  p.render({ form: { ...p.props.form, invest: '200' } }); p.tick()
  p.previews[1].reject({ code: 'CURRENT' }); await Promise.resolve(); p.render()
  await ok(p.previews[0]); p.render()
  assert.equal(p.error(), 'CURRENT')
  assert.equal(p.start().disabled, true)
  p.render({ form: { ...p.props.form, invest: '300' } }, false)
  assert.equal(p.error(), undefined)
})

test('logout drops an in-flight preview, even when the same account returns', async () => {
  const p = panel()
  p.render(); p.tick()
  const current = p.props.current
  p.render({ current: null })
  await ok(p.previews[0]); p.render({ current })
  assert.equal(p.start().disabled, true)
  p.tick(); assert.equal(p.previews.length, 2)
})

for (const [name, change] of Object.entries({
  params: { form: { instrument: 'BTC-SPOT', invest: '200' } },
  kind: { kind: 'dca' }, account: { current: { id: 2, name: 'B' } },
  instrument: { inst: 'ETH-SPOT' }, occupied: { busy: true }, position: { hasPos: true },
})) {
  test(`${name} change invalidates the open confirmation before effects`, async () => {
    const p = await ready()
    p.start().onClick(); p.render()
    assert.equal(p.dialog().open, true)
    p.render(change, false)
    assert.equal(p.dialog().open, false)
    assert.equal(p.confirm(), undefined) // No active button during the dialog's closing animation.
    assert.deepEqual(p.starts, [])
    p.flushEffects()
    if (name === 'instrument') {
      p.tick(); assert.equal(p.previews.length, 1) // Not until the form matches the selected instrument.
      p.render(); p.tick(); assert.equal(p.previews[1].body.params.instrument, 'ETH-SPOT')
    }
    if (name === 'account') {
      assert.equal(p.start().disabled, true)
      p.tick(); await ok(p.previews[1], '200'); p.render()
      assert.equal(p.dialog().open, false)
    }
  })
}

test('confirmation displays the approved need and posts exactly the previewed clean payload', async () => {
  const p = await ready()
  p.render({ form: { ...p.props.form }, current: { id: 1, name: 'Renamed' }, last: 108 }); p.tick()
  assert.equal(p.previews.length, 1)
  p.start().onClick(); p.render()
  assert.equal(p.text(), 'bt.confirm BTC 100.00')
  p.props.form.invest = '999' // Mutate the caller's draft without a render, not the preview snapshot.
  p.confirm().onClick()
  assert.deepEqual(p.starts, [{ ...p.previews[0].body, account: 1, confirm: true }])
})
