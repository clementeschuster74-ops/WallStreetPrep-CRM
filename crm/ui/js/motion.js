/* Motion that CSS alone cannot make: something that glides from where it was to where it is. Drawing never waits for it. */
const Motion = (() => {
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden
  const lengths = { quick: '--quick', move: '--move', glide: '--glide' }
  const ms = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(lengths[name])) * 1000 || 0
  /* Plays `frames` once on an element, and takes the place of what still played there under the same name. */
  function play(e, frames, { length = 'move', name = 'motion', ease = 'cubic-bezier(0.16, 1, 0.3, 1)', delay = 0 } = {}) {
    if (!e?.animate || still()) return null
    for (const a of e.getAnimations()) if (a.id === name) a.cancel()
    const a = e.animate(frames, { duration: ms(length), easing: ease, delay, fill: 'backwards' })
    a.id = name
    return a
  }
  return { still, play }
})()
/* The frame: the highlight behind the chosen page in the menu (motion.css draws it as ::before) glides to the next one. */
/* How high it stands now, also halfway through a glide. Nothing in a menu that is away. */
Motion.topOfMark = (e) => {
  if (!e?.offsetParent) return 0
  return e.getBoundingClientRect().top + (parseFloat(getComputedStyle(e, '::before').translate.split(' ')[1]) || 0)
}
Motion.glideMark = (e, from) => {
  const to = e?.offsetParent && e.getBoundingClientRect().top
  if (!to || Math.abs(from - to) < 1 || Motion.still()) return
  for (const a of e.getAnimations({ subtree: true })) if (a.id === 'mark') a.cancel()
  const style = getComputedStyle(document.documentElement)
  e.animate([{ translate: `0 ${from - to}px` }, { translate: '0 0' }], {
    pseudoElement: '::before',
    duration: parseFloat(style.getPropertyValue('--glide')) * 1000,
    easing: style.getPropertyValue('--ease'),
  }).id = 'mark'
}

/* Work: adding, saving, deciding, the search window. */
/* What a press made opens out of what was pressed (`from`, its box), or downward from its own top. */
Motion.unfold = (e, from) => {
  if (!e || Motion.still()) return
  const b = e.getBoundingClientRect(),
    px = (n) => Math.max(0, n) + 'px',
    clip = from
      ? `inset(${px(from.top - b.top)} ${px(b.right - from.right)} ${px(b.bottom - from.bottom)} ${px(from.left - b.left)})`
      : 'inset(0 0 100% 0)'
  Motion.play(e, [{ clipPath: clip, opacity: 0.2 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], { name: 'unfold' })
}
/* A press took something out of a column, or brought it back: what stays glides from where it was to where it is now, and
   what came back unfolds in the room that makes. Call this before the drawing, and what it gives back after. */
Motion.settle = (what) => {
  const all = () => [...document.querySelectorAll(what)],
    was = new Map(all().map((e) => [e, e.getBoundingClientRect().top]))
  return () => {
    const l = all()
    if (Motion.still() || !l.some((e) => was.has(e))) return
    for (const e of l) for (const a of e.getAnimations()) if (a.id === 'settle') a.cancel()
    /* Every place is read before anything starts to move, or what rides inside a card would be read on its way. */
    const moved = new Map(l.filter((e) => was.has(e)).map((e) => [e, was.get(e) - e.getBoundingClientRect().top]))
    for (const e of l) {
      if (!was.has(e)) {
        Motion.unfold(e)
        continue
      }
      const outer = l.findLast((x) => x !== e && moved.has(x) && x.contains(e)),
        own = moved.get(e) - (outer ? moved.get(outer) : 0) // a card carries its answers with it
      if (Math.abs(own) > 1) Motion.play(e, [{ translate: `0 ${own}px` }, { translate: '0 0' }], { name: 'settle' })
    }
  }
}
/* A saved value answers once, where it stands. */
Motion.answer = (e) =>
  Motion.play(e, [{ backgroundColor: 'var(--good-soft)' }, { backgroundColor: 'var(--good-soft)', offset: 0.5 }, {}], {
    length: 'glide',
    name: 'answer',
    ease: 'linear',
  })
/* What needs fixing is ringed once, so it is found without anything shaking. */
Motion.ring = (e) =>
  Motion.play(
    e,
    [{ boxShadow: '0 0 0 4px color-mix(in srgb, var(--bad) 45%, transparent)' }, { boxShadow: '0 0 0 4px transparent' }],
    { length: 'glide', name: 'ring', ease: 'ease-in' },
  )
/* Where a line's ground is drawn now, so that a press halfway starts from there. */
Motion.ground = (e) => {
  if (!e) return null
  const b = e.getBoundingClientRect()
  return { top: b.top + (parseFloat(getComputedStyle(e, '::before').translate.split(' ')[1]) || 0), height: b.height }
}
/* The chosen line of the search window: its ground slides from the line it was on. `was` is that line's box. */
Motion.slide = (e, was) => {
  if (!e?.animate || !was || Motion.still()) return
  const now = e.getBoundingClientRect(),
    a = e.animate(
      [
        { translate: `0 ${was.top - now.top}px`, scale: `1 ${was.height / now.height}` },
        { translate: '0 0', scale: '1 1' },
      ],
      {
        pseudoElement: '::before',
        duration: parseFloat(getComputedStyle(e).getPropertyValue('--quick')) * 1000,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    )
  a.id = 'slide'
}
