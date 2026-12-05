# Kindle-Dashboard

Ein alter Kindle als Info-Anzeige: Wetter für Tiefenbach, ZAW-Müllabfuhr, Börse (DAX, Dow Jones, Nasdaq 100, Euro in Dollar, Anthropic, SpaceX), Nachrichten aus Politik, Ausland und Sport und jede Stunde ein neues Zitat.

GitHub erzeugt das Bild automatisch alle 30 Minuten (etwa 5 bis 23 Uhr) und stellt es ins Netz. Der Kindle lädt es dann nur noch über das WLAN. Einen eigenen Rechner zu Hause braucht es dafür nicht.

## Einrichtung bei GitHub (einmalig, etwa 10 Minuten)

1. **Konto anlegen** auf github.com (kostenlos).
2. **Neues Repository** anlegen: oben rechts „+“ → „New repository“
   - Name: `kindle-dashboard`
   - **Public** auswählen (nur dann ist die Bild-Adresse kostenlos abrufbar)
   - Keine weiteren Häkchen setzen → „Create repository“
3. **Dateien hochladen**: entweder lädt Claude sie hoch, oder du lädst sie selbst hoch (siehe unten).
4. **Ersten Lauf starten**: Reiter „Actions“ → links „Dashboard bauen“ → rechts „Run workflow“ → grüner Knopf. Nach etwa 2 Minuten erscheint ein grüner Haken.
5. **Veröffentlichung einschalten**: Reiter „Settings“ → links „Pages“ → bei „Branch“ `gh-pages` und `/ (root)` wählen → „Save“.
6. Nach 1 bis 2 Minuten ist das Dashboard erreichbar:
   - Vorschau im Browser: `https://chrmaier1275.github.io/Kindle-Dashboard-/`
   - Bild für den Kindle: `https://chrmaier1275.github.io/Kindle-Dashboard-/dashboard.png`

## Was wo eingestellt wird

| Was | Datei |
|---|---|
| Ort, Koordinaten, Bildgröße, Börsenwerte und Aktien, Nachrichten-Rubriken | `config.json` |
| Abfuhrtermine | `daten/muell.json` |
| Zitate | `daten/zitate.json` |
| Aussehen | `vorlage/dashboard.html` |

Jede Datei lässt sich direkt auf github.com bearbeiten: Datei öffnen → Stift-Symbol → „Commit changes“. Danach wird das Bild sofort neu erzeugt.

**Bildgröße je nach Kindle-Modell** (`bild_breite` und `bild_hoehe` in `config.json`):

| Modell | Breite × Höhe |
|---|---|
| Kindle (Basismodell, ältere) | 600 × 800 |
| Paperwhite 1 und 2 | 758 × 1024 |
| Paperwhite 3 und 4, Voyage, Oasis | 1072 × 1448 |
| Paperwhite 5 (ab 2021) | 1236 × 1648 |

## Müllkalender erneuern (einmal im Jahr)

Der aktuelle Kalender reicht bis Dezember 2027. Etwa sechs Wochen vorher erscheint auf dem Dashboard „ZAW-Kalender bald erneuern“. Dann:

1. Beim ZAW den neuen Kalender als iCal-Datei (`.ics`) herunterladen.
2. `node werkzeuge/ics-zu-json.js neue-datei.ics` ausführen oder die Datei Claude geben.
3. Die neue `daten/muell.json` hochladen.

Die `.ics`-Datei selbst gehört **nicht** ins Repository, weil sie die Adresse enthält. `muell.json` enthält nur Datum und Tonnenart.

## Gut zu wissen

- **Pausen nach 60 Tagen**: GitHub kann automatische Abläufe in Repositories pausieren, an denen 60 Tage lang nichts geändert wurde. Vorher kommt eine E-Mail. Ein Klick auf „Enable workflow“ im Reiter „Actions“ startet alles wieder, ebenso jede kleine Änderung an einer Datei.
- **Verzögerungen**: GitHub startet geplante Abläufe manchmal einige Minuten später, das ist normal.
- **Fällt eine Quelle aus**, zeigt das Dashboard „gerade nicht abrufbar“, und der Rest erscheint trotzdem.
- **Datenquellen**: Wetter von Open-Meteo, Kurse von Yahoo Finance (inoffizielle Schnittstelle, kann sich ändern), Nachrichten aus dem RSS-Feed von tagesschau.de.

## Zum Testen auf dem eigenen Rechner

```bash
npm install
npx playwright install chromium
npm run beispiel     # mit Beispieldaten, ohne Internet
npm run build        # mit echten Daten
```

Das Ergebnis liegt in `out/dashboard.png`.
