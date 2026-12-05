// Maakt site/data/restaurant.json: de producten en een vaste lijst bestellingen voor Jiaojiao's Restaurant.
// Draaien: node tools/make_restaurant.js (altijd dezelfde lijst: vaste toevalsgenerator).
// tools/make_audio.py neemt elke bestelling op als audio/r-<id>.mp3 (en -slow).
const fs = require("fs"), path = require("path");
// producten: woord uit de woordenlijst (thema Eten en drinken), maatwoord en het Nederlands bij 1 en bij meer
const P = [
  {id:"cha",      word:"w71", hz:"茶",   py:"chá",      mw:"杯", mwpy:"bēi",  one:"een kop thee",          many:"koppen thee",         noun:"thee"},
  {id:"kafei",    word:"w70", hz:"咖啡", py:"kāfēi",    mw:"杯", mwpy:"bēi",  one:"een kop koffie",        many:"koppen koffie",       noun:"koffie"},
  {id:"shui",     word:"w77", hz:"水",   py:"shuǐ",     mw:"杯", mwpy:"bēi",  one:"een glas water",        many:"glazen water",        noun:"water"},
  {id:"kele",     word:"w76", hz:"可乐", py:"kělè",     mw:"瓶", mwpy:"píng", one:"een fles cola",         many:"flessen cola",        noun:"cola"},
  {id:"tang",     word:"w68", hz:"汤",   py:"tāng",     mw:"碗", mwpy:"wǎn",  one:"een kom soep",          many:"kommen soep",         noun:"soep"},
  {id:"mifan",    word:"w73", hz:"米饭", py:"mǐfàn",    mw:"碗", mwpy:"wǎn",  one:"een kom rijst",         many:"kommen rijst",        noun:"rijst"},
  {id:"miantiao", word:"w80", hz:"面条", py:"miàntiáo", mw:"碗", mwpy:"wǎn",  one:"een kom noedels",       many:"kommen noedels",      noun:"noedels"},
  {id:"jiaozi",   word:"w81", hz:"饺子", py:"jiǎozi",   mw:"个", mwpy:"gè",   one:"een dumpling",          many:"dumplings",           noun:"dumplings"},
  {id:"baozi",    word:"w82", hz:"包子", py:"bāozi",    mw:"个", mwpy:"gè",   one:"een gestoomd broodje",  many:"gestoomde broodjes",  noun:"gestoomde broodjes"},
];
const NUM = [null, "一", "两", "三", "四", "五"], NUMNL = [null, "een", "twee", "drie", "vier", "vijf"];
// 一: yí voor een 4e toon (个 gè), anders yì; 2 is altijd 两 liǎng
const numPy = (n, p) => n===1 ? (p.mwpy==="gè" ? "yí" : "yì") : [null, null, "liǎng", "sān", "sì", "wǔ"][n];
const part = (p, n) => ({hz: NUM[n] + p.mw + p.hz, py: `${numPy(n, p)} ${p.mwpy} ${p.py}`, nl: n===1 ? p.one : `${NUMNL[n]} ${p.many}`});
const PAT = [
  {hz: x => `我要${x}。`,   py: x => `Wǒ yào ${x}.`,        nl: x => `Ik wil ${x}.`},
  {hz: x => `请给我${x}。`, py: x => `Qǐng gěi wǒ ${x}.`,   nl: x => `Geef me alsjeblieft ${x}.`},
];
let seed = 20261205; const rnd = n => { seed = (seed*1103515245 + 12345) % 2147483648; return seed % n; };
const orders = [], seen = new Set();
function add(level, items, pat, neg){
  const ps = items.map(it => part(P.find(p=>p.id===it.product), it.quantity));
  const join = (k, sep) => ps.map(x=>x[k]).join(sep);
  let hz = PAT[pat].hz(join("hz", "和")), py = PAT[pat].py(join("py", " hé ")), nl = PAT[pat].nl(join("nl", " en "));
  if(neg){ const q = P.find(p=>p.id===neg); hz = hz.replace(/。$/, `，不要${q.hz}。`); py = py.replace(/\.$/, `, bú yào ${q.py}.`); nl = nl.replace(/\.$/, `, geen ${q.noun}.`); }
  if(seen.has(hz)) return false; seen.add(hz);
  orders.push({id: orders.length + 1, level, hz, py, nl, items, ...(neg ? {not: neg} : {})});
  return true;
}
// niveau 1: 1 product, 1 stuk (elk product met beide zinnen)
for(const p of P) for(const pat of [0, 1]) add(1, [{product:p.id, quantity:1}], pat);
// niveau 2: 1 product, 2 tot 5 stuks (3 per product)
for(const p of P){ const qs = [2,3,4,5]; for(let k=0; k<3; k++){ const q = qs.splice(rnd(qs.length), 1)[0]; add(2, [{product:p.id, quantity:q}], (k + P.indexOf(p)) % 2); } }
// niveau 3: 2 producten (liefst een drankje en eten), en 10 keer "..., 不要 ..." (geen ...)
const drink = P.slice(0, 4), food = P.slice(4);
while(orders.filter(o=>o.level===3 && !o.not).length < 25){
  const a = rnd(3) ? drink[rnd(drink.length)] : food[rnd(food.length)], b = food[rnd(food.length)];
  if(a===b) continue;
  const its = [{product:b.id, quantity:1 + rnd(3)}, {product:a.id, quantity:1 + rnd(3)}];
  add(3, rnd(2) ? its : its.reverse(), rnd(2));
}
while(orders.filter(o=>o.not).length < 10){
  const a = P[rnd(P.length)], others = (drink.includes(a) ? drink : food).filter(p => p!==a), not = others[rnd(others.length)];
  add(3, [{product:a.id, quantity:1 + rnd(3)}], 0, not.id);
}
const out = {note: "Gemaakt met tools/make_restaurant.js. Audio: audio/r-<id>.mp3 en r-<id>-slow.mp3.",
  products: P.map(({id, word, hz, py, mw, mwpy, noun}) => ({id, word, hz, py, mw, mwpy, nl: noun})), orders};
fs.writeFileSync(path.join(__dirname, "..", "site", "data", "restaurant.json"), JSON.stringify(out, null, 1) + "\n");
console.log(orders.length, "bestellingen:", [1,2,3].map(l => orders.filter(o=>o.level===l).length).join(" / "));
