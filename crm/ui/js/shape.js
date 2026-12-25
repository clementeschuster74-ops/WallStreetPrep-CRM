/* What a page shows while its records load: its own outline from the last time it was open. The bar, the tabs, the filters and
   the headings are there as they were, and a gray bar as wide as the words stands for everything that came from a record. No
   word of a record is kept, only widths. A page this browser has not opened yet draws its own (App.bones, and the lists). */
const Shape = (() => {
  const { store, Safe } = Kit
  /* Text that belongs to the page itself. Anything else came from a record. */
  const OURS =
      'th, .composer, .empty, .none, .head h1:not(.of), .crumb, .slash, .btn, .seg, .tabs, .searchbox, .homecard h3, .welcome h2, .block > header h3, .boardbar, .intro, .fine, .greet, .dows, .fieldrow .grow, .season .key, .sect > header h2, label.name',
    THEIRS = '.count, .howmany, td button, .asks, .path, .answers .btn, .messages'
  const bar = (w, tall = '') => new Safe(`<i class="bone ${tall}" style="width:${Math.round(w)}px"></i>`)
  const node = (w) => {
    const e = document.createElement('i')
    e.className = 'bone'
    e.style.width = Math.round(w) + 'px'
    return e
  }
  const KEEP = new Set(['id', 'class', 'style', 'colspan', 'scope', 'type', 'placeholder', 'aria-pressed', 'aria-current', 'aria-disabled', 'aria-sort', 'viewBox', 'd', 'checked', 'disabled', 'open', 'rows', 'data-do', 'data-l'])
  /* Copies what is on the first screen of `main`, wherever it is scrolled to. */
  function copy(main) {
    const low = innerHeight,
      r = document.createRange()
    const walk = (from, down) => {
      if (from.nodeType === 3) {
        const text = from.nodeValue
        if (!text.trim()) return [document.createTextNode(' ')]
        const p = from.parentElement
        if (p.closest(OURS) && !p.closest(THEIRS)) return [document.createTextNode(text)]
        r.selectNodeContents(from)
        const box = p.getBoundingClientRect() // what is cut off is not drawn either
        const lines = [...r.getClientRects()].filter((b, i, l) => b.top < box.bottom - 2 && l.findIndex((x) => Math.abs(x.top - b.top) < 2) === i)
        return lines.map((b) => Math.min(b.right, box.right) - b.left).filter((w) => w > 1).slice(0, 12).map(node)
      }
      if (from.nodeType !== 1 || from.matches('.pop, .sr, .bulk, script, form.draft')) return []
      const b = from.getBoundingClientRect()
      if (b.height && b.top + down > low && !from.matches('.footpart, .footpart .grouphead')) return [] // that one's heading stays in view at the foot of its table
      if (from.matches('img, i.mono')) {
        const e = document.createElement('i')
        e.className = 'mono bone'
        return [e]
      }
      const e = from.cloneNode(false)
      for (const a of [...e.attributes]) if (!KEEP.has(a.name) && !/^pop-/.test(a.value)) e.removeAttribute(a.name)
      if (e.nodeName === 'INPUT') e.removeAttribute('value')
      if (e.nodeName === 'TEXTAREA') return [e]
      const d = down + from.scrollTop
      for (const c of from.childNodes) e.append(...walk(c, d))
      return [e]
    }
    const out = document.createElement('div')
    for (const c of main.childNodes) out.append(...walk(c, main.scrollTop))
    return out.innerHTML
  }
  const MOST = 90_000 // no page comes near it, so what does is a mistake and is not kept
  return {
    bar,
    keep(name, main) {
      const s = copy(main)
      if (s.length < MOST) store.set('shape-' + name, s)
    },
    of: (name) => {
      const s = store.get('shape-' + name, '')
      return s && new Safe(s)
    },
  }
})()
