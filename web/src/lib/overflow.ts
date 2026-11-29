// 放不下、可以横着滑的一排东西：被挡住的那一头渐隐（不然半个字露在边上，像坏了，也看不出还能滑）。
// 在元素上写 data-ov = l / r / lr，样式在 ui.css 的 [data-ov]。
import { useLayoutEffect, type RefObject } from 'react'

export function useOverflowFade(ref: RefObject<HTMLElement | null>, dep?: unknown) {
  useLayoutEffect(() => {
    const b = ref.current
    if (!b) return
    const mark = () => {
      const l = b.scrollLeft > 1, r = b.scrollLeft + b.clientWidth < b.scrollWidth - 1
      const v = (l ? 'l' : '') + (r ? 'r' : '')
      if ((b.dataset.ov ?? '') !== v) { if (v) b.dataset.ov = v; else delete b.dataset.ov }
    }
    mark()
    b.addEventListener('scroll', mark, { passive: true })
    const ro = new ResizeObserver(mark)
    ro.observe(b)
    for (const c of Array.from(b.children)) ro.observe(c) // 里面的字变长（价格跳动）也重新算
    return () => { b.removeEventListener('scroll', mark); ro.disconnect() }
  }, [ref, dep])
}
