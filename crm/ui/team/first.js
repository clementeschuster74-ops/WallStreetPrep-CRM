/* The last part of what comes with the page of the team copy. It starts the page. The other scripts come in two files, those of the
   lists and the rest, and a link, a key or a button that needs one of them waits for it. */
{
  const { S, D, T, acts } = App,
    { html } = Kit,
    { files } = Data,
    start = App.start,
    outline = (name, type) =>
      html`<div class="list">${type ? App.head({ mark: App.tile(type), title: T[App.kinOf(type)[0]].menu }) : App.place(name)}<div class="viewbar"></div>${App.bones(12)}</div>`
  for (const name of Object.values(files.screens).flat()) App.screen(name, (arg) => outline(name, name === 'list' && arg), { soon: true, history: files.told.includes(name) })
  const add = (src, left = 2) =>
    new Promise((done, failed) => {
      const e = document.createElement('script')
      e.src = src
      e.onload = done
      e.onerror = () => {
        e.remove()
        if (left) return setTimeout(() => add(src, left - 1).then(done, failed), 500)
        acts.reload = () => location.reload()
        failed(new Error('The CRM did not finish opening. Load the page again to try once more.'))
      }
      document.body.append(e)
    })
  const coming = {},
    scripts = (file) =>
      (coming[file] ||= (file === 'more' ? scripts('list') : Promise.resolve())
        .then(() => add(files.scripts[file]))
        .then(() => {
          const { name, arg } = S.at
          if (!files.screens[file].includes(name)) return
          App.screens[name].enter?.(arg, {})
          if (D.loaded) App.render()
        }))
  for (const [k, file] of Object.entries({ find: 'more', hotkeys: 'more', add: 'more', savedview: 'list' })) acts[k] = (...a) => void scripts(file).then(() => acts[k](...a))
  App.openList = (...a) => void scripts('list').then(() => App.openList(...a))
  App.start = () => {} // start.js, the last of them, starts the page. It has started by then
  Data.others(scripts)
  start()
}
