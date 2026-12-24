/* Runs in the page: every text that lies over another, or that is cut with no way to read it all. */
const look = () => {
  const out = new Set(),
    LAYER =
      '#peek, #nav, #top, #bar, #toast, #tip, #preview, dialog, .pop, .head, .viewbar, thead, .bulk, .composer, .showing .chats',
    box = (a, b) => ({
      left: Math.max(a.left, b.left),
      right: Math.min(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    }),
    some = (b) => b.right - b.left > 2 && b.bottom - b.top > 4,
    texts = [],
    walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  text: for (let n; (n = walk.nextNode()); ) {
    const e = n.parentElement
    if (!n.nodeValue.trim() || e.closest('.sr, script, style, option, svg, [hidden]')) continue
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const r = document.createRange()
    r.selectNodeContents(n)
    let clip = { left: 0, top: -1e5, right: innerWidth, bottom: 1e5 },
      cut = false
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflow === 'visible') continue
      const b = p.getBoundingClientRect()
      if (b.width < 2) continue text // said, not shown
      clip = box(clip, b)
      if (/hidden|clip/.test(s.overflow) && (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1))
        cut ||= !e.closest('[title]')
    }
    if (cut) out.add(`cut with no way to read it: ${n.nodeValue.trim().slice(0, 60)}`)
    const layer = e.closest(LAYER)
    for (const b of r.getClientRects()) {
      const seen = box(clip, b)
      if (some(seen)) texts.push({ ...seen, n, layer })
    }
  }
  texts.sort((a, b) => a.top - b.top)
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length && texts[j].top < texts[i].bottom; j++) {
      const [a, b] = [texts[i], texts[j]]
      if (a.n !== b.n && a.layer === b.layer && some(box(a, b)))
        out.add(`“${a.n.nodeValue.trim().slice(0, 40)}” over “${b.n.nodeValue.trim().slice(0, 40)}”`)
    }
  return [...out].slice(0, 6)
}
module.exports = look
