/* The first lines of the page of the team copy. They ask at once for what the address shows, so that it comes beside the rest of the
   page and not after it: see data.js. */
const Copy = ((files) => {
  const sent = {},
    at = location.hash.slice(1) || 'home',
    path = files.first[at] || files.records
  let before = '' // the file of the records that this browser has kept (`json` in data.js)
  try {
    before = JSON.parse(localStorage.getItem('crm-copy'))
  } catch {}
  const kept = before === files.records // they are all here, which is sooner than anything else
  if (!kept) {
    sent[path] = fetch(path)
    sent[path].catch(() => {})
    if (at !== 'home') document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'script', href: files.scripts.list }))
  }
  return { files, sent, before, kept }
})(/* files */)
