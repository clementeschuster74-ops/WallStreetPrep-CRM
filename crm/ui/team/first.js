/* The last part of what comes with the page of the team copy. It starts the page. The other scripts come in two files, those of the
   lists and the rest, and a link, a key or a button that needs one of them waits for it. */
{
  const { D, S, T, acts } = App,
    { html } = Kit,
    { files } = Data,
    start = App.start,
    reload = acts.reload,
    SOON = 'One moment. This is still on its way.',
    outline = (name, type) =>
      html`<div class="list">${type ? App.head({ mark: App.tile(type), title: T[App.kinOf(type)[0]].menu }) : App.place(name)}<div class="viewbar"></div>${App.bones(12)}</div>`
  for (const name of Object.values(files.screens).flat()) App.screen(name, (arg) => outline(name, name === 'list' && arg), { soon: true, history: files.told.includes(name) })
  /* `list` and `more`, the two files, and `records`, every one of them. Each says here that it has come. */
  const came = {},
    tell = {},
    here = Object.fromEntries(['list', 'more', 'records'].map((k) => [k, new Promise((done) => (tell[k] = done))]))
  App.here = (what) => {
    came[what] = true
    tell[what]()
    const { name, arg } = S.at
    if (!files.screens[what]?.includes(name)) return
    App.screens[name].enter?.(arg, {})
    if (D.loaded) App.render()
  }
  App.start = () => App.here('more') // start.js, the last of them, starts the page. It has started by then
  /* Only what was pressed last goes on, whatever it waits for, and only for someone who is still where they pressed it. */
  let asked = 0
  App.waits = (what, run) => {
    const n = ++asked,
      at = S.at,
      same = () => n === asked && S.at === at && !S.dialog,
      say = () => came[what] || !same() || App.toast(D.trouble || SOON, ...(D.trouble ? ['Try again', () => acts.reload()] : []))
    D.trouble ? say() : setTimeout(say, 300)
    if (what !== 'records') scripts(what).catch(() => {}) // Data.load says so
    here[what].then(() => {
      const told = document.getElementById('toast')
      if (n === asked && told.textContent.startsWith(SOON)) told.querySelector('#toastNo').click()
      if (same()) run()
    })
  }
  for (const [k, what] of Object.entries({ savedview: 'list', add: 'more' })) acts[k] = (...a) => App.waits(what, () => acts[k](...a))
  for (const [k, what] of Object.entries({ openList: 'list', openView: 'list', askNow: 'more' })) App[k] = (...a) => App.waits(what, () => App[k](...a))
  addEventListener('online', () => D.trouble && acts.reload === reload && reload())
  const add = (what, left = 2) =>
    new Promise((done, failed) => {
      const e = document.createElement('script'),
        no = async () => {
          e.remove()
          if (left) return setTimeout(() => add(what, left - 1).then(done, failed), 500)
          failed((await Data.gone(files.scripts[what])) ? Data.renewed() : new Error('The CRM did not finish opening. Check your connection and try again.'))
        }
      e.src = files.scripts[what]
      e.onload = () => (came[what] ? done() : no()) // what came may be a page of the host and not the script
      e.onerror = no
      document.body.append(e)
    })
  const coming = {},
    scripts = (what) =>
      (coming[what] ||= (what === 'more' ? scripts('list') : Promise.resolve())
        .then(() => add(what))
        .catch((e) => {
          coming[what] = null
          throw e
        }))
  Data.others(scripts)
  /* Home's records are the last lines of the page. */
  document.addEventListener('DOMContentLoaded', () => (Copy.at === 'home' ? start() : S.at.name === 'home' && !D.loaded && App.render()))
  if (Copy.at !== 'home') start()
}
