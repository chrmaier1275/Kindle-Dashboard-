#!/bin/sh
# Kindle-Dashboard für Paperwhite 2 (Firmware 5.12)
#
#   dash.sh einmal       Bild einmal laden und anzeigen (Test)
#   dash.sh einschalten  Autostart einrichten und Dienst starten
#   dash.sh ausschalten  Dienst beenden und Autostart entfernen
#   dash.sh schlafen     Kindle schlafen legen (zeigt dann das Dashboard)
#   dash.sh dienst       läuft dauerhaft (vom Autostart aufgerufen)
#
# Im Schlafmodus zeigt der Kindle das Dashboard statt des Sperrbildschirms.
# Er wacht alle INTERVALL Sekunden kurz auf, fordert bei GitHub ein neues
# Bild an, wacht ABHOLEN Sekunden später nochmal auf, lädt es und schläft
# weiter. Nachts (RUHE_AB bis RUHE_BIS Uhr deutscher Zeit) ist Pause.
# Notbremse: Datei "AUS" in /mnt/us/extensions/dashboard anlegen.

URL="https://chrmaier1275.github.io/Kindle-Dashboard-/dashboard.png"
INTERVALL=1800
ABHOLEN=180
RUHE_AB=22
RUHE_BIS=4

ORDNER=/mnt/us/extensions/dashboard
BILD=/var/tmp/dashboard.png
SICHERUNG=$ORDNER/dashboard.png
NEU=/var/tmp/dashboard-neu.png
LOG=/var/tmp/dashboard.log
BESCHAEFTIGT=/var/tmp/dashboard.laeuft
FBINK=/mnt/us/libkh/bin/fbink
# Optional: GitHub-Token (nur Recht "Actions: Read and write" für dieses
# Repository). Damit stößt der Kindle selbst das Erzeugen des nächsten
# Bildes an, weil GitHubs Zeitplan oft stundenlang ausfällt.
TOKEN_DATEI=$ORDNER/token.txt
WORKFLOW="https://api.github.com/repos/chrmaier1275/Kindle-Dashboard-/actions/workflows/dashboard.yml/dispatches"
ANGESTOSSEN=/var/tmp/dashboard.angestossen
ABHOLEN_MERKER=/var/tmp/dashboard.abholen
PATH=/usr/sbin:/usr/bin:/sbin:/bin:$PATH

log() {
  echo "$(date '+%d.%m. %H:%M:%S') $*" >> "$LOG"
  if [ "$(wc -l < "$LOG")" -gt 400 ]; then tail -n 200 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
  # Kopie für den Mac, falls der Kindle-Speicher gerade eingebunden ist
  cp "$LOG" "$ORDNER/log.txt" 2>/dev/null
}

[ -x "$FBINK" ] || FBINK=""

zeichnen() {
  [ -f "$BILD" ] || { [ -f "$SICHERUNG" ] && cp "$SICHERUNG" "$BILD"; }
  [ -f "$BILD" ] || return 1
  if [ -n "$FBINK" ]; then
    "$FBINK" -q -c -f -g file="$BILD"
  else
    eips -f -g "$BILD"
  fi
  akku=$(lipc-get-prop com.lab126.powerd battLevel 2>/dev/null)
  if [ -n "$akku" ] && [ "$akku" -lt 15 ] 2>/dev/null; then
    if [ -n "$FBINK" ]; then "$FBINK" -q -y 1 -m "Kindle-Akku $akku % - bitte laden"; else eips 2 1 "Kindle-Akku $akku % - bitte laden"; fi
  fi
}

# Neues Bild bei GitHub anfordern (höchstens alle 20 Minuten). Es ist nach
# etwa 2 Minuten fertig; der Kindle wacht dann nochmal auf und holt es.
anstossen() {
  [ -f "$TOKEN_DATEI" ] || return 1
  if [ -f "$ANGESTOSSEN" ]; then
    vorher=$(cat "$ANGESTOSSEN"); jetzt=$(date +%s)
    [ $((jetzt - vorher)) -lt 1200 ] && return 1
  fi
  token=$(tr -d ' \r\n' < "$TOKEN_DATEI")
  code=$(curl -sS -m 20 -o /dev/null -w "%{http_code}" -X POST \
    -H "Accept: application/vnd.github+json" \
    -H "Authorization: Bearer $token" \
    -d '{"ref":"main"}' "$WORKFLOW" 2>>"$LOG")
  if [ "$code" = "204" ]; then
    date +%s > "$ANGESTOSSEN"
    touch "$ABHOLEN_MERKER"
    log "Neues Bild bei GitHub angefordert"
    return 0
  fi
  log "Anfordern bei GitHub fehlgeschlagen (Antwort $code)"
  return 1
}

# Deutsche Uhrzeit, unabhängig von der Zeitzone des Kindle-Systems.
# Sommerzeit: letzter Sonntag im März bis letzter Sonntag im Oktober, 1 Uhr UTC.
berlin_minuten() {
  set -- $(date -u '+%m %d %w %H %M')
  mo=${1#0}; tg=${2#0}; wt=$3; st=${4#0}; mi=${5#0}
  letzter_so=$((31 - (wt + 31 - tg) % 7))
  sommer=0
  if [ "$mo" -gt 3 ] && [ "$mo" -lt 10 ]; then sommer=1
  elif [ "$mo" -eq 3 ] && { [ "$tg" -gt "$letzter_so" ] || { [ "$tg" -eq "$letzter_so" ] && [ "$st" -ge 1 ]; }; }; then sommer=1
  elif [ "$mo" -eq 10 ] && { [ "$tg" -lt "$letzter_so" ] || { [ "$tg" -eq "$letzter_so" ] && [ "$st" -lt 1 ]; }; }; then sommer=1
  fi
  echo $(( ((st + 1 + sommer) % 24) * 60 + mi ))
}

ruhezeit() {
  h=$(( $(berlin_minuten) / 60 ))
  [ "$h" -ge "$RUHE_AB" ] || [ "$h" -lt "$RUHE_BIS" ]
}

laden() {
  rm -f "$NEU"
  # Anhängsel ?t=… umgeht den Zwischenspeicher von GitHub Pages (bis 10 Min.)
  if curl -fsS -m 60 -H "Cache-Control: no-cache" -o "$NEU" "$URL?t=$(date +%s)" 2>>"$LOG"; then
    groesse=$(wc -c < "$NEU")
    if [ "$groesse" -gt 5000 ]; then
      mv "$NEU" "$BILD"
      cp "$BILD" "$SICHERUNG" 2>/dev/null
      log "Bild geladen ($groesse Bytes)"
      return 0
    fi
  fi
  log "Laden fehlgeschlagen"
  return 1
}

schlaeft() {
  case "$(lipc-get-prop com.lab126.powerd state 2>/dev/null)" in
    screenSaver|readyToSuspend|suspending) return 0 ;;
  esac
  return 1
}

wlan_verbunden() {
  [ "$(lipc-get-prop com.lab126.wifid cmState 2>/dev/null)" = "CONNECTED" ]
}

# Im Schlaf verbindet sich das WLAN nicht von selbst, also von Hand
wlan_hand_an() {
  wpa_cli -i wlan0 reconnect >/dev/null 2>&1
  i=0
  while [ $i -lt 20 ]; do
    wpa_cli -i wlan0 status 2>/dev/null | grep -q "wpa_state=COMPLETED" && break
    sleep 1; i=$((i + 1))
  done
  if [ $i -ge 20 ]; then log "WLAN: keine Verbindung"; return 1; fi
  cp "$ORDNER/udhcpc.sh" /var/tmp/dashboard-udhcpc.sh 2>/dev/null
  busybox udhcpc -i wlan0 -q -n -t 5 -s /var/tmp/dashboard-udhcpc.sh >/dev/null 2>&1 || { log "WLAN: keine IP-Adresse"; return 1; }
  return 0
}

wlan_hand_aus() {
  wpa_cli -i wlan0 disconnect >/dev/null 2>&1
}

# Sekunden bis zum nächsten Aufwachen
naechstes() {
  if [ -f "$ABHOLEN_MERKER" ]; then echo "$ABHOLEN"; return; fi
  jetzt=$(berlin_minuten)
  if [ $((jetzt / 60)) -ge "$RUHE_AB" ] || [ $((jetzt / 60)) -lt "$RUHE_BIS" ]; then
    # bis RUHE_BIS Uhr schlafen
    ziel=$((RUHE_BIS * 60))
    [ "$jetzt" -ge "$ziel" ] && ziel=$((ziel + 1440))
    echo $(( (ziel - jetzt) * 60 ))
  else
    echo "$INTERVALL"
  fi
}

# Ein Durchgang: Entweder das angeforderte Bild abholen, oder ein neues
# anfordern und solange das vorhandene (neueste) Bild zeigen.
durchgang() {
  if [ -f "$ABHOLEN_MERKER" ]; then
    rm -f "$ABHOLEN_MERKER"
  else
    anstossen
  fi
  laden && schlaeft && zeichnen
}

# Nach dem Aufwachen durch den Wecker: WLAN an, Durchgang, WLAN aus
aktualisieren_schlafend() {
  touch "$BESCHAEFTIGT"
  if wlan_hand_an; then
    durchgang
    wlan_hand_aus
  else
    rm -f "$ABHOLEN_MERKER"
  fi
  rm -f "$BESCHAEFTIGT"
}

# Beim Einschlafen mit bestehender WLAN-Verbindung
aktualisieren_online() {
  touch "$BESCHAEFTIGT"
  durchgang
  rm -f "$BESCHAEFTIGT"
}

dienst() {
  log "Dienst gestartet"
  rm -f "$BESCHAEFTIGT"
  # Nach dem Einschalten 60 Sekunden Zeit lassen (z. B. um den Autostart
  # über KUAL abzuschalten), dann einschlafen und das Dashboard zeigen.
  if [ ! -f /tmp/dashboard-erster-start ]; then
    touch /tmp/dashboard-erster-start
    sleep 60
    [ -f "$ORDNER/AUS" ] && exit 0
    schlaeft || lipc-set-prop -i com.lab126.powerd powerButton 1
  fi
  lipc-wait-event -m com.lab126.powerd goingToScreenSaver,readyToSuspend,wakeupFromSuspend,outOfScreenSaver |
  while read -r ereignis rest; do
    case "$ereignis" in
      goingToScreenSaver)
        sleep 2
        zeichnen
        if wlan_verbunden; then aktualisieren_online & fi
        ;;
      readyToSuspend)
        if [ -f "$BESCHAEFTIGT" ]; then
          lipc-set-prop -i com.lab126.powerd deferSuspend 10 2>/dev/null
        else
          # muss bei jedem readyToSuspend neu gesetzt werden
          lipc-set-prop -i com.lab126.powerd rtcWakeup "$(naechstes)" 2>/dev/null
        fi
        ;;
      wakeupFromSuspend)
        sleep 2
        if schlaeft && [ ! -f "$BESCHAEFTIGT" ] && ! ruhezeit; then
          aktualisieren_schlafend &
        fi
        ;;
    esac
  done
}

case "$1" in
  einmal)
    log "Test"
    anstossen
    if laden; then zeichnen; else eips 1 38 "Dashboard: Laden fehlgeschlagen, siehe log.txt"; fi
    ;;
  einschalten)
    rm -f "$ORDNER/AUS"
    mount -o remount,rw /
    cp "$ORDNER/dashboard.conf" /etc/upstart/dashboard.conf
    sync
    mount -o remount,ro /
    if [ -f /etc/upstart/dashboard.conf ]; then
      touch /tmp/dashboard-erster-start
      stop dashboard >/dev/null 2>&1
      start dashboard >/dev/null 2>&1
      log "Autostart eingeschaltet"
      eips 1 38 "Autostart ist an. Zum Testen: Einschaltknopf kurz druecken."
    else
      log "Autostart: Kopieren fehlgeschlagen"
      eips 1 38 "Autostart konnte nicht eingerichtet werden, siehe log.txt"
    fi
    ;;
  ausschalten)
    stop dashboard >/dev/null 2>&1
    mount -o remount,rw /
    rm -f /etc/upstart/dashboard.conf
    sync
    mount -o remount,ro /
    log "Autostart ausgeschaltet"
    eips 1 38 "Autostart ist aus."
    ;;
  schlafen)
    lipc-set-prop -i com.lab126.powerd powerButton 1
    ;;
  dienst)
    dienst
    ;;
  *)
    echo "Aufruf: dash.sh einmal|einschalten|ausschalten|schlafen|dienst"
    ;;
esac
