#!/bin/sh
# Startet die Dashboard-Schleife im Hintergrund, unabhängig von KUAL.
DIR=/mnt/us/extensions/dashboard
if command -v setsid >/dev/null 2>&1; then
  setsid /bin/sh "$DIR/dash.sh" schleife </dev/null >/dev/null 2>&1 &
else
  nohup /bin/sh "$DIR/dash.sh" schleife </dev/null >/dev/null 2>&1 &
fi
exit 0
