/* The last part of what comes with the page of the team copy. It opens Home, and only then asks for the other scripts. A link, a key
   or a button that needs one of them waits for it. */
{
  const { D, S, T, acts } = App,
    { html } = Kit,
    start = App.start,
    reload = acts.reload,
    SOON = 'One moment. This is still on its way.',
    outline = (name, type) =>
      html`<div class="list">${type ? App.head({ mark: App.tile(type), title: T[App.kinOf(type)[0]].menu }) : App.place(name)}<div class="viewbar"></div>${App.bones(12)}</div>`
  for (const name of Data.files.screens) App.screen(name, (arg) => outline(name, name === 'list' && arg))
  let here,
    came = false,
    asked = 0
  const scripts = new Promise((done) => (here = done)),
    /* Only what was pressed last goes on, and only for someone who is still where they pressed it. */
    waits = (run) => {
      const n = ++asked,
        at = S.at,
        same = () => n === asked && S.at === at && !S.dialog,
        say = () => came || !same() || App.toast(D.trouble || SOON, ...(D.trouble ? ['Try again', () => acts.reload()] : []))
      D.trouble ? say() : setTimeout(say, 300)
      scripts.then(() => {
        const told = document.getElementById('toast')
        if (told.textContent.startsWith(SOON)) told.querySelector('#toastNo').click()
        if (same()) run()
      })
    }
  for (const k of ['savedview', 'add']) acts[k] = (...a) => waits(() => acts[k](...a))
  for (const k of ['openList', 'openView', 'askNow']) App[k] = (...a) => waits(() => App[k](...a))
  addEventListener('online', () => D.trouble && acts.reload === reload && reload())
  /* start.js, the last of them, starts the page. It has started by then, so what waited goes on. */
  App.start = () => {
    came = true
    here()
    const { name, arg } = S.at
    if (!Data.files.screens.includes(name)) return
    App.screens[name].enter?.(arg, {})
    App.render()
  }
  const add = (left = 2) =>
    new Promise((done, failed) => {
      const e = document.createElement('script'),
        no = async () => {
          e.remove()
          if (left) return setTimeout(() => add(left - 1).then(done, failed), 500)
          failed((await Data.gone(Data.files.scripts)) ? Data.renewed() : new Error('The CRM did not finish opening. Check your connection and try again.'))
        }
      e.src = Data.files.scripts
      e.onload = () => (came ? done() : no()) // what came may be a page of the host and not the script
      e.onerror = no
      document.body.append(e)
    })
  Data.others(add)
  start()
}
