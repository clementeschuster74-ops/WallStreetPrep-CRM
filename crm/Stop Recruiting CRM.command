#!/bin/zsh
# Double-click to stop the CRM on this Mac. What you saved stays. Start Recruiting CRM.command opens it again.
ours=()
for id in $(lsof -tnP -iTCP:4310 -sTCP:LISTEN); do
  [[ $(ps -o command= -p $id) == *engine/server.py* ]] && ours+=($id)
done
if (( ! $#ours )); then
  echo 'The CRM is not running.'
  exit
fi
kill $ours
for i in {1..10}; do
  kill -0 $ours 2>/dev/null || { echo 'The CRM is stopped. You can close this window.'; exit }
  sleep 1
done
echo 'The CRM is still running. Try again in a moment.'
exit 1
