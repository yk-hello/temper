// 先在 web/ 运行 npm run build，再运行 node --test tools/e2e-urlsync-offline.mjs。
// 直接读取产物，通过 Playwright 拦截请求；不启动服务器，不提交登录/注册表单。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const dist = fileURLToPath(new URL('../web/dist/', import.meta.url))
const origin = 'http://urlsync.test'
const base = process.env.QS_TEST_BASE ?? '/'
let browser
before(async () => { browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge' }) })
after(async () => { await browser?.close() })

async function pageFor(t, meStatus = 401) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1536, height: 900 } })
  t.after(() => context.close())
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin || req.method() !== 'GET') return route.abort()
    if (url.pathname === '/api/me') return route.fulfill({ status: meStatus, json: { code: 'UNAUTHORIZED' } })
    if (url.pathname === '/api/registration') return route.fulfill({ json: { open: true } })
    if (url.pathname.startsWith(`${base}assets/`)) return route.fulfill({ path: join(dist, url.pathname.slice(base.length)) })
    if (req.resourceType() === 'document') return route.fulfill({ path: join(dist, 'index.html') })
    return route.fulfill({ status: 404, json: {} })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(4500)
  return page
}

const address = (page) => new URL(page.url())
const length = (page) => page.evaluate(() => history.length)
const active = (page, head, key) => page.locator(`${head} [data-tab=${key}][aria-pressed=true]`).waitFor()
// 为没有两条同页可点击链接的页面建立一条历史记录，随后走真实的后退/前进。
const push = (page, query) => page.evaluate((url) => {
  history.pushState(null, '', url)
  dispatchEvent(new PopStateEvent('popstate'))
}, query)

test('市场：顶栏切到无 tab 的市场，后退/前进恢复对应的 UI', async (t) => {
  const page = await pageFor(t)
  await page.goto(`${origin}${base}?page=market&tab=screen`)
  await active(page, '.lp-head', 'screen')
  const initialLength = await length(page)
  await page.locator('a[aria-current=page]').click()
  assert.equal(address(page).search, '?page=market')
  await page.locator('.lp-head [data-tab=map]').click()
  assert.equal(address(page).search, '?page=market')
  assert.equal(await length(page), initialLength + 1)
  await page.goBack()
  assert.equal(address(page).search, '?page=market&tab=screen')
  await active(page, '.lp-head', 'screen')
  await page.goForward()
  await active(page, '.lp-head', 'map')
})

test('交易：有 chart 时保留 step，缺 chart 时只记本地；登录保留返回参数', async (t) => {
  const page = await pageFor(t)
  const query = '?page=trade&i=ETH-PERP&chart=step&note=%E3%80%82'
  await page.goto(`${origin}${base}${query}`)
  await active(page, '.mk-chart', 'step')
  const initialLength = await length(page)
  await page.locator('.mk-chart [data-tab=heat]').click()
  await page.locator('.mk-chart [data-tab=step]').click()
  assert.equal(address(page).search, query)
  await page.evaluate(() => dispatchEvent(new CustomEvent('qs:pick', { detail: 'SOL-PERP' })))
  const solQuery = query.replace('ETH', 'SOL')
  assert.equal(address(page).search, solQuery)
  assert.equal(await length(page), initialLength)
  await page.locator('.bar-login').click()
  await page.locator('.au-card').waitFor()
  assert.equal(await page.evaluate(() => sessionStorage.getItem('qs.back')), solQuery.slice('?page='.length))
  await page.goBack()
  await active(page, '.mk-chart', 'step')
  await page.reload()
  await active(page, '.mk-chart', 'step')
  await push(page, '?page=trade&i=BTC-PERP&chart=candle')
  await active(page, '.mk-chart', 'candle')
  await page.goBack()
  await active(page, '.mk-chart', 'step')
  assert.equal(address(page).search, solQuery)
  await push(page, '?page=trade')
  await page.locator('.mk-chart [data-tab=candle]').click()
  await page.locator('.mk-chart [data-tab=step]').click()
  assert.equal(address(page).search, '?page=trade')
  await page.reload()
  await active(page, '.mk-chart', 'step')
})

test('异常路径用应用入口替换，保留查询/片段且不增加历史', async (t) => {
  const page = await pageFor(t)
  const suffix = '?page=market&tab=screen&note=%E3%80%82#keep'
  await page.goto(`${origin}${base})%E3%80%82${suffix}`)
  await active(page, '.lp-head', 'screen')
  assert.equal(address(page).pathname, base)
  assert.equal(address(page).search + address(page).hash, suffix)
  const initialLength = await length(page)
  await page.locator('.lp-head [data-tab=map]').click()
  assert.equal(address(page).href, `${origin}${base}${suffix.replace('screen', 'map')}`)
  assert.equal(await length(page), initialLength)
})

test('复盘及认证：同页前进后退同步；裸登录切注册不加 mode', async (t) => {
  const page = await pageFor(t, 503)
  await page.goto(`${origin}${base}?page=review&tab=perf`)
  await active(page, '.rv-head', 'perf')
  await push(page, '?page=review&tab=log')
  await active(page, '.rv-head', 'log')
  await page.goBack()
  await active(page, '.rv-head', 'perf')
  await page.goForward()
  await active(page, '.rv-head', 'log')

  await page.goto(`${origin}${base}?page=login&mode=register`)
  await page.locator('.au-card input[autocomplete=new-password]').waitFor()
  await page.reload() // 带参数的认证深链不适用裸登录刷新回首页
  await page.locator('.au-card input[autocomplete=new-password]').waitFor()
  await push(page, '?page=login')
  await page.locator('.au-card input[autocomplete=current-password]').waitFor()
  await page.goBack()
  await page.locator('.au-card input[autocomplete=new-password]').waitFor()
  await page.goForward()
  await page.locator('.au-card input[autocomplete=current-password]').waitFor()
  const initialLength = await length(page)
  await page.locator('.au-switch:not(.au-forgot) button').click()
  await page.locator('.au-card input[autocomplete=new-password]').waitFor()
  assert.equal(address(page).search, '?page=login')
  assert.equal(await length(page), initialLength)
  await page.reload()
  await page.waitForURL(`${origin}${base}`)
  assert.equal(await length(page), initialLength)
})
