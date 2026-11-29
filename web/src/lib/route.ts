// 页面切换不整页刷新（更像原生应用）：只改地址栏，浏览器前进后退照常可用。
// 11-25 去掉了切换时的淡入淡出（视图过渡）：用户说"每次打开切换页面都感觉像 PPT"。实测新页面 60～90 毫秒就画好了，
// 淡入淡出却要拖到 330 毫秒，中间旧页面定格；现在点了就换。交易页里拖动面板的过渡（lib/layout.ts）不受影响。
import { useSyncExternalStore } from 'react'

const subs = new Set<() => void>()
let params = new URLSearchParams(location.search)
/** 这次打开（或刷新）页面时的地址：登录页"刷新回首页"只看它，页面里点过去的不算 */
export const bootSearch = location.search

// 页面都通过 query 寻址。用构建配置的绝对入口（默认 /），不要把 SPA fallback 收到的路径当作部署前缀。
const base = import.meta.env.BASE_URL
const appPath = base.startsWith('/') ? base : '/'
function normalizePath() {
  if (location.pathname !== appPath) history.replaceState(history.state, '', appPath + location.search + location.hash)
}
normalizePath()

function emit() {
  params = new URLSearchParams(location.search)
  subs.forEach((f) => f())
}
window.addEventListener('popstate', () => { normalizePath(); emit() })

function subscribe(f: () => void) {
  subs.add(f)
  return () => { subs.delete(f) }
}

export function useRouteParam(key: string): string | null {
  return useSyncExternalStore(subscribe, () => params.get(key))
}

export function usePage(): string {
  return useRouteParam('page') ?? ''
}

// 登录、注册以后回到刚才的页面（11-27 外部反馈：没登录点"去接入策略"，登完被扔回首页，要自己重新找）。
// 去登录页时记下从哪个页面来的（只记这个标签页，sessionStorage），登录、注册、两步验证、验证邮箱完成后回去。
const BACK = 'qs.back'
const isLogin = (page: string) => /^login(&|$)/.test(page)

/** 登录、注册完成后去哪：刚才的页面（?page= 后面那段），没有就是空字符串（行情页）。取一次就清掉。 */
export function takeBack(): string {
  let v = ''
  try {
    v = sessionStorage.getItem(BACK) ?? ''
    sessionStorage.removeItem(BACK)
  } catch { /* 隐私模式等：回行情页 */ }
  return isLogin(v) ? '' : v
}

const hrefFor = (page: string) => appPath + (page ? `?page=${page}` : '')

/** 跳到 ?page=xxx（空字符串回到行情页）。replace：不留历史记录（例如登录成功后）。 */
export function go(page: string, replace = false) {
  const url = hrefFor(page)
  if (url === location.pathname + location.search) return
  if (isLogin(page)) {
    const q = new URLSearchParams(location.search)
    const cur = q.get('page') ?? ''
    q.delete('page')
    const rest = q.toString()
    const from = cur && (rest ? `${cur}&${rest}` : cur)
    try {
      if (from && !isLogin(from)) sessionStorage.setItem(BACK, from)
      else if (!from) sessionStorage.removeItem(BACK)
    } catch { /* 存不了就回行情页 */ }
  }
  history[replace ? 'replaceState' : 'pushState'](null, '', url)
  emit()
  window.scrollTo(0, 0)
}

/** 页面里换了品种、标签以后，把地址栏里对应的那一项改成现在的（不留历史记录）。只改地址栏里本来就写了的项，没写的不加；
 *  不在这个页面（page）时什么都不做。value 为 null = 去掉这一项。
 *  11-28 外部反馈：从 ?page=trade&i=ETH-PERP 进来，在页面里切到 SOL，地址栏还是 ETH——刷新、复制地址、去登录再回来都变回 ETH。 */
export function setParam(page: string, key: string, value: string | null) {
  const q = new URLSearchParams(location.search)
  if ((q.get('page') ?? '') !== page || !q.has(key) || q.get(key) === value) return
  if (value === null) q.delete(key)
  else q.set(key, value)
  const rest = q.toString()
  history.replaceState(history.state, '', appPath + (rest ? `?${rest}` : '') + location.hash)
  emit()
}

/** 链接点击：普通左键走内部切换，Ctrl/⌘/中键照常新开标签页 */
export function linkProps(page: string) {
  return {
    href: hrefFor(page),
    onClick: (e: React.MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      go(page)
    },
  }
}

/** 切到某个币的交易页：已经在交易页就直接换品种，不重新加载（命令面板、品种搜索、自选列用） */
export function pickInstrument(inst: string) {
  const onTrade = new URLSearchParams(location.search).get('page') === 'trade' || (!location.search && document.querySelector('.mk'))
  if (onTrade) window.dispatchEvent(new CustomEvent('qs:pick', { detail: inst }))
  else go(`trade&i=${encodeURIComponent(inst)}`)
}
