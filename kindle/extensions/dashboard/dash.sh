#!/bin/sh
# Kindle-Dashboard: lädt das Bild von GitHub Pages und zeigt es an.
#   dash.sh einmal    – Bild einmal laden und anzeigen (Kindle-Oberfläche bleibt)
#   dash.sh schleife  – Oberfläche anhalten, alle 30 Minuten neu laden
# Beenden der Schleife: Einschaltknopf ca. 40 Sekunden halten (Neustart).

URL="https://chrmaier1275.github.io/Kindle-Dashboard-/dashboard.png"
INTERVALL=1800          # Sekunden zwischen zwei Aktualisierungen
WIEDERHOLEN=300         # Sekunden bis zum nächsten Versuch nach einem Fehler
DIR=/mnt/us/extensions/dashboard
BILD=$DIR/dashboard.png
NEU=/tmp/dashboard-neu.png
LOG=$DIR/log.txt
FBINK=/mnt/us/libkh/bin/fbink

log() {
  echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"
  # Log klein halten
  if [ "$(wc -l < "$LOG")" -gt 300 ]; then tail -n 150 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
}

text() {
  if [ -x "$FBINK" ]; then "$FBINK" -q -y -3 -m "$1"; else eips 1 38 "$1"; fi
}

anzeigen() {
  if [ -x "$FBINK" ]; then
    "$FBINK" -q -c -f -g file="$BILD"
  else
    eips -c; sleep 1; eips -f -g "$BILD"
  fi
}

wlan_an() {
  lipc-set-prop com.lab126.cmd wirelessEnable 1 2>/dev/null
  lipc-set-prop com.lab126.wifid enable 1 2>/dev/null
  i=0
  while [ $i -lt 30 ]; do
    [ "$(lipc-get-prop com.lab126.wifid cmState 2>/dev/null)" = "CONNECTED" ] && return 0
    sleep 2; i=$((i + 1))
  done
  log "WLAN nicht verbunden (Status: $(lipc-get-prop com.lab126.wifid cmState 2>/dev/null))"
  return 1
}

laden() {
  rm -f "$NEU"
  if curl -fsS -m 60 -o "$NEU" "$URL" 2>>"$LOG" || wget -q -T 60 -O "$NEU" "$URL" 2>>"$LOG"; then
    groesse=$(wc -c < "$NEU" 2>/dev/null)
    if [ "${groesse:-0}" -gt 5000 ]; then
      mv "$NEU" "$BILD"
      log "Bild geladen ($groesse Bytes)"
      return 0
    fi
  fi
  log "Laden fehlgeschlagen"
  return 1
}

case "$1" in
  einmal)
    log "Test gestartet"
    wlan_an
    if laden; then anzeigen; else text "Dashboard: Laden fehlgeschlagen, siehe log.txt"; fi
    ;;
  schleife)
    log "Schleife gestartet"
    # Bildschirmschoner verhindern und Kindle-Oberfläche anhalten,
    # damit sie nicht über das Bild zeichnet.
    lipc-set-prop com.lab126.powerd preventScreenSaver 1
    sleep 2
    stop lab126_gui 2>/dev/null || stop framework 2>/dev/null
    sleep 3
    [ -f "$BILD" ] && anzeigen
    while true; do
      lipc-set-prop com.lab126.powerd preventScreenSaver 1 2>/dev/null
      if wlan_an && laden; then
        anzeigen
        sleep $INTERVALL
      else
        sleep $WIEDERHOLEN
      fi
    done
    ;;
  *)
    echo "Aufruf: dash.sh einmal|schleife"
    ;;
esac
