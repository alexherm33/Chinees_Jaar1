// Offline-ondersteuning voor de flashcards.
// - De pagina zelf: eerst het netwerk (zodat updates meteen binnenkomen), anders de bewaarde versie.
// - Audio: meteen de bewaarde versie afspelen, en op de achtergrond kijken of er een nieuwe opname is
//   (hoogstens één keer per uur per bestand). Een verbeterde opname komt zo één keer afspelen later binnen.
// - strokes.json, iconen en lettertypes (fonts/): bewaarde versie meteen, op de achtergrond bijwerken.
// - Woordenboek (dict/*.json): pas bewaard als je een woord opzoekt, daarna werkt dat stukje ook offline.
// Verander CORE_CACHE (v1 -> v2) als je de lijst CORE aanpast.
const CORE_CACHE = "hanzi-core-v10", AUDIO = "hanzi-audio", FONTS = "hanzi-fonts", DICT = "hanzi-dict";
const CORE = ["./", "strokes.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

// Lettertypes (fonts/, eigen server): fonts.css en elk bestand dat erin staat, zodat alles ook offline werkt.
// Zo hoeft deze lijst niet mee te veranderen als tools/make_fonts.js andere bestanden maakt.
async function cacheFonts() {
  const r = await fetch("fonts/fonts.css", { cache: "no-cache" });
  if (!r.ok) return;
  const css = await r.clone().text(), c = await caches.open(FONTS);
  await c.put("fonts/fonts.css", r);
  await c.addAll([...new Set([...css.matchAll(/url\(([^)]+)\)/g)].map(m => "fonts/" + m[1]))]);
}
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CORE_CACHE).then(c => c.addAll(CORE))
    .then(() => cacheFonts().catch(() => {}))
    .then(() => self.skipWaiting()));
});
// vroeger kwamen de lettertypes van Google Fonts: die bewaarde bestanden weggooien
async function dropGoogleFonts() {
  if (!(await caches.has(FONTS))) return;
  const c = await caches.open(FONTS);
  for (const req of await c.keys()) if (new URL(req.url).origin !== location.origin) await c.delete(req);
}
// Opnames die veranderd (of weggevallen) zijn: bij het activeren van deze versie uit de cache
// halen, zodat de nieuwe opname meteen gebruikt wordt. De rest van de offline audio blijft staan.
// Bij een volgende wijziging: deze lijst vervangen door de bestanden die dan veranderen.
const AUDIO_STALE = ["fu2", "zi3", "jiang1", "gang4", "rang2", "tun2", "huang4", "geng4", "xiong4",
  "hai4", "he1", "ge3", "luo3", "nao2", "pei1", "zeng4", "zang1"].map(s => `/audio/py-${s}.mp3`);
async function dropStaleAudio() {
  if (!(await caches.has(AUDIO))) return;
  const c = await caches.open(AUDIO);
  for (const req of await c.keys())
    if (AUDIO_STALE.some(p => new URL(req.url).pathname.endsWith(p))) await c.delete(req);
}
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("hanzi-core") && k !== CORE_CACHE).map(k => caches.delete(k))))
    .then(dropStaleAudio)
    .then(dropGoogleFonts)
    .catch(() => {})
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.includes("/audio/")) e.respondWith(audio(req, e));
    else if (url.pathname.includes("/dict/")) e.respondWith(fresh(req, DICT));   // woordenboek: per stukje bewaard zodra je het gebruikt
    else if (url.pathname.includes("/fonts/")) e.respondWith(fresh(req, FONTS));
    else if (req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html")) e.respondWith(page(req));
    else e.respondWith(fresh(req, CORE_CACHE));
  }
});

async function page(req) {
  const c = await caches.open(CORE_CACHE);
  const net = fetch(req).then(r => { if (r.ok) c.put("./", r.clone()); return r; });
  const cached = await c.match("./");
  if (!cached) return net.catch(() => Response.error());
  // traag netwerk: na 3 seconden de bewaarde versie tonen
  return Promise.race([net.catch(() => cached), new Promise(res => setTimeout(() => res(cached), 3000))]);
}

async function fresh(req, name) {
  const c = await caches.open(name), hit = await c.match(req);
  const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; })
    .catch(() => hit || Response.error());
  return hit || net;
}

// Audio-elementen vragen vaak een stukje (Range). Uit de cache geven we dat stukje zelf terug (206).
const checked = new Map();
async function refreshAudio(c, key) {
  const now = Date.now();
  if (now - (checked.get(key) || 0) < 3600e3) return;
  checked.set(key, now);
  try {
    // "no-cache": de browser vraagt de server of het bestand veranderd is (meestal een klein 304-antwoord)
    const r = await fetch(key, { cache: "no-cache" });
    if (r.ok) await c.put(key, r);
  } catch (e) {}
}
async function audio(req, evt) {
  const c = await caches.open(AUDIO), key = req.url.split("#")[0];
  let res = await c.match(key);
  if (res) evt.waitUntil(refreshAudio(c, key));
  else {
    let r;
    try { r = await fetch(key, { cache: "no-cache" }); } catch (e) { return Response.error(); }
    if (!r.ok) return r;
    await c.put(key, r.clone());
    res = r;
  }
  const range = req.headers.get("range");
  if (!range) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength, m = /bytes=(\d*)-(\d*)/.exec(range);
  let s = 0, end = size - 1;
  if (m && m[1] !== "") { s = +m[1]; if (m[2] !== "") end = Math.min(+m[2], size - 1); }
  else if (m && m[2] !== "") s = Math.max(0, size - +m[2]);
  return new Response(buf.slice(s, end + 1), { status: 206, headers: {
    "Content-Type": "audio/mpeg", "Content-Range": `bytes ${s}-${end}/${size}`,
    "Content-Length": String(end - s + 1), "Accept-Ranges": "bytes" } });
}
