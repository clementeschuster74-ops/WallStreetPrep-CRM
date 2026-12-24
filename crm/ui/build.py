"""Joins everything into preview.html, one file that runs anywhere on invented records: python3 build.py"""
import base64
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
read = lambda n: (here / n).read_text(encoding='utf-8')
page = read('index.html')
order = re.findall(r"'([\w/]+)'", re.search(r'SCRIPTS = \[(.*?)\]', read('js/load.js'))[1])
data = lambda n, kind: f'data:{kind};base64,' + base64.b64encode((here / n).read_bytes()).decode()
files = [f'js/{n}.js' for n in order]
at = files.index('js/data.js')  # the stand-in server has to be there before data.js looks for it
files[at:at] = ['preview/sample.js', 'preview/ask.js', 'preview/store.js']
schema = json.loads(read('../schema.json'))
js = 'const SCHEMA = ' + json.dumps(schema, ensure_ascii=False) + ';\n' + '\n'.join(f'/* {n} */\n{read(n)}' for n in files)
for name in ('logo.svg', 'logo-dark.svg'): js = js.replace(f'src="{name}"', f'src="{data(name, "image/svg+xml")}"')
assert '</script' not in js
css = read('css/app.css').replace("@font-face { font-family: 'Inter'; font-weight: 400 700; font-display: swap; src: url(../fonts/inter-latin.woff2) format('woff2') }", f"@font-face {{ font-family: 'Inter'; font-weight: 400 700; font-display: swap; src: url({data('fonts/inter-latin.woff2', 'font/woff2')}) format('woff2') }}")
about = 'A working preview of a recruiting CRM with invented records. People see what opened and what closes on a timeline, filter lists of programs, firms, universities, clubs, interview questions and prep material, ask questions in a chat with memory, and add anything by pasting, typing or dropping it.'
frame = re.search(r'<!-- FRAME -->(.*?)<!-- /FRAME -->', page, re.S)[1]
out = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Recruiting CRM preview</title>
<meta name="claude:search" content="{about}">
<style>
{css}</style>
</head>
<body>{frame}<div id="preview"><span>Every record here is invented</span><button class="btn small quiet" data-do="reset">Start over</button></div>
<script>
{{
{js}
Object.assign(window, {{ App, Rules, Kit, Query }}); // for the tests
}}
</script>
</body>
</html>
'''
(here / 'preview.html').write_text(out, encoding='utf-8')
print(len(out))
