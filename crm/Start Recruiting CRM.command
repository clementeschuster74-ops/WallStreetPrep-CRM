#!/bin/zsh
# Double-click to open the CRM. It keeps running when this window or Terminal closes, until the Mac restarts or you double-click
# Stop Recruiting CRM.command. If it runs already, this only opens its page.
cd "${0:A:h}/.." || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
page=http://127.0.0.1:4310
log=crm/private/server.log
up() { curl -s -m 5 "$page/" | grep -q 'Wall Street Prep Recruiting'; }
if ! up; then
  echo 'Opening the CRM...'
  mkdir -p crm/private
  python=()
  if command -v uv >/dev/null; then
    python=(uv run --no-project --python 3.13 python)
  else  # the python3 that comes with a Mac's developer tools is too old
    for p in python3.13 python3.12 python3.14 python3; do
      $p -c 'import sys; sys.exit(sys.version_info < (3, 12))' 2>/dev/null && { python=($p); break }
    done
  fi
  if (( ! $#python )); then
    echo 'The CRM needs Python 3.12 or later. Get it from https://www.python.org/downloads/ and double-click this file again.'
    exit 1
  fi
  # In a session of its own, so that closing Terminal does not stop it.
  id=$($python -c 'import subprocess as s, sys; print(s.Popen([sys.executable, "-B", "crm/engine/server.py"], stdin=s.DEVNULL, stdout=open(sys.argv[1], "wb"), stderr=s.STDOUT, start_new_session=True).pid)' $log)
  for i in {1..600}; do
    up && break
    [[ -n $id ]] && kill -0 $id 2>/dev/null || break
    sleep .1
  done
  if ! up; then
    echo 'The CRM did not start. This is what it said:'
    [[ -n $id ]] && tail -5 $log
    exit 1
  fi
fi
open $page
echo 'The CRM is running, and its page is open in your browser. You can close this window.'
echo 'To stop the CRM, double-click Stop Recruiting CRM.command.'
