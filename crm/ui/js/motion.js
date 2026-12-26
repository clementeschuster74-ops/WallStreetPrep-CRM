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
