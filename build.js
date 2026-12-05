// Kindle-Dashboard: holt Wetter, Börse, Nachrichten, Müllabfuhr und Zitat,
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
  else if (u.host.includes("sportschau")) datei = "sportschau.xml";
  else if (u.pathname.includes("/ausland/")) datei = "tagesschau-ausland.xml";
  else datei = "tagesschau.xml";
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
    sonne: { auf: ohneNull(T.sunrise[0].slice(11, 16)), unter: ohneNull(T.sunset[0].slice(11, 16)) }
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

// ---------- Nachrichten (RSS) ----------
function entities(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}
const NEWS_LINKS = []; // nur zur Kontrolle in out/daten.json

// Meldungen eines Feeds, ohne Videos, Sendungen und Schaltgespräche
async function feed(url) {
  const xml = await holen(url, "text");
  const liste = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const roh = m[0].match(/<title>([\s\S]*?)<\/title>/);
    const link = ((m[0].match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "").trim();
    if (!roh) continue;
    const t = entities(roh[1]);
    if (!t) continue;
    if (/multimedia|video|audio|livestream|podcast|liveticker/i.test(link)) continue;
    if (/^(jetzt )?live\b/i.test(t)) continue;
    if (/^(tagesschau|tagesthemen|nachtmagazin|tagesschau24|sportschau)\b/i.test(t)) continue;
    if (/^[^,]{3,40}, [^,]{2,40}, (über|zu|zur|zum) /.test(t)) continue;
    liste.push({ t, link });
    if (liste.length >= 6) break;
  }
  return liste;
}

// Rubriken im Wechsel: Politik, Ausland, Sport, Politik, Ausland, Sport …
async function nachrichten() {
  const rubriken = await Promise.all(CFG.nachrichten.map(async (r) => {
    try { return { rubrik: r.rubrik, liste: await feed(r.url) }; }
    catch (e) { console.warn(`Nachrichten ${r.rubrik}: ${e.message}`); return { rubrik: r.rubrik, liste: [] }; }
  }));
  const news = [], gesehen = new Set();
  for (let runde = 0; runde < 6 && news.length < 6; runde++) {
    for (const r of rubriken) {
      const eintrag = r.liste.filter((x) => !gesehen.has(x.t))[0];
      if (!eintrag || news.length >= 6) continue;
      gesehen.add(eintrag.t);
      news.push({ rubrik: r.rubrik, text: eintrag.t });
      NEWS_LINKS.push(eintrag.link);
    }
  }
  if (!news.length) throw new Error("keine Meldungen");
  return news;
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
  const [w, b, n] = await Promise.all([
    sicher("Wetter", wetter, { wetter: null, sonne: null }),
    sicher("Börse", boerse, null),
    sicher("Nachrichten", nachrichten, [])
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
    news: n,
    news_links: NEWS_LINKS,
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
