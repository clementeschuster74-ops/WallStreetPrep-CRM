/* The schema first, then the scripts in order. To add a screen, add its file to this list. */
const SCRIPTS = [
  'kit',
  'motion',
  'rules',
  'query',
  'groups',
  'data',
  'shape',
  'app',
  'form',
  'composer',
  'screens/record',
  'screens/list',
  'screens/timeline',
  'screens/tracker',
  'screens/compare',
  'screens/home',
  'screens/ask',
  'screens/add',
  'screens/updates',
  'screens/blanks',
  'screens/evidence',
  'screens/fields',
  'screens/people',
  'screens/find',
  'start',
]
/* A file can be refused when the server is busy. The page then opens again by itself, three times at most, and says so if that
   did not help. Nothing is drawn before every file is here, so it is never half a page. */
const add = (n) =>
  new Promise((done, failed) => {
    const e = document.createElement('script')
    e.src = `js/${n}.js`
    e.async = false
    e.onload = done
    e.onerror = () => failed(new Error(e.src))
    document.body.append(e)
  })
/* The records are the longest wait, so they are asked for at once, while the scripts come in. Data.load takes this answer. */
window.BEGUN = fetch('/api/data', { cache: 'no-store' })
window.BEGUN.catch(() => {}) // Data.load asks again
fetch('../schema.json', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : fetch('schema.json').then((r) => r.json())))
  .then((s) => {
    window.SCHEMA = s
    if ([...document.querySelectorAll('link[rel=stylesheet]')].some((l) => !l.sheet)) throw new Error('css')
    return Promise.all(SCRIPTS.slice(0, -1).map(add))
  })
  .then(() => add(SCRIPTS.at(-1)))
  .catch(() => {
    const tries = (history.state?.tries || 0) + 1
    history.replaceState({ ...history.state, tries: tries % 4 }, '')
    if (tries < 4) return setTimeout(() => location.reload(), 300 * tries)
    document.getElementById('main').textContent =
      'The CRM did not finish opening. Check that its server is running, then reload the page.'
  })
