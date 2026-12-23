#!/bin/zsh
# Double-click to open the CRM. Close the window to stop it.
cd "${0:A:h}/.." || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
(sleep 2; open http://127.0.0.1:4310) &
if command -v uv >/dev/null; then
  exec uv run --no-project --python 3.13 python -B crm/engine/server.py
fi
exec python3 -B crm/engine/server.py
