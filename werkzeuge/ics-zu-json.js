// Wandelt einen ZAW-Abfuhrkalender (.ics) in daten/muell.json um.
// Übernommen werden nur Datum und Tonnenart – keine Adresse.
// Aufruf:  node werkzeuge/ics-zu-json.js pfad/zur/datei.ics
const fs = require("fs");
const path = require("path");

const datei = process.argv[2];
if (!datei) {
  console.error("Bitte Pfad zur .ics-Datei angeben: node werkzeuge/ics-zu-json.js kalender.ics");
  process.exit(1);
}
// Zeilen, die in iCal umbrochen wurden, wieder zusammenfügen
const text = fs.readFileSync(datei, "utf8").replace(/\r?\n[ \t]/g, "");
const termine = [];
for (const block of text.split("BEGIN:VEVENT").slice(1)) {
  const start = block.match(/^DTSTART[^:\r\n]*:(\d{4})(\d{2})(\d{2})/m);
  const titel = block.match(/^SUMMARY[^:\r\n]*:(.+)$/m);
  if (start && titel) {
    termine.push({ datum: `${start[1]}-${start[2]}-${start[3]}`, art: titel[1].trim().replace(/\\,/g, ",") });
  }
}
termine.sort((a, b) => a.datum.localeCompare(b.datum));
const ziel = path.join(__dirname, "..", "daten", "muell.json");
fs.writeFileSync(ziel, JSON.stringify(termine, null, 1) + "\n");
console.log(`${termine.length} Termine gespeichert in ${ziel} (${termine[0]?.datum} bis ${termine.at(-1)?.datum})`);
