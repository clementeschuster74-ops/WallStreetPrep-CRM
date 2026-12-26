/* The first lines of the page of the team copy. They ask at once for the list of the address, so that it comes beside the rest of the
   page and not after it: see data.js. What Home shows is in the page. */
const Copy = ((files) => {
  const sent = {},
    at = location.hash.slice(1) || 'home',
    path = files.first[at] || files.records,
    stop = new AbortController()
  let before = '' // the file of the records that this browser has kept (`json` in data.js)
  try {
    before = JSON.parse(localStorage.getItem('crm-copy'))
  } catch {}
  const kept = before === files.records // they are all here, which is sooner than anything else
  if (!kept && at !== 'home') {
    sent[path] = { stop, answer: fetch(path, { signal: stop.signal }) }
    sent[path].answer.catch(() => {})
  }
  if (kept || at !== 'home')
    for (const k of kept ? ['list', 'more'] : ['list'])
      document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'script', href: files.scripts[k] }))
  return { files, at, sent, before, kept }
})(/* files */)
