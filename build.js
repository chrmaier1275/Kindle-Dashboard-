// Kindle-Dashboard: holt Wetter, Börse, Kalender, Müllabfuhr und Zitat,
// setzt alles in vorlage/dashboard.html ein und speichert ein Graustufenbild
// unter out/dashboard.png. Läuft automatisch über GitHub Actions.
//
//   node build.js              echte Daten aus dem Internet
//   BEISPIEL=1 node build.js   Beispieldaten aus test/beispieldaten (ohne Internet)
//   JETZT=2026-12-05T07:40:00+01:00 node build.js   feste Uhrzeit zum Testen

const fs = require("fs");
const path = require("path");

const ORDNER = __dirname;
const CFG = JSON.parse(fs.readFileSync(path.join(ORDNER, "config.json"), "utf8"));
const BEISPIEL = process.env.BEISPIEL === "1";
const JETZT = process.env.JETZT ? new Date(process.env.JETZT) : new Date();
const TZ = "Europe/Berlin";

// ---------- Zeit in deutscher Ortszeit ----------
const fmt = (d, opts) => new Intl.DateTimeFormat("de-DE", { timeZone: TZ, ...opts }).format(d);
const tagSchluessel = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const uhrzeit = (d) => fmt(d, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const stunde = (d) => parseInt(fmt(d, { hour: "2-digit", hourCycle: "h23" }), 10);
const ohneNull = (hhmm) => hhmm.replace(/^0/, "");
// "2026-12-11" als Kalendertag (mittags UTC, damit die Zeitzone nichts verschiebt)
const ausSchluessel = (k) => new Date(k + "T12:00:00Z");
const wochentagKurz = (k) => new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", weekday: "short" }).format(ausSchluessel(k)).replace(".", "");
const wochentagLang = (k) => new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", weekday: "long" }).format(ausSchluessel(k));
const tagMonat = (k) => `${Number(k.slice(8, 10))}.${Number(k.slice(5, 7))}.`;
const tageZwischen = (a, b) => Math.round((ausSchluessel(b) - ausSchluessel(a)) / 864e5);

// ---------- Abrufen ----------
async function holen(url, art) {
  if (BEISPIEL) return beispiel(url, art);
  for (let versuch = 1; versuch <= 3; versuch++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (kindle-dashboard)" }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return art === "json" ? await r.json() : await r.text();
    } catch (e) {
      if (versuch === 3) throw new Error(`${new URL(url).host}: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 2000 * versuch));
    }
  }
}
function beispiel(url, art) {
  const u = new URL(url);
  let datei;
  if (u.host.includes("open-meteo")) datei = "open-meteo.json";
  else if (u.host.includes("yahoo")) datei = "yahoo-" + decodeURIComponent(u.pathname.split("/").pop()).replace(/[^A-Za-z0-9]/g, "_") + ".json";
  else if (u.host.includes("openholidays")) datei = "schulferien.json";
  const text = fs.readFileSync(path.join(ORDNER, "test", "beispieldaten", datei), "utf8");
  return art === "json" ? JSON.parse(text) : text;
}

// ---------- Wetter (Open-Meteo, Wettercodes nach WMO) ----------
function wetterCode(c, tag = true) {
  if (c === 0) return tag ? ["Sonnig", "sonne"] : ["Klar", "mond"];
  if (c === 1) return tag ? ["Meist sonnig", "teils"] : ["Meist klar", "mond"];
  if (c === 2) return ["Teils bewölkt", tag ? "teils" : "wolke"];
  if (c === 3) return ["Bedeckt", "wolke"];
  if (c === 45 || c === 48) return ["Nebel", "nebel"];
  if (c >= 51 && c <= 55) return ["Nieselregen", "regen"];
  if (c === 56 || c === 57) return ["Gefrierender Niesel", "regen"];
  if (c >= 61 && c <= 65) return [c === 65 ? "Starker Regen" : "Regen", "regen"];
  if (c === 66 || c === 67) return ["Eisregen", "regen"];
  if (c >= 71 && c <= 77) return ["Schnee", "schnee"];
  if (c >= 80 && c <= 82) return ["Regenschauer", "regen"];
  if (c === 85 || c === 86) return ["Schneeschauer", "schnee"];
  if (c >= 95) return ["Gewitter", "gewitter"];
  return ["Bewölkt", "wolke"];
}
const istNiederschlag = (c) => c >= 51;
const niederschlagArt = (c) => (c >= 71 && c <= 77) || c === 85 || c === 86 ? "Schnee" : c >= 95 ? "Gewitter" : "Regen";

// "5 cm Schnee · Wind 20 km/h · 2 h Sonne" – fehlende Werte werden einfach weggelassen
function tagesDetails(T, i) {
  const wert = (feld) => (T[feld] ? T[feld][i] : null);
  const teile = [];
  const schnee = wert("snowfall_sum"), regen = wert("precipitation_sum");
  if (schnee != null && schnee >= 0.5) teile.push(`${Math.round(schnee)} cm Schnee`);
  else if (regen != null && regen >= 0.5) teile.push(`${Math.round(regen)} mm Regen`);
  else if (istNiederschlag(T.weather_code[i])) teile.push(niederschlagArt(T.weather_code[i]) === "Schnee" ? "etwas Schnee" : "etwas Regen");
  else if (regen != null) teile.push("trocken");
  const wind = wert("wind_speed_10m_max"), boeen = wert("wind_gusts_10m_max");
  if (boeen != null && boeen >= 50) teile.push(`Böen ${Math.round(boeen / 5) * 5} km/h`);
  else if (wind != null) teile.push(`Wind ${Math.round(wind / 5) * 5} km/h`);
  const sonne = wert("sunshine_duration");
  if (sonne != null && sonne >= 1800) teile.push(`${Math.round(sonne / 3600)} h Sonne`);
  return teile.join(" · ");
}

async function wetter() {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + CFG.breitengrad + "&longitude=" + CFG.laengengrad +
    "&current=temperature_2m,weather_code,is_day" +
    "&hourly=temperature_2m,precipitation_probability,weather_code" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset" +
    ",precipitation_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max,sunshine_duration" +
    "&timezone=Europe%2FBerlin&forecast_days=4";
  const j = await holen(url, "json");
  const H = j.hourly, T = j.daily;
  const jetzt = j.current.time.slice(0, 13) + ":00";
  let ab = H.time.findIndex((t) => t >= jetzt);
  if (ab < 0) ab = 0;
  const stunden = [];
  for (let i = ab; i < Math.min(ab + 16, H.time.length); i++) {
    stunden.push({ h: Number(H.time[i].slice(11, 13)), t: Math.round(H.temperature_2m[i]), p: H.precipitation_probability[i] ?? 0, c: H.weather_code[i] });
  }
  let hinweis = null;
  const nass = stunden.slice(0, 12).findIndex((s) => s.p >= 50 && istNiederschlag(s.c));
  if (nass === 0) hinweis = `Jetzt ${niederschlagArt(stunden[0].c)}`;
  else if (nass > 0) hinweis = `Ab ${stunden[nass].h} Uhr ${niederschlagArt(stunden[nass].c)}`;
  const [text, icon] = wetterCode(j.current.weather_code, j.current.is_day === 1);
  const tage = [];
  for (let i = 1; i < Math.min(4, T.time.length); i++) {
    const [tt, ti] = wetterCode(T.weather_code[i]);
    const p = T.precipitation_probability_max[i] ?? 0;
    tage.push({
      name: wochentagLang(T.time[i]),
      icon: ti,
      text: istNiederschlag(T.weather_code[i]) && p >= 30 ? `${tt}, ${p} %` : tt,
      max: Math.round(T.temperature_2m_max[i]),
      min: Math.round(T.temperature_2m_min[i]),
      details: tagesDetails(T, i)
    });
  }
  return {
    wetter: {
      temp: Math.round(j.current.temperature_2m), text, icon, hinweis, stunden, tage,
      max: Math.round(T.temperature_2m_max[0]), min: Math.round(T.temperature_2m_min[0])
    },
    sonne: { auf: ohneNull(T.sunrise[0].slice(11, 16)), unter: ohneNull(T.sunset[0].slice(11, 16)) },
    tageslaenge: tageslaenge(T)
  };
}

// Tageslänge heute und Änderung bis morgen (aus Sonnenauf- und -untergang)
function tageslaenge(T) {
  const min = (i) => (new Date(T.sunset[i] + ":00Z") - new Date(T.sunrise[i] + ":00Z")) / 60000;
  const heute = Math.round(min(0)), morgen = Math.round(min(1));
  const d = morgen - heute;
  return {
    text: `${Math.floor(heute / 60)} h ${heute % 60} min`,
    aend: d === 0 ? "morgen gleich lang" : `morgen ${d > 0 ? "+" : "−"}${Math.abs(d)} min`
  };
}

// ---------- Börse (Yahoo Finance, Tageskurse des letzten Monats) ----------
const prozent = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " %";

async function boerse() {
  const werte = [];
  let stand = null;
  for (const w of CFG.boerse) {
    try {
      const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(w.symbol) + "?range=1mo&interval=1d";
      const r = (await holen(url, "json")).chart.result[0];
      const m = r.meta, off = m.gmtoffset || 0;
      const reihe = r.timestamp.map((t, i) => [t, r.indicators.quote[0].close[i]]).filter(([, v]) => v != null);
      const kurs = m.regularMarketPrice ?? reihe.at(-1)[1];
      const tag = (t) => Math.floor((t + off) / 86400);
      // Ist der letzte Tageswert schon "heute"? Dann ist der Vortag der vorletzte Wert.
      const vortag = tag(reihe.at(-1)[0]) === tag(m.regularMarketTime) ? reihe.at(-2)[1] : reihe.at(-1)[1];
      const aenderung = (kurs - vortag) / vortag * 100;
      const verlauf = reihe.map(([, v]) => v);
      verlauf[verlauf.length - 1] = kurs;
      werte.push({
        name: w.name,
        kurs: kurs.toLocaleString("de-DE", { minimumFractionDigits: w.nachkomma, maximumFractionDigits: w.nachkomma }) + (w.waehrung ? " " + w.waehrung : ""),
        gruppe: w.gruppe || "markt",
        aend: prozent(aenderung), auf: aenderung >= 0, verlauf
      });
      if (!stand && m.regularMarketTime) {
        const d = new Date(m.regularMarketTime * 1000);
        stand = `${wochentagKurz(tagSchluessel(d))} ${tagMonat(tagSchluessel(d))}, ${uhrzeit(d)}`;
      }
    } catch (e) {
      console.warn(`Börse ${w.name}: ${e.message}`);
      werte.push({ name: w.name, kurs: "–", aend: "", auf: true, verlauf: [], gruppe: w.gruppe || "markt" });
    }
  }
  return werte.every((w) => w.kurs === "–") ? null : { stand, werte };
}

// ---------- Kalender: Feiertage (Bayern), Schulferien, Mond ----------
function ostersonntag(j) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(j, monat - 1, tag, 12));
}
const schluesselUTC = (d) => d.toISOString().slice(0, 10);
function feiertageBayern(j) {
  const o = ostersonntag(j), plus = (n) => schluesselUTC(new Date(o.getTime() + n * 864e5));
  return [
    [`${j}-01-01`, "Neujahr"], [`${j}-01-06`, "Heilige Drei Könige"], [plus(-2), "Karfreitag"], [plus(1), "Ostermontag"],
    [`${j}-05-01`, "Tag der Arbeit"], [plus(39), "Christi Himmelfahrt"], [plus(50), "Pfingstmontag"], [plus(60), "Fronleichnam"],
    [`${j}-08-15`, "Mariä Himmelfahrt"], [`${j}-10-03`, "Tag der Deutschen Einheit"], [`${j}-11-01`, "Allerheiligen"],
    [`${j}-12-25`, "1. Weihnachtstag"], [`${j}-12-26`, "2. Weihnachtstag"]
  ].sort((a, b) => a[0].localeCompare(b[0]));
}
const inTagen = (n) => (n === 0 ? "heute" : n === 1 ? "morgen" : `in ${n} Tagen`);
const datumKurz = (k) => `${wochentagKurz(k)} ${tagMonat(k)}`;

function feiertag() {
  const heute = tagSchluessel(JETZT), j = Number(heute.slice(0, 4));
  const [k, name] = [...feiertageBayern(j), ...feiertageBayern(j + 1)].find(([d]) => d >= heute);
  return { name, wann: `${datumKurz(k)} · ${inTagen(tageZwischen(heute, k))}` };
}

async function schulferien() {
  const heute = tagSchluessel(JETZT);
  const bis = `${Number(heute.slice(0, 4)) + 1}${heute.slice(4)}`;
  const liste = await holen("https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&subdivisionCode=DE-BY" +
    `&languageIsoCode=DE&validFrom=${heute}&validTo=${bis}`, "json");
  const ferien = liste
    .map((f) => ({ von: f.startDate, bis: f.endDate, name: (f.name.find((n) => n.language === "DE") || f.name[0]).text }))
    .filter((f) => f.bis >= heute && tageZwischen(f.von, f.bis) >= 2)   // einzelne freie Tage auslassen
    .sort((a, b) => a.von.localeCompare(b.von));
  if (!ferien.length) throw new Error("keine Ferientermine");
  const f = ferien[0];
  return f.von <= heute
    ? { name: f.name, wann: `jetzt · bis ${datumKurz(f.bis)}` }
    : { name: f.name, wann: `ab ${datumKurz(f.von)}` };
}

// Mondphasen nach Meeus (Astronomische Algorithmen, Kap. 49), auf wenige Minuten genau
function mondphase(k) {
  const voll = k % 1 !== 0, T = k / 1236.85, rad = Math.PI / 180, E = 1 - 0.002516 * T;
  const M = (2.5534 + 29.1053567 * k) * rad, Mm = (201.5643 + 385.81693528 * k + 0.0107582 * T * T) * rad;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T) * rad, Om = (124.7746 - 1.56375588 * k) * rad;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T;
  jde += (voll ? -0.40614 : -0.4072) * Math.sin(Mm) + (voll ? 0.17302 : 0.17241) * E * Math.sin(M)
    + (voll ? 0.01614 : 0.01608) * Math.sin(2 * Mm) + (voll ? 0.01043 : 0.01039) * Math.sin(2 * F)
    + (voll ? 0.00734 : 0.00739) * E * Math.sin(Mm - M) - (voll ? 0.00515 : 0.00514) * E * Math.sin(Mm + M)
    + (voll ? 0.00209 : 0.00208) * E * E * Math.sin(2 * M) - 0.00111 * Math.sin(Mm - 2 * F) - 0.00057 * Math.sin(Mm + 2 * F)
    + 0.00056 * E * Math.sin(2 * Mm + M) - 0.00042 * Math.sin(3 * Mm) + 0.00042 * E * Math.sin(M + 2 * F)
    + 0.00038 * E * Math.sin(M - 2 * F) - 0.00024 * E * Math.sin(2 * Mm - M) - 0.00017 * Math.sin(Om);
  return new Date((jde - 2440587.5) * 864e5);
}
function mond() {
  const heute = tagSchluessel(JETZT);
  const k0 = Math.floor((JETZT.getTime() / 864e5 + 2440587.5 - 2451550.09766) / 29.530588861) - 1;
  const termine = [];
  for (let k = k0; k < k0 + 4; k += 0.5) termine.push({ voll: k % 1 !== 0, tag: tagSchluessel(mondphase(k)) });
  const naechster = termine.find((t) => t.tag >= heute);
  const art = naechster.voll ? "Vollmond" : "Neumond";
  if (naechster.tag === heute) return { name: `${art} heute`, wann: "" };
  const voll = termine.find((t) => t.voll && t.tag > heute);
  return {
    name: naechster.voll ? "Zunehmender Mond" : "Abnehmender Mond",
    wann: `Vollmond ${datumKurz(voll.tag)}${naechster.voll ? " · " + inTagen(tageZwischen(heute, voll.tag)) : ""}`
  };
}

// ---------- Müllabfuhr (daten/muell.json, aus dem ZAW-Kalender) ----------
const KURZ = { "Restmülltonne": "Restmüll" };
function muell() {
  const alle = JSON.parse(fs.readFileSync(path.join(ORDNER, "daten", "muell.json"), "utf8"));
  const heute = tagSchluessel(JETZT);
  const vormittag = stunde(JETZT) < 10;
  const kommend = alle.filter((t) => t.datum > heute || (t.datum === heute && vormittag)).slice(0, 4);
  const termine = kommend.map((t, i) => {
    const abstand = tageZwischen(heute, t.datum);
    const datum = abstand === 0 ? "Heute" : abstand === 1 ? "Morgen" : `${wochentagKurz(t.datum)} ${tagMonat(t.datum)}`;
    return { datum, art: KURZ[t.art] || t.art, hervor: i === 0 };
  });
  const letzter = alle.at(-1)?.datum;
  const hinweis = !letzter || tageZwischen(heute, letzter) < 45 ? "ZAW-Kalender bald erneuern" : null;
  return { termine, hinweis };
}

// ---------- Zitat der Stunde ----------
function zitat() {
  const alle = JSON.parse(fs.readFileSync(path.join(ORDNER, "daten", "zitate.json"), "utf8"));
  const heute = tagSchluessel(JETZT);
  const tagImJahr = tageZwischen(heute.slice(0, 4) + "-01-01", heute);
  const jahr = Number(heute.slice(0, 4));
  return alle[((jahr * 366 + tagImJahr) * 24 + stunde(JETZT)) % alle.length];
}

// ---------- Zusammenbauen ----------
async function sicher(name, fn, ersatz) {
  try { return await fn(); } catch (e) { console.warn(`${name} nicht verfügbar: ${e.message}`); return ersatz; }
}

async function main() {
  const heute = tagSchluessel(JETZT);
  const naechstes = new Date(JETZT.getTime() + CFG.aktualisierung_minuten * 60000);
  const [w, b, ferien] = await Promise.all([
    sicher("Wetter", wetter, { wetter: null, sonne: null, tageslaenge: null }),
    sicher("Börse", boerse, null),
    sicher("Schulferien", schulferien, null)
  ]);
  const daten = {
    tag: wochentagLang(heute),
    datum: new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(ausSchluessel(heute)),
    stand: uhrzeit(JETZT),
    naechstes: uhrzeit(naechstes),
    ort: CFG.ort,
    wetter: w.wetter,
    sonne: w.sonne,
    muell: muell(),
    boerse: b,
    kalender: { feiertag: feiertag(), ferien, tageslaenge: w.tageslaenge, mond: mond() },
    zitat: zitat()
  };

  const vorlage = fs.readFileSync(path.join(ORDNER, "vorlage", "dashboard.html"), "utf8");
  const json = JSON.stringify(daten).replace(/</g, "\\u003c");
  const html = vorlage.replace("/*DATEN*/null", () => json);

  const out = path.join(ORDNER, "out");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "daten.json"), JSON.stringify(daten, null, 1));

  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1072, height: 1448 } });
    const fehler = [];
    page.on("pageerror", (e) => fehler.push(e.message));
    await page.setContent(html, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForFunction(() => window.FERTIG === true, null, { timeout: 30000 });
    if (fehler.length) throw new Error("Fehler in der Vorlage: " + fehler.join("; "));
    const roh = await page.locator("#scr").screenshot();
    const sharp = require("sharp");
    await sharp(roh)
      .resize(CFG.bild_breite, CFG.bild_hoehe, { fit: "fill" })
      .grayscale()
      .toColourspace("b-w")
      .png({ compressionLevel: 9 })
      .toFile(path.join(out, "dashboard.png"));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(out, "index.html"), `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Kindle-Dashboard</title>
<style>body{margin:0;background:#222;display:grid;place-items:center;min-height:100vh;font:14px system-ui;color:#aaa}
img{max-width:min(100vw,540px);height:auto;background:#fff}</style></head>
<body><div><img src="dashboard.png?v=${Date.now()}" alt="Kindle-Dashboard"><p>Erzeugt ${daten.tag}, ${daten.datum}, ${daten.stand} Uhr</p></div></body></html>`);
  console.log(`Fertig: out/dashboard.png (${CFG.bild_breite}×${CFG.bild_hoehe}), Stand ${daten.stand}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
