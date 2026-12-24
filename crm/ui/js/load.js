/* The schema first, then the scripts in order. To add a screen, add its file to this list. */
const SCRIPTS = [
  'kit',
  'rules',
  'query',
  'groups',
  'data',
  'app',
  'form',
  'composer',
  'screens/record',
  'screens/list',
  'screens/timeline',
  'screens/tracker',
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
fetch('../schema.json', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : fetch('schema.json').then((r) => r.json())))
  .then((s) => {
    window.SCHEMA = s
    for (const n of SCRIPTS) {
      const e = document.createElement('script')
      e.src = `js/${n}.js`
      e.async = false
      document.body.append(e)
    }
  })
  .catch(() => {
    document.getElementById('main').textContent =
      'The CRM could not load its fields. Start it from its own server and reload.'
  })
