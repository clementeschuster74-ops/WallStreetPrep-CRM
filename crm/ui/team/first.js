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
      say = () => {
        if (came[what] || !same()) return
        App.toast(D.trouble || SOON, ...(D.trouble ? ['Try again', () => acts.reload()] : []))
        document.getElementById('toastNo').addEventListener('click', () => n === asked && asked++) // put away, and with it the press
      }
    D.trouble ? say() : setTimeout(say, 300)
    if (what !== 'records') scripts(what).catch(() => {}) // Data.load says so
    here[what].then(() => {
      const told = document.getElementById('toast'),
        on = same()
      if (n === asked && told.textContent.startsWith(SOON)) told.querySelector('#toastNo')?.click()
      if (on) run()
    })
  }
  for (const [k, what] of Object.entries({ savedview: 'list', add: 'more' })) acts[k] = (...a) => App.waits(what, () => acts[k](...a))
  for (const [k, what] of Object.entries({ openList: 'list', openView: 'list', askNow: 'more' })) App[k] = (...a) => App.waits(what, () => App[k](...a))
  addEventListener('online', () => D.trouble && acts.reload === reload && reload())
  let back = 0 // how often the network came back: a try that began before that is not the last one
  addEventListener('online', () => back++)
  /* One that is not here after 45 seconds may still come, and meanwhile the file is fetched beside it: a second tag would only wait for
     the first one's answer. Whichever is here first starts the page. */
  const add = (what, left = 2) =>
    new Promise((done, failed) => {
      const was = back
      let over = false
      const e = document.createElement('script'),
        no = async () => {
          if (over) return
          over = true
          clearTimeout(quiet)
          const again = (left) => setTimeout(() => add(what, left).then(done, failed), 500)
          if (left) return again(left - 1)
          if (await Data.gone(files.scripts[what])) return failed(Data.renewed())
          back === was ? failed(new Error('The CRM did not finish opening. ' + Data.AGAIN)) : again(2)
        }
      e.src = files.scripts[what]
      e.onload = () => (came[what] ? (clearTimeout(quiet), done()) : no()) // what came may be a page of the host and not the script
      e.onerror = no
      const quiet = setTimeout(async () => {
        const file = await Data.get(files.scripts[what]).catch(() => {}),
          text = await file?.text()
        if (came[what]) return
        if (text) document.body.append(Object.assign(document.createElement('script'), { textContent: text }))
        came[what] ? done() : no()
      }, 45e3)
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
