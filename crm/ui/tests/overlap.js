/* Runs in the page. Shared by check-text.cjs and check-ask.cjs. */
/* Everything a person can see that is text, an icon, a picture or something to press, each cut to the part that shows. Two of
   them may not share a spot, unless one is inside the other. */
const look = () => {
  const out = new Set(),
    LAYER =
      '#peek, #nav, #top, #bar, #toast, #tip, #preview, dialog, .pop, .head, .viewbar, thead, .footpart .grouphead, .bulk, .composer, .composer-menu, .composer-more, .chats, .further, .rail',
    box = (a, b) => ({
      left: Math.max(a.left, b.left),
      right: Math.min(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    }),
    some = (b) => b.right - b.left > 1 && b.bottom - b.top > 4,
    THINGS =
      'button, a.btn, input:not([type=checkbox], [type=radio]), select, textarea, svg, img, .pill, .mono, .badge',
    name = (x) =>
      x.n
        ? `“${x.n.nodeValue.trim().slice(0, 40)}”`
        : `the ${x.e.nodeName.toLowerCase()} “${(x.e.innerText || x.e.getAttribute('aria-label') || x.e.closest('button, a, td, li, p')?.innerText || '').trim().slice(0, 30)}”`,
    seen = [],
    walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  /* The part of the page a thing can show in, or nothing when it is only there for a screen reader. */
  const window_ = (e, text) => {
    if (e.closest('.sr, script, style, option, [hidden]')) return
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return
    if (text && getComputedStyle(e).color === 'rgba(0, 0, 0, 0)') return // a heading of the narrow menu, which shows as a line
    let clip = { left: 0, top: -1e5, right: innerWidth, bottom: 1e5 }
    for (let p = text ? e : e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflow === 'visible') continue
      const b = p.getBoundingClientRect()
      if (b.width < 2) return
      clip = box(clip, b)
      if (
        text &&
        /hidden|clip/.test(s.overflow) &&
        (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1) &&
        !e.closest('[title]')
      )
        out.add(`cut with no way to read it: ${text.trim().slice(0, 60)}`)
    }
    return clip
  }
  const add = (e, n, rects) => {
    const clip = window_(e, n?.nodeValue)
    if (!clip) return
    for (const b of rects) {
      const part = box(clip, b)
      if (some(part)) seen.push({ ...part, e, n, layer: e.closest(LAYER) })
    }
  }
  for (let n; (n = walk.nextNode()); ) {
    if (!n.nodeValue.trim() || n.parentElement.closest('svg')) continue
    const r = document.createRange()
    r.selectNodeContents(n)
    add(n.parentElement, n, r.getClientRects())
  }
  for (const e of document.querySelectorAll(THINGS)) {
    const { left, right, top, bottom } = e.getBoundingClientRect(),
      icon = e.matches('.searchbox input') ? parseFloat(getComputedStyle(e).paddingLeft) : 0 // its icon lies in this part
    add(e, null, [{ left: left + icon, right, top, bottom }])
  }
  seen.sort((a, b) => a.top - b.top)
  for (let i = 0; i < seen.length; i++)
    for (let j = i + 1; j < seen.length && seen[j].top < seen[i].bottom; j++) {
      const [a, b] = [seen[i], seen[j]]
      if (a.layer !== b.layer || !some(box(a, b)) || (a.n && a.n === b.n)) continue
      if ([a, b].some((x) => x.e.closest('.badge')) && a.e.closest('a') === b.e.closest('a')) continue // it sits on its icon
      if ([a, b].some((x) => x.e.closest('.composer-hint')) && [a, b].some((x) => x.e.matches('textarea'))) continue // the hint of an empty bar
      if (!(a.n && b.n) && (a.e.contains(b.e) || b.e.contains(a.e))) continue
      out.add(`${name(a)} over ${name(b)}`)
    }
  return [...out].slice(0, 20)
}
module.exports = look
