/* The last part of what comes with the page of the team copy. It opens Home, and only then asks for the other scripts. A link, a key
   or a button that needs one of them waits for it. */
{
  const { S, T, acts } = App,
    { html } = Kit,
    start = App.start,
    outline = (name, type) =>
      html`<div class="list">${type ? App.head({ mark: App.tile(type), title: T[App.kinOf(type)[0]].menu }) : App.place(name)}<div class="viewbar"></div>${App.bones(12)}</div>`
  for (const name of Data.files.screens) App.screen(name, (arg) => outline(name, name === 'list' && arg))
  let here
  const scripts = new Promise((done) => (here = done))
  for (const k of ['find', 'hotkeys', 'savedview', 'add']) acts[k] = (...a) => void scripts.then(() => acts[k](...a))
  App.openList = (...a) => void scripts.then(() => App.openList(...a))
  /* start.js, the last of them, starts the page. It has started by then, so what waited goes on. */
  App.start = () => {
    here()
    const { name, arg } = S.at
    if (!Data.files.screens.includes(name)) return
    App.screens[name].enter?.(arg, {})
    App.render()
  }
  const add = (left = 2) =>
    new Promise((done, failed) => {
      const e = document.createElement('script')
      e.src = Data.files.scripts
      e.onload = done
      e.onerror = () => {
        e.remove()
        if (left) return setTimeout(() => add(left - 1).then(done, failed), 500)
        acts.reload = () => location.reload()
        failed(new Error('The CRM did not finish opening. Load the page again to try once more.'))
      }
      document.body.append(e)
    })
  Data.others(add)
  start()
}
