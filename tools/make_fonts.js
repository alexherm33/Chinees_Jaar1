// Maakt de lettertypes in site/fonts/, zodat de site niets meer bij Google Fonts ophaalt.
// - Figtree (gewone tekst): de bestanden zoals Google ze aanbiedt (latin en latin-ext).
// - Noto Serif SC (Chinese tekens): alleen de tekens die in de site staan (site/index.html, site/404.html,
//   site/data/restaurant.json), in gewicht 500 en 700. De uitspraaktabel HZPY (~3800 tekens, alleen gegevens) telt
//   niet mee. Tekens die niet in de subset zitten (bv. in het woordenboek bij Opzoeken) toont de browser met een
//   ander Chinees lettertype. Per gewicht een paar bestanden, elk met een unicode-range: de browser laadt alleen
//   wat hij nodig heeft.
// Schrijft site/fonts/fonts.css, de .woff2-bestanden, chars.txt (de tekens in de subset) en de licenties (OFL).
// Opnieuw draaien als er nieuwe Chinese tekens in de site komen: node tools/make_fonts.js
// (de rooktest controleert dat alle tekens in chars.txt staan). Werkt met Node 18 of nieuwer.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "site", "fonts");
// Google geeft alleen woff2 aan een moderne browser
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

// de tekens voor Noto Serif SC: alle Chinese tekens en Chinese leestekens in de site
function siteChars() {
  const files = ["site/index.html", "site/404.html", "site/data/restaurant.json"];
  const text = files.map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n")
    .split("\n").filter((l) => !/^const HZPY/.test(l)).join("\n");
  const set = new Set([...text].filter((c) => /[\p{Script=Han}　-〿！-～]/u.test(c)));
  return [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join("");
}

async function get(url, bin) {
  const r = await fetch(url, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`${r.status} voor ${url}`);
  return bin ? Buffer.from(await r.arrayBuffer()) : r.text();
}

// @font-face-blokken uit Google's CSS: [{subset, weight, url, range}]
function faces(css) {
  const out = [];
  const re = /(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*{([^}]*)}/g;
  let m;
  while ((m = re.exec(css))) {
    const b = m[2];
    out.push({
      subset: m[1] || "",
      weight: (b.match(/font-weight:\s*(\d+)/) || [])[1],
      url: (b.match(/url\(([^)]+)\)/) || [])[1],
      range: (b.match(/unicode-range:\s*([^;]+);/) || [])[1] || "",
    });
  }
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (f.endsWith(".woff2")) fs.unlinkSync(path.join(OUT, f));
  let css = "/* Gemaakt door tools/make_fonts.js: niet met de hand aanpassen. Licenties: OFL-*.txt */\n";

  // Beide zijn variabele lettertypes: één bestand bevat alle gewichten (font-weight als bereik)

  // Figtree: alleen latin en latin-ext (Nederlands, pinyin met tonen), gewicht 400 tot 800
  const fig = faces(await get("https://fonts.googleapis.com/css2?family=Figtree:wght@400..800&display=swap"))
    .filter((x) => x.subset === "latin" || x.subset === "latin-ext");
  if (fig.length !== 2) throw new Error("Figtree: latin en latin-ext verwacht");
  for (const x of fig) {
    const name = `figtree-${x.subset}.woff2`;
    fs.writeFileSync(path.join(OUT, name), await get(x.url, true));
    css += `@font-face{font-family:"Figtree";font-style:normal;font-weight:400 800;font-display:swap;src:url(${name}) format("woff2");unicode-range:${x.range}}\n`;
  }

  // Noto Serif SC: de tekens van de site in stukken (Google weigert een te lange text=), gewicht 500 tot 700
  const chars = siteChars(), list = [...chars], PART = 400;
  for (let p = 0; p * PART < list.length; p++) {
    const part = list.slice(p * PART, (p + 1) * PART);
    const noto = faces(await get(`https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@500..700&display=swap&text=${encodeURIComponent(part.join(""))}`));
    if (noto.length !== 1) throw new Error("Noto Serif SC: één bestand verwacht");
    const name = `noto-serif-sc-${p + 1}.woff2`;
    fs.writeFileSync(path.join(OUT, name), await get(noto[0].url, true));
    const range = part.map((c) => "U+" + c.codePointAt(0).toString(16)).join(",");
    css += `@font-face{font-family:"Noto Serif SC";font-style:normal;font-weight:500 700;font-display:swap;src:url(${name}) format("woff2");unicode-range:${range}}\n`;
  }
  fs.writeFileSync(path.join(OUT, "fonts.css"), css);
  fs.writeFileSync(path.join(OUT, "chars.txt"), chars + "\n");

  // licenties (SIL Open Font License 1.1)
  for (const [dir, name] of [["figtree", "Figtree"], ["notoserifsc", "NotoSerifSC"]])
    fs.writeFileSync(path.join(OUT, `OFL-${name}.txt`), await get(`https://raw.githubusercontent.com/google/fonts/main/ofl/${dir}/OFL.txt`));

  const size = fs.readdirSync(OUT).filter((f) => f.endsWith(".woff2"))
    .map((f) => `${f} ${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} kB`);
  console.log(`${[...chars].length} Chinese tekens in de subset\n` + size.join("\n"));
})().catch((e) => { console.error(e.message); process.exit(1); });
