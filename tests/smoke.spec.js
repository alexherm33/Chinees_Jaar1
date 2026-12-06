// Rooktest voor de site. Draait in GitHub Actions voor elke publicatie (zie .github/workflows/pages.yml):
// mislukt hij, dan gaat er niets online. Nieuwe onderdelen van de site krijgen hier altijd een controle bij.
//
// Lokaal: npm install, npx playwright install chromium, npx playwright test
// Zonder site/audio (die maakt GitHub) slaat de test de audiocontrole over en negeert hij ontbrekende mp3's.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const SITE = path.join(__dirname, "..", "site");
const HAVE_AUDIO = fs.existsSync(path.join(SITE, "audio"));

// ---------- voor elke test: geen intro, testhaakje aan, niets naar buiten, fouten verzamelen ----------
let errors = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  await page.addInitScript(() => {
    try {
      localStorage.setItem("hz-intro", "1"); // geen uitleg bij het eerste bezoek
      localStorage.setItem("hz-test", "1"); // window.__hz: de test mag de app bekijken
      // Lichte modus: geen vraag "Gaat het traag?" (de testcomputer kan traag zijn) ...
      if (!localStorage.getItem("hz-liteask")) localStorage.setItem("hz-liteask", "no");
      // ... en geen venster "Level omhoog" midden in een andere test (de XP-tests zetten dit zelf terug)
      if (!localStorage.getItem("hz-xp")) localStorage.setItem("hz-xp", JSON.stringify({ xp: 0, day: -1, per: {}, shown: 999, acc: "" }));
    } catch (e) {}
    // ... en een gewoon toestel (geen databesparing, genoeg geheugen), zodat Automatisch = uit, ook op de server van GitHub.
    // Een test kan dit daarna met een eigen addInitScript veranderen (configurable).
    Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 8, configurable: true });
    Object.defineProperty(Navigator.prototype, "connection", { get: () => ({ saveData: false }), configurable: true });
  });
  // alles buiten de eigen server (Cloudflare-statistieken, MyMemory) leeg beantwoorden:
  // geen bezoekjes in de statistieken en geen afhankelijkheid van andere diensten
  await page.route((url) => url.hostname !== "localhost", (route) => {
    const u = route.request().url();
    route.fulfill({ status: 200, body: "", contentType: u.includes(".js") ? "text/javascript" : "text/css" });
  });
  page.on("pageerror", (e) => errors.push(`uncaught: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const where = (m.location() && m.location().url) || "";
    if (!HAVE_AUDIO && where.includes("/audio/")) return; // lokaal zonder opnames
    errors.push(`console: ${m.text()}${where ? ` (${where})` : ""}`);
  });
});
test.afterEach(async () => {
  expect(errors, "fouten in de console of niet-opgevangen fouten").toEqual([]);
});

// ---------- hulpjes ----------
async function open(page) {
  await page.goto("/");
  await expect(page.locator("#tabs [data-tab]")).toHaveCount(5);
}
const tab = (page, k) => page.locator(`#tabs [data-tab="${k}"]`).click();
const exv = (page) => page.locator("#v-ex");

// het zichtbare deel van de pagina (kaarten of oefening) moet inhoud hebben
async function expectContent(page, label) {
  const view = page.locator("#v-cards:visible, #v-ex:visible").first();
  await expect(view, `${label}: geen inhoud`).toBeVisible();
  await expect.poll(async () => (await view.innerText()).trim().length, { message: `${label}: geen inhoud` }).toBeGreaterThan(20);
}

// Memory: kaarten twee aan twee omdraaien tot alle paren gevonden zijn.
// Eerst de nieuwe kaart, dan de vaste: zo draait een fout paar van daarvoor meteen terug.
async function solveMemory(page) {
  const cards = exv(page).locator("[data-mc]");
  const n = await cards.count();
  const done = (i) => cards.nth(i).evaluate((e) => e.classList.contains("done"));
  for (let a = 0; a < n; a++) {
    if (await done(a)) continue;
    for (let b = a + 1; b < n; b++) {
      if (await done(b)) continue;
      await cards.nth(b).click();
      await cards.nth(a).click();
      if (await done(a)) break;
    }
  }
}

// Wereld: op de bol tikken (eerst het midden, dan rondom) tot er een antwoord is (op de zee tikken telt niet)
async function tapGlobe(page) {
  const cv = exv(page).locator("#geocv");
  await cv.scrollIntoViewIfNeeded();
  const box = await cv.boundingBox();
  const fb = exv(page).locator("#fb");
  const pts = [[0.5, 0.5]];
  for (const r of [0.12, 0.24, 0.34]) for (let k = 0; k < 8; k++) pts.push([0.5 + r * Math.cos((k * Math.PI) / 4), 0.5 + r * Math.sin((k * Math.PI) / 4)]);
  for (const [x, y] of pts) {
    if (x > 0.75) continue; // rechts staan de knoppen + - Reset
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    if ((await fb.innerText()).trim()) return;
  }
}

// Bouw het teken: de delen van het teken dat nu gevraagd wordt (in de juiste volgorde)
const bouwParts = (page) => page.evaluate(() => JSON.parse(window.__hz("JSON.stringify(ex.items[ex.i].parts.map(p=>p.c))")));
const bouwTile = (page, c) => exv(page).locator("[data-btile]").filter({ has: page.locator(".hz", { hasText: c }) }).first(); // .first(): 朋 = 月 + 月
async function bouwSolve(page) {
  for (const c of await bouwParts(page)) await bouwTile(page, c).click();
  await expect(exv(page).locator("#bbig")).toBeVisible();
}

// een oefening tot het einde spelen; juist of fout maakt niet uit
async function playToEnd(page, label) {
  const ex = exv(page);
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    if (await ex.locator(".res").count()) return;
    const next = ex.locator("#exnext");
    if (await next.isVisible()) { await next.click(); continue; }
    const opt = ex.locator(".opt:not([disabled])").first();
    if (await opt.count()) { await opt.click(); continue; }
    const py = ex.locator("#pyin:not([disabled])");
    if (await py.count()) { await py.fill("ni3"); await py.press("Enter"); continue; }
    const tok = ex.locator("[data-tok]").first();
    if (await tok.count()) { await tok.click(); continue; }
    const show = ex.locator("#puzshow");
    if (await show.isVisible()) { await show.click(); continue; }
    if (await ex.locator("[data-mc]:not(.done)").count()) { await solveMemory(page); continue; }
    const cv = ex.locator("#geocv");
    if (await cv.isVisible() && !(await ex.locator("#fb").innerText()).trim()) { await tapGlobe(page); continue; }
    await page.waitForTimeout(150);
  }
  throw new Error(`${label}: geen eindscherm`);
}

// ---------- 1. de pagina laadt ----------
test("pagina laadt zonder fouten", async ({ page }) => {
  await open(page);
  await expectContent(page, "Vandaag");
  await page.waitForTimeout(1000); // fouten die pas na het laden komen
});

// ---------- 2. alle tabbladen en onderdelen ----------
test("elk tabblad en onderdeel toont inhoud", async ({ page }) => {
  await open(page);
  for (const [k, name] of [["today", "Vandaag"], ["oef", "Oefenen"], ["zin", "Zinnen"], ["spel", "Spelen"], ["dict", "Opzoeken"]]) {
    await tab(page, k);
    await expectContent(page, name);
  }
  const SUB = [
    ["oef", "data-view", [["cards", "Kaarten"], ["test", "Toets"], ["listen", "Luisteren"], ["tones", "Tonen"], ["type", "Typen"], ["num", "Getallen"], ["print", "Oefenblad"], ["exam", "Examen"]]],
    ["zin", "data-zview", [["read", "Lezen"], ["role", "Rollenspel"], ["gram", "Grammatica"]]],
    ["spel", "data-gview", [["woord", "Woord van de dag"], ["mem", "Memory"], ["puz", "Zinpuzzel"], ["geo", "Wereld"], ["bouw", "Bouw het teken"], ["rest", "Restaurant"]]],
  ];
  for (const [k, attr, subs] of SUB) {
    await tab(page, k);
    for (const [v, name] of subs) {
      const b = page.locator(`[${attr}="${v}"]`).first();
      await expect(b, `knop ${name}`).toHaveText(name);
      await b.click();
      await expect(page.locator(`[${attr}="${v}"]`).first()).toHaveAttribute("aria-pressed", "true");
      await expectContent(page, name);
      if (v === "cards") await expect(page.locator("#front")).not.toBeEmpty();
      if (v === "geo") await expect(page.locator("#geocv")).toBeVisible({ timeout: 20_000 }); // kaart geladen
    }
  }
});

// ---------- 3. elke oefening één keer tot het eindscherm ----------
const EXERCISES = [
  ["Vandaag", "today", null],
  ["Toets", "oef", '[data-view="test"]'],
  ["Luisteren", "oef", '[data-view="listen"]'],
  ["Typen", "oef", '[data-view="type"]'],
  ["Getallen", "oef", '[data-view="num"]'],
  ["Grammatica", "zin", '[data-zview="gram"]'],
  ["Memory", "spel", '[data-gview="mem"]'],
  ["Zinpuzzel", "spel", '[data-gview="puz"]'],
  ["Wereld", "spel", '[data-gview="geo"]'],
];
for (const [name, k, sub] of EXERCISES) {
  test(`oefening ${name}: alle vragen tot het eindscherm`, async ({ page }) => {
    await open(page);
    await tab(page, k);
    if (sub) await page.locator(sub).first().click();
    const start = exv(page).locator("#exstart");
    await expect(start, `${name}: startknop`).toBeEnabled();
    await start.click();
    await playToEnd(page, name);
    await expect(exv(page).locator(".res h2")).toBeVisible();
  });
}

// ---------- 4. alle opnames bestaan ----------
test("alle audiobestanden bestaan", async ({ page }) => {
  test.skip(!HAVE_AUDIO && !process.env.CI, "geen site/audio (die maakt GitHub)");
  await open(page);
  const urls = JSON.parse(await page.evaluate(() => window.__hz("audioUrls().then(JSON.stringify)")));
  expect(urls.length, "lijst met opnames").toBeGreaterThan(1000);
  // dezelfde soorten als in de app: tekens, woorden, zinnen, klankentabel, voorbeeldtonen, getallen
  for (const re of [/^audio\/c\d+\.mp3$/, /^audio\/c\d+-slow\.mp3$/, /^audio\/s\d+-\d+\.mp3$/, /^audio\/py-/, /^audio\/t[1-4]\.mp3$/, /^audio\/n-/]) {
    expect(urls.some((u) => re.test(u)), `opnames die passen bij ${re}`).toBe(true);
  }
  const missing = urls.filter((u) => !fs.existsSync(path.join(SITE, u))).map((u) => u.slice(6));
  expect(missing, `${missing.length} opnames ontbreken: ${missing.slice(0, 200).join(", ")}${missing.length > 200 ? " ..." : ""}`).toEqual([]);
});

// ---------- 5. Opzoeken ----------
test("Opzoeken geeft de juiste woorden", async ({ page }) => {
  await open(page);
  await tab(page, "dict");
  const res = page.locator("#dres");
  const hz = () => res.locator(".dhz").allInnerTexts();
  async function search(lang, text) {
    await page.locator(`[data-dlang="${lang}"]`).click();
    await page.locator("#dq").fill(text);
  }
  await search("nl", "kat");
  await expect.poll(async () => (await hz()).slice(0, 3), { message: "kat: 猫 in de eerste 3" }).toContain("猫");
  const kat = await res.innerText();
  expect(kat, "kat: geen vulgaire woorden").not.toMatch(/淫穴|蜜穴/);
  await search("nl", "appel");
  await expect.poll(async () => (await hz())[0], { message: "appel: 苹果 eerst" }).toBe("苹果");
  await search("zh", "mingzi");
  await expect.poll(async () => (await hz())[0], { message: "mingzi: 名字" }).toBe("名字");
  await search("zh", "中國");
  await expect.poll(async () => (await hz())[0], { message: "中國: 中国" }).toBe("中国");
});

// ---------- 6. Rollenspel met nagemaakte spraakherkenning ----------
test("Rollenspel: juiste zin is goed, een fout teken niet", async ({ page }) => {
  await page.addInitScript(() => {
    // geeft altijd window.__fakeHeard terug, als eindresultaat
    class FakeSR {
      start() {
        setTimeout(() => {
          const alt = [{ transcript: window.__fakeHeard || "", confidence: 0.9 }];
          alt.isFinal = true;
          if (this.onresult) this.onresult({ results: [alt], resultIndex: 0 });
          setTimeout(() => this.onend && this.onend(), 20);
        }, 50);
      }
      stop() {}
      abort() {}
    }
    window.SpeechRecognition = FakeSR;
    window.webkitSpeechRecognition = FakeSR;
  });
  await open(page);
  await tab(page, "zin");
  await page.locator('[data-zview="role"]').first().click();
  await exv(page).locator("#exstart").click();
  const go = page.locator("#rpgo");
  // de app spreekt eerst: wachten (of Verder) tot het jouw beurt is
  await expect(async () => {
    if ((await go.innerText()).includes("Verder")) await go.click();
    await expect(go).toContainText("Spreek", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  const want = (await page.locator("#rppanel .zh").innerText()).trim();
  const first = [...want].find((c) => /\p{Script=Han}/u.test(c));
  const wrong = want.replace(first, first === "猫" ? "狗" : "猫");

  await page.evaluate((t) => { window.__fakeHeard = t; }, wrong);
  await go.click();
  await expect(page.locator("#fb")).toContainText("Nog niet helemaal");
  await expect(page.locator("#fb")).not.toContainText("Goed gezegd");

  await page.evaluate((t) => { window.__fakeHeard = t; }, want);
  await go.click();
  await expect(page.locator("#fb")).toContainText("Goed gezegd");
});

// ---------- 7. gsm ----------
test.describe("gsm (375 x 812)", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  test("Kaarten: woord en Draai om zichtbaar zonder scrollen, niet te breed", async ({ page }) => {
    await open(page);
    await tab(page, "oef");
    await page.locator('[data-view="cards"]').click();
    const word = page.locator("#front").locator(".prompt, .hz").first();
    await expect(word).toBeVisible();
    await expect(page.locator("#flipbtn")).toHaveText("Draai om");
    const m = await page.evaluate(() => {
      const tb = document.getElementById("tabs"), fixed = getComputedStyle(tb).position === "fixed";
      const bottom = fixed ? tb.getBoundingClientRect().top : innerHeight;
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { scrollY, bottom, word: r("#front .prompt, #front .hz"), flip: r("#flipbtn"), sw: document.documentElement.scrollWidth, iw: innerWidth };
    });
    expect(m.scrollY, "pagina niet gescrold").toBe(0);
    expect(m.word.top, "woord boven in beeld").toBeGreaterThanOrEqual(0);
    expect(m.word.bottom, "woord niet achter de tabbalk").toBeLessThanOrEqual(m.bottom);
    expect(m.flip.bottom, "Draai om niet achter de tabbalk").toBeLessThanOrEqual(m.bottom);
    expect(m.sw, "pagina niet breder dan het scherm").toBeLessThanOrEqual(m.iw);
  });

  test("Bouw het teken: vraag past zonder scrollen", async ({ page }) => {
    await page.goto("/#spelen/bouw");
    await exv(page).locator("#exstart").click();
    await expect(exv(page).locator("[data-btile]")).toHaveCount(6);
    const m = await page.evaluate(() => {
      const tb = document.getElementById("tabs"), fixed = getComputedStyle(tb).position === "fixed";
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { bottom: fixed ? tb.getBoundingClientRect().top : innerHeight, top: r("#v-ex .prompt").top, tiles: r("#v-ex .btiles").bottom, sw: document.documentElement.scrollWidth, iw: innerWidth };
    });
    expect(m.top, "betekenis in beeld").toBeGreaterThanOrEqual(0);
    expect(m.tiles, "tegels niet achter de tabbalk").toBeLessThanOrEqual(m.bottom);
    expect(m.sw, "pagina niet breder dan het scherm").toBeLessThanOrEqual(m.iw);
    // na een juist antwoord: het grote teken en Volgende ook zonder scrollen
    await bouwSolve(page);
    const nb = await page.evaluate(() => document.getElementById("exnext").getBoundingClientRect().bottom);
    expect(nb, "Volgende niet achter de tabbalk").toBeLessThanOrEqual(m.bottom);
    expect(await page.evaluate(() => scrollY), "pagina niet gescrold").toBe(0);
  });

  test("Restaurant: toonbank en Serveer zonder scrollen", async ({ page }) => {
    await page.goto("/#spelen/restaurant");
    await exv(page).locator("#exstart").click();
    await expect(exv(page).locator("[data-rprod]")).toHaveCount(9);
    const m = await page.evaluate(() => {
      const tb = document.getElementById("tabs"), r = (s) => document.querySelector(s).getBoundingClientRect();
      return { bottom: tb.getBoundingClientRect().top, cust: r(".rcust").top, serve: r("#rserve").bottom, qty: r(".rqty").bottom, sw: document.documentElement.scrollWidth, iw: innerWidth };
    });
    expect(m.cust, "klant in beeld").toBeGreaterThanOrEqual(0);
    expect(m.serve, "Serveer niet achter de tabbalk").toBeLessThanOrEqual(m.bottom);
    expect(m.qty, "aantallen niet achter de tabbalk").toBeLessThanOrEqual(m.bottom);
    expect(m.sw, "pagina niet breder dan het scherm").toBeLessThanOrEqual(m.iw);
    expect(await page.evaluate(() => scrollY), "pagina niet gescrold").toBe(0);
  });

  test("Instellingen: Sluiten in beeld, paneel scrolt, pagina blijft staan, terugknop sluit", async ({ page }) => {
    await open(page);
    await page.evaluate(() => scrollTo(0, 300));
    const y0 = await page.evaluate(() => scrollY);
    expect(y0, "pagina kan scrollen").toBeGreaterThan(0);
    const dlg = page.locator("#setdlg");
    await page.locator("#setbtn").evaluate((b) => b.click()); // zonder eerst naar boven te scrollen
    await expect(dlg).toBeVisible();
    // de sluitknop ligt helemaal binnen het scherm
    const b = await page.locator("#setclose").boundingBox();
    expect(b.y, "Sluiten niet boven het scherm").toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, "Sluiten niet rechts buiten het scherm").toBeLessThanOrEqual(375);
    expect(b.y + b.height, "Sluiten niet onder het scherm").toBeLessThanOrEqual(812);
    // het paneel zelf scrolt tot onderaan, de grote Sluiten-knop is dan in beeld; de kop blijft staan
    await dlg.evaluate((d) => d.scrollTo(0, d.scrollHeight));
    await expect(page.locator("#setclose2")).toBeInViewport();
    await expect(page.locator("#setclose")).toBeInViewport();
    await page.locator("#setclose").click();
    await expect(dlg).toBeHidden();
    expect(await page.evaluate(() => scrollY), "pagina op dezelfde plaats").toBe(y0);
    // terugknop sluit het paneel; het adres is daarna weer dat van de tab
    await page.locator("#setbtn").click();
    await expect(page).toHaveURL(/#instellingen$/);
    await page.goBack();
    await expect(dlg).toBeHidden();
    await expect(page).toHaveURL(/#vandaag$/);
    // Escape en de grote knop onderaan sluiten ook
    await page.locator("#setbtn").click();
    await page.keyboard.press("Escape");
    await expect(dlg).toBeHidden();
    await page.locator("#setbtn").click();
    await page.locator("#setclose2").click();
    await expect(dlg).toBeHidden();
    await expect(page).toHaveURL(/#vandaag$/);
  });

  test("Wereld: geen horizontale scrollbalk", async ({ page }) => {
    await page.goto("/#spelen/wereld");
    await expect(page.locator("#geocv")).toBeVisible({ timeout: 20_000 });
    const over = await page.evaluate(() => [...document.querySelectorAll("#v-ex, #v-ex *")].filter((e) => {
      const cs = getComputedStyle(e); return /auto|scroll/.test(cs.overflowX) && cs.scrollbarWidth !== "none" && e.scrollWidth > e.clientWidth + 1; }).map((e) => e.className || e.tagName));
    expect(over, "elementen met een horizontale scrollbalk").toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "pagina niet breder dan het scherm").toBeLessThanOrEqual(375);
  });
  test("Sub-balk: vervaagt rechts als er nog knoppen zijn, links na het scrollen", async ({ page }) => {
    await page.goto("/#oefenen/kaarten");
    const bar = page.locator("#subnav .seg");
    await expect(bar).toBeVisible();
    await expect(bar).toHaveClass(/\bfr\b/);
    await expect(bar).not.toHaveClass(/\bfl\b/);
    await bar.evaluate((b) => { b.scrollLeft = b.scrollWidth; });
    await expect(bar).toHaveClass(/\bfl\b/);
    await expect(bar).not.toHaveClass(/\bfr\b/);
    const mask = await bar.evaluate((b) => getComputedStyle(b).maskImage || getComputedStyle(b).webkitMaskImage);
    expect(mask).toContain("gradient");
    // ook de balk van Spelen (in dezelfde sub-balk als Oefenen)
    await page.goto("/#spelen/memory");
    await expect(page.locator('#subnav .seg[aria-label="Spel"]')).toHaveClass(/\bfr\b/);
  });
});

// ---------- 8. service worker, manifest en icoontjes ----------
test("service worker, manifest en icoontjes", async ({ page }) => {
  await open(page);
  const active = await page.evaluate(() => Promise.race([
    navigator.serviceWorker.ready.then((r) => !!r.active),
    new Promise((ok) => setTimeout(() => ok(false), 15_000)),
  ]));
  expect(active, "service worker actief").toBe(true);
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const man = await page.request.get(href);
  expect(man.ok(), "manifest laadt").toBe(true);
  const json = JSON.parse(await man.text());
  expect(json.icons.length).toBeGreaterThan(0);
  const icons = [...json.icons.map((i) => i.src),
    await page.locator('link[rel="icon"]').getAttribute("href"),
    await page.locator('link[rel="apple-touch-icon"]').getAttribute("href")];
  for (const src of icons) {
    const r = await page.request.get(src);
    expect(r.ok(), `icoon ${src}`).toBe(true);
    expect(r.headers()["content-type"] || "", `icoon ${src} is een afbeelding`).toContain("image/");
    expect((await r.body()).length, `icoon ${src} niet leeg`).toBeGreaterThan(100);
  }
});

// ---------- 9. Kaarten: Ongedaan maken (knop en Ctrl/Cmd+Z) ----------
test("Kaarten: beoordeling ongedaan maken", async ({ page }) => {
  await open(page);
  await tab(page, "oef");
  await page.locator('[data-view="cards"]').click();
  const state = () => page.evaluate(() => JSON.parse(window.__hz("JSON.stringify({id: cur && cur.id, srs, hard: [...hard]})")));
  const undo = page.locator("#undo");
  await expect(undo).toBeHidden();
  for (const how of ["knop", "toets"]) {
    const before = await state();
    await page.locator("#flipbtn").click();
    await page.locator("#r3").click(); // Ken ik
    const after = await state();
    expect(after.id, "na beoordelen een andere kaart").not.toBe(before.id);
    // FSRS: de kaart heeft nu een stand, en komt pas over een paar dagen terug
    const c = after.srs[before.id];
    expect(c, "FSRS-stand na Ken ik").toBeTruthy();
    expect(c.due, "Ken ik: niet vandaag terug").toBeGreaterThan(Date.now() + 864e5 / 2);
    expect(c.reps).toBe((before.srs[before.id]?.reps || 0) + 1);
    await expect(undo).toBeVisible();
    if (how === "knop") await undo.click();
    else await page.keyboard.press("ControlOrMeta+z");
    const back = await state();
    expect(back, `ongedaan gemaakt met de ${how}: dezelfde kaart en dezelfde stand`).toEqual(before);
    await expect(undo).toBeHidden();
  }
  // na 5 seconden verdwijnt de link vanzelf
  await page.locator("#flipbtn").click();
  await page.locator("#r2").click();
  await expect(undo).toBeVisible();
  await expect(undo).toBeHidden({ timeout: 7_000 });
});

// ---------- 10. adres per onderdeel (#tab/onderdeel), Terug en Vooruit ----------
test("adres: #oefenen/toets opent de Toets, Terug en Vooruit wisselen van tab", async ({ page }) => {
  await page.goto("/#oefenen/toets");
  await expect(page.locator('[data-view="test"]')).toHaveAttribute("aria-pressed", "true");
  await expect(exv(page).locator("h2")).toHaveText("Toets");
  await tab(page, "zin");
  await expect(page).toHaveURL(/#zinnen\/(lezen|rollenspel|grammatica)$/);
  await page.locator('[data-zview="gram"]').first().click();
  await expect(page).toHaveURL(/#zinnen\/grammatica$/);
  await tab(page, "spel");
  await page.locator('[data-gview="geo"]').first().click();
  await expect(page).toHaveURL(/#spelen\/wereld$/);
  await page.goBack();
  await expect(page).toHaveURL(/#spelen\/(memory|zinpuzzel)$/);
  await page.goBack();
  await expect(page).toHaveURL(/#zinnen\/grammatica$/);
  await expect(page.locator('[data-zview="gram"]').first()).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/#oefenen\/toets$/);
  await expect(page.locator('[data-view="test"]')).toHaveAttribute("aria-pressed", "true");
  await page.goForward();
  await expect(page.locator('#tabs [data-tab="zin"]')).toHaveAttribute("aria-pressed", "true");
  // een link naar een onderdeel na herladen
  await page.goto("/#spelen/zinpuzzel");
  await page.reload();
  await expect(page.locator('[data-gview="puz"]').first()).toHaveAttribute("aria-pressed", "true");
});

// ---------- 11. Instellingen: Pinyin verbergen, automatisch afspelen, Grootte tekens ----------
test("Instellingen: pinyin verbergen, afspelen bij omdraaien en grootte tekens", async ({ page }) => {
  await open(page);
  await tab(page, "zin"); // Zinnen, Lezen
  await page.locator('[data-zview="read"]').first().click();
  const zpy = exv(page).locator(".zpy").first();
  await expect(zpy).toBeVisible();
  const size = () => exv(page).locator(".zh").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const size0 = await size();

  await page.locator("#setbtn").click();
  await page.locator('[data-set="nopy"][data-v="1"]').click();
  await page.locator('[data-set="auto"][data-v="0"]').click();
  await page.locator('[data-set="auto"][data-v="1"]').click();
  await page.locator("#hzs").fill("140");
  await expect(page.locator("#hzsv")).toHaveText("140%");
  await page.locator("#setclose").click();

  await expect(zpy).toBeHidden();
  await expect(exv(page).locator('[data-zt="zpy"]')).toBeDisabled(); // de keuze in Zinnen gaat niet meer
  expect(await size(), "tekens 140%").toBeCloseTo(size0 * 1.4, 0);
  const pref = await page.evaluate(() => JSON.parse(localStorage.getItem("hz-pref")));
  expect(pref).toMatchObject({ nopy: true, hzs: 140, autoplay: 1 });

  // blijft na herladen, en afspelen bij omdraaien speelt de opname van de kaart
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/nopy/);
  expect(await size(), "tekens 140% na herladen").toBeCloseTo(size0 * 1.4, 0);
  await tab(page, "oef");
  await page.locator('[data-view="cards"]').click();
  const req = page.waitForRequest(/\/audio\/[^/]+\.mp3$/);
  await page.locator("#flipbtn").click();
  await req;

  // pinyin weer tonen
  await page.locator("#setbtn").click();
  await page.locator('[data-set="nopy"][data-v="0"]').click();
  await page.locator("#setclose").click();
  await expect(page.locator("html")).not.toHaveClass(/nopy/);
});

// ---------- 12. eindscherm: Oefen je fouten ----------
test("eindscherm: Oefen je fouten speelt alleen de foute vragen", async ({ page }) => {
  await open(page);
  await tab(page, "oef");
  await page.locator('[data-view="test"]').click();
  await exv(page).locator("#exstart").click();
  await playToEnd(page, "Toets"); // altijd het eerste antwoord: bijna zeker een paar fout
  const n = +(await exv(page).locator(".res h3").innerText()).match(/\d+/)[0];
  await exv(page).locator("#exredo").click();
  await expect(exv(page).locator(".exhead")).toContainText(`Vraag 1 / ${n}`);
  await playToEnd(page, "Fouten");
  await expect(exv(page).locator(".res h2")).toContainText(`/ ${n}`);
});

// ---------- 13. Chinese tekst aantikken om te horen ----------
test("Chinese tekst in Grammatica, Opzoeken en Zinnen speelt af bij aantikken", async ({ page }) => {
  await open(page);
  await tab(page, "zin");
  await page.locator('[data-zview="gram"]').first().click();
  await exv(page).locator("details.gram summary").first().click();
  let req = page.waitForRequest(/\/audio\/s\d+-\d+\.mp3$/);
  await exv(page).locator(".gline .hz[data-hear]").first().click();
  await req;
  await page.locator('[data-zview="read"]').first().click();
  req = page.waitForRequest(/\/audio\/s\d+-\d+\.mp3$/);
  await exv(page).locator(".zl .zh[data-hear]").first().click();
  await req;
  await tab(page, "dict");
  await page.locator('[data-dlang="zh"]').click();
  await page.locator("#dq").fill("mingzi");
  const w = page.locator("#dres .dhz[data-hear]").first();
  await expect(w).toHaveText("名字");
  req = page.waitForRequest(/\/audio\/w\d+\.mp3$/); // 名字 staat in je woordenlijst: de opname
  await w.click();
  await req;
});

// ---------- 14. computer: ? toont de sneltoetsen ----------
test("? opent het overzicht met sneltoetsen", async ({ page }) => {
  await open(page);
  const dlg = page.locator("#keysdlg");
  await expect(dlg).toBeHidden();
  await page.keyboard.press("?");
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText(/ongedaan maken/i);
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
});

// ---------- 15. Bouw het teken ----------
test("Bouw het teken: één juist, één fout met oplossing, tot het eindscherm", async ({ page }) => {
  await page.goto("/#spelen/bouw");
  await expect(page.locator('[data-gview="bouw"]').first()).toHaveAttribute("aria-pressed", "true");
  await exv(page).locator("#exstart").click();
  const ex = exv(page);
  // 1: juist (het eerste deel met de toets, de rest door te tikken)
  const p1 = await bouwParts(page);
  const k = await ex.locator("[data-btile]").evaluateAll((bs, c) => bs.findIndex((b) => b.querySelector(".hz").textContent === c), p1[0]);
  await page.keyboard.press(String(k + 1));
  for (const c of p1.slice(1)) await bouwTile(page, c).click();
  await expect(ex.locator("#fb")).toContainText("Juist!");
  await expect(ex.locator("#bbig")).toBeVisible();
  await ex.locator("#exnext").click();
  // 2: twee keer een fout deel, dan Toon oplossing
  const p2 = await bouwParts(page);
  const wrong = ex.locator("[data-btile]").filter({ hasNot: page.locator(".hz", { hasText: new RegExp(`^[${p2.join("")}]$`) }) });
  await wrong.nth(0).click();
  await expect(ex.locator(".btile.bad")).toHaveCount(1);
  await expect(ex.locator("#bouwshow")).toHaveCount(0);
  await wrong.nth(1).click();
  await ex.locator("#bouwshow").click();
  await expect(ex.locator("#fb")).toContainText("oplossing");
  await expect(ex.locator("#bbig")).toBeVisible();
  const id = await page.evaluate(() => window.__hz("ex.items[ex.i].d.id"));
  await ex.locator("#exnext").click();
  // de rest juist
  while (!(await ex.locator(".res").count())) { await bouwSolve(page); await ex.locator("#exnext").click(); }
  await expect(ex.locator(".res h2")).toContainText("/ 8");
  await expect(ex.locator(".res")).toContainText(/in \d+:\d\d\./); // de tijd
  await expect(ex.locator("#exredo")).toHaveText("Oefen je fouten (1)");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hz-hard") || "[]")), "fout teken bij Moeilijk").toContain(id);
});

test("Bouw het teken met Woorden: de tekens uit de woorden (Familie), tot het eindscherm", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("hz-pref", JSON.stringify({ deck: "w", les: "Familie", gview: "bouw" })));
  await page.goto("/#spelen/bouw");
  const ex = exv(page);
  await expect(ex).toContainText("tekens met 2 of 3 delen");
  // elk thema heeft minstens één teken om te bouwen (bij Getallen: 零 en 百)
  const empty = await page.evaluate(() => window.__hz("LESW.slice(1).filter(([k])=>{ const o = st.les; st.les = k; const n = bouwPool().length; st.les = o; return !n; }).map(x=>x[0]).join(', ')"));
  expect(empty, "thema's zonder tekens voor Bouw").toBe("");
  await ex.locator("#exstart").click();
  const fam = await page.evaluate(() => window.__hz("[...new Set(pool().flatMap(cjk))].join(\"\")"));
  while (!(await ex.locator(".res").count())) {
    const ch = await page.evaluate(() => window.__hz("cjk(ex.items[ex.i].d)[0]"));
    expect(fam, "teken uit een woord van Familie").toContain(ch);
    await bouwSolve(page); await ex.locator("#exnext").click();
  }
  await expect(ex.locator(".res h2")).toContainText("/ 8");
});

// ---------- 16. kop, voetregel en Privacy ----------
test("kop met aantallen, voetregel met Privacy en Versie", async ({ page }) => {
  await open(page);
  await expect(page.locator(".top h1")).toContainText("Chinees Oefenen");
  const n = await page.evaluate(() => JSON.parse(window.__hz("JSON.stringify([DK.c.length, DK.w.length])")));
  await expect(page.locator("#tsub")).toHaveText(`${n[0]} tekens en ${n[1]} woorden uit CHIN1`);
  const foot = page.locator("#flinks");
  await expect(page.locator(".sitefoot")).toContainText("CC-CEDICT");
  // REPORT_URL is leeg: geen "Fout gezien?"
  if (!(await page.evaluate(() => window.__hz("REPORT_URL")))) await expect(foot).not.toContainText("Fout gezien");
  const ver = await page.locator("#ver").textContent();
  await expect(foot.locator('[data-openset="versie"]')).toHaveText(`Versie ${ver}`);
  await foot.locator('[data-openset="privacy"]').click();
  await expect(page.locator("#setdlg")).toBeVisible();
  await expect(page.locator("#privacy")).toBeInViewport();
  await expect(page.locator("#privacy")).toContainText("Cloudflare Web Analytics");
  await page.locator("#setclose").click();
  await foot.locator('[data-openset="versie"]').click();
  await expect(page.locator("#versie")).toBeInViewport();
  // een link naar #privacy opent Instellingen bij Privacy
  await page.goto("/#privacy");
  await expect(page.locator("#privacy")).toBeInViewport();
});

// ---------- 17. herhalen met FSRS ----------
test("FSRS: Leitner-dozen worden omgezet, beoordelen en oefeningen zetten de volgende datum", async ({ page }) => {
  // voorbeeld van de oude opslag (hz-box/hz-due): 1 = doos 3, 2 = doos 1, 3 = doos 0 (nog niet), w1 = doos 2
  await page.addInitScript(() => {
    if (localStorage.getItem("hz-srs") || sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const t = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);
    localStorage.setItem("hz-box", JSON.stringify({ 1: 3, 2: 1, 3: 0, w1: 2 }));
    localStorage.setItem("hz-due", JSON.stringify({ 1: { d: t + 20, iv: 30 }, 2: { d: t + 1, iv: 1 }, w1: { d: t - 2, iv: 3 } }));
  });
  await open(page);
  const ev = (s) => page.evaluate((x) => JSON.parse(window.__hz(`JSON.stringify(${x})`)), s);
  const m = await ev(`{srs, t: dayNo(), due1: dayOf(srs[1].due), due2: dayOf(srs[2].due), dueW: isDue(DK.w.find(d=>d.id==="w1")),
    due3: isDue(DK.c.find(d=>d.id===3)), known1: isKnown(DK.c.find(d=>d.id===1)), box: JSON.parse(localStorage.getItem("hz-box"))}`);
  expect(m.srs[1].s, "doos 3: stabiel").toBeGreaterThanOrEqual(21);
  expect(m.known1, "doos 3 telt als gekend").toBe(true);
  expect(m.srs[2].s, "doos 1 minder stabiel dan doos 3").toBeLessThan(m.srs[1].s);
  expect(m.srs[3].s, "doos 0 het minst stabiel").toBeLessThan(m.srs[2].s);
  expect(m.due1, "datum uit hz-due overgenomen").toBe(m.t + 20);
  expect(m.due2).toBe(m.t + 1);
  expect(m.due3, "doos 0: vandaag terug").toBe(true);
  expect(m.dueW, "te laat: vandaag terug").toBe(true);
  expect(m.box, "hz-box blijft als reserve").toEqual({ 1: 3, 2: 1, 3: 0, w1: 2 });
  // Kaarten: onder de knoppen staat wanneer de kaart terugkomt; 4 = Makkelijk
  await tab(page, "oef");
  await page.locator('[data-view="cards"]').click();
  await page.locator("#flipbtn").click();
  await expect(page.locator("#r1 small")).toHaveText("10 min");
  await expect(page.locator("#r3 small")).toHaveText(/^\d+ (d|mnd|j)$/);
  await expect(page.locator("#r4")).toContainText("Makkelijk");
  const id = await ev("cur.id");
  const before = await ev(`srs[${JSON.stringify(id)}] || null`);
  await page.keyboard.press("4");
  const easy = await ev(`srs[${JSON.stringify(id)}]`);
  expect(easy.reps).toBe((before?.reps || 0) + 1);
  expect(easy.due, "Makkelijk: pas na een paar dagen terug").toBeGreaterThan(Date.now() + 2 * 864e5);
  // Ctrl/Cmd+Z zet de FSRS-stand terug
  await page.keyboard.press("ControlOrMeta+z");
  expect(await ev(`srs[${JSON.stringify(id)}] || null`), "ongedaan: oude stand").toEqual(before);
  // oefeningen: max. 1 herhaling per kaart per dag
  const r = await ev(`(()=>{ const d = DK.c.find(x=>x.id===5); exReview(d, true); const a = srs[5].reps; exReview(d, false); return [a, srs[5].reps, srs[5].lapses]; })()`);
  expect(r, "tweede keer op dezelfde dag telt niet").toEqual([1, 1, 0]);
});

// ---------- 18. Jiaojiao's Restaurant ----------
test("Restaurant: één bestelling juist, één fout, tot het eindscherm", async ({ page }) => {
  await page.goto("/#spelen/restaurant");
  await expect(page.locator('[data-gview="rest"]').first()).toHaveAttribute("aria-pressed", "true");
  const ex = exv(page);
  // pinyin onder de producten: standaard aan, uit te zetten op het startscherm
  await ex.locator('[data-rpy="0"]').click();
  await ex.locator("#exstart").click();
  await expect(ex.locator('[data-pid="cha"]')).not.toContainText("chá");
  await ex.locator("#exstop").click();
  await ex.locator('[data-rpy="1"]').click();
  await ex.locator("#exstart").click();
  await expect(ex.locator('[data-pid="cha"]')).toContainText("chá");
  await expect(ex.locator("[data-rprod]")).toHaveCount(9);
  const order = () => page.evaluate(() => JSON.parse(window.__hz("JSON.stringify({id: ex.cur.o.id, items: ex.cur.o.items})")));
  // 1: juist (product aantikken, dan hoeveel)
  const o1 = await order();
  for (const it of o1.items) { await ex.locator(`[data-pid="${it.product}"]`).click(); await ex.locator(`[data-rqty="${it.quantity}"]`).click(); }
  await ex.locator("#rserve").click();
  await expect(ex.locator(".rfb")).toContainText("谢谢");
  // de volgende klant komt vanzelf
  await expect(ex.locator(".rfb")).toHaveCount(0, { timeout: 5_000 });
  // 2: fout (met het toetsenbord: product 1 en dan 5 stuks, dat bestelt niemand)
  const o2 = await order();
  await page.keyboard.press("1");
  for (let k = 0; k < 4; k++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(ex.locator(".rfb")).toContainText("niet besteld");
  await expect(ex.locator(".rord .hz")).not.toBeEmpty();
  await ex.locator("#rnext").click();
  // dienst laten aflopen
  await page.evaluate(() => window.__hz("ex.left = 300"));
  await expect(ex.locator(".res h2")).toContainText("元", { timeout: 5_000 });
  await expect(ex.locator(".res")).toContainText("1 klant geholpen");
  await expect(ex.locator("#exredo")).toHaveText("Oefen je fouten (1)");
  expect(Number(await page.evaluate(() => localStorage.getItem("hz-rbest"))), "record bewaard").toBeGreaterThan(0);
  // Oefen je fouten: een dienst met alleen die bestelling
  await ex.locator("#exredo").click();
  await expect(ex.locator("[data-rprod]")).toHaveCount(9);
  expect((await order()).id).toBe(o2.id);
});

// ---------- 19. Examen ----------
// het teken tekenen met de muis, langs de middellijnen van de trekken (zoals Hanzi Writer ze plaatst)
async function examDrawChar(page) {
  await exv(page).locator("#xw").scrollIntoViewIfNeeded();
  const strokes = await page.evaluate(() => window.__hz(`(()=>{ const el = $("xw"), r = el.getBoundingClientRect(), w = r.width, p = Math.round(w*.07), sc = (w-2*p)/1024;
    return S[cjk(ex.items[ex.i].d)[0]].medians.map(m=>m.map(([X,Y])=>[r.left + p + X*sc, r.top + w - p - 124*sc - Y*sc])); })()`));
  for (const s of strokes) {
    await page.mouse.move(s[0][0], s[0][1]);
    await page.mouse.down();
    for (const [x, y] of s.slice(1)) await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(60);
  }
}
test("Examen: elk soort vraag, Inleveren?, score op 20, geschiedenis en tijd op", async ({ page }) => {
  await page.goto("/#oefenen/examen");
  const ex = exv(page);
  await expect(ex).toContainText("Geen hints, geen langzame audio");
  await ex.locator('[data-exn="10"]').click();
  await ex.locator('[data-ext="10"]').click();
  await expect(ex.locator('[data-ext="10"]')).toHaveAttribute("aria-pressed", "true");
  await ex.locator("#exstart").click();
  await expect(ex.locator("#xtime")).toHaveText(/^(10:00|9:5\d)$/);
  // nog niets beantwoord: Inleveren vraagt eerst
  await ex.locator("#xhand").click();
  await expect(ex.locator(".xconf")).toContainText("Nog 10 vragen zonder antwoord");
  await ex.locator("#xhandno").click();
  const q = (s) => page.evaluate((s) => window.__hz(s), s);
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    await expect(ex.locator(".exhead")).toContainText(`Vraag ${i + 1} / 10`);
    const t = await q("ex.items[ex.i].t"); seen.add(t);
    if (["nl2hz", "hz2nl", "listen"].includes(t)) {
      const k = await q("ex.items[ex.i].opts.indexOf(ex.items[ex.i].d)");
      if (t === "listen") await expect(ex.locator("#xplay")).toContainText("Nog eens (2)");
      if (t === "hz2nl") await page.keyboard.press(String(k + 1)); else await ex.locator(`[data-xopt="${k}"]`).click();
      await expect(ex.locator(`[data-xopt="${k}"]`)).toHaveAttribute("aria-pressed", "true");
      await expect(ex.locator(".opt.ok, .opt.bad")).toHaveCount(0); // geen feedback per vraag
    } else if (t === "py") {
      await ex.locator("#xpy").fill(await q("numbered(pyVariants(ex.items[ex.i].d.py)[0])"));
    } else if (t === "zin") {
      const n = await q("ex.items[ex.i].toks.toks.length");
      for (let j = 0; j < n; j++) await ex.locator(`[data-xtok="${j}"]`).click();
      await expect(ex.locator("[data-xback]")).toHaveCount(n);
    } else if (t === "draw") {
      await expect(ex.locator("#xw svg")).toBeVisible();
      await examDrawChar(page);
      await expect(ex.locator("#xredraw")).toBeVisible();
    }
    await expect(ex.locator(`[data-xgo="${i}"]`)).toHaveClass(/xok/);
    if (i < 9) await ex.locator("#xnext").click();
  }
  expect([...seen].sort(), "alle soorten vragen").toEqual(["draw", "hz2nl", "listen", "nl2hz", "py", "zin"]);
  // terug naar vraag 1: het antwoord staat er nog
  await ex.locator('[data-xgo="0"]').click();
  await expect(ex.locator(".exhead")).toContainText("Vraag 1 / 10");
  await ex.locator("#xhand").click(); // alles beantwoord: meteen inleveren
  await expect(ex.locator(".res h2")).toHaveText("20 / 20");
  await expect(ex.locator(".res")).toContainText("100% juist");
  await expect(ex.locator(".xtypes li")).toHaveCount(6);
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem("hz-exam")));
  expect(hist.length).toBe(1);
  expect(hist[0].s).toBe(20);
  // nieuw examen: één fout antwoord, de rest leeg, de tijd is op: automatisch ingeleverd
  await ex.locator("#exstart").click();
  await expect(ex.locator("#xtime")).toBeVisible();
  const pi = await q(`ex.items.findIndex(x=>x.t==="py")`);
  await ex.locator(`[data-xgo="${pi}"]`).click();
  await ex.locator("#xpy").fill("zzz");
  const openIds = JSON.parse(await q(`JSON.stringify(ex.items.filter((x,k)=>k!==${pi} && x.t!=="zin").map(x=>x.d.id))`));
  const wrongId = await q(`ex.items[${pi}].d.id`);
  await q("ex.lim = 1");
  await expect(ex.locator(".res h2")).toHaveText("0 / 20");
  // niet beantwoord staat apart en is geen fout
  await expect(ex.locator("#xsum")).toHaveText("0 juist · 1 fout · 9 niet beantwoord");
  await expect(ex.locator("#xfails li")).toHaveCount(1);
  await expect(ex.locator("#xfails")).toContainText("jij: zzz");
  await expect(ex.locator("#xopen li")).toHaveCount(9);
  await expect(ex.locator("#xopen")).not.toContainText("jij:");
  const srs = await page.evaluate(() => JSON.parse(localStorage.getItem("hz-srs") || "{}"));
  expect(srs[wrongId], "fout antwoord telt als Nog niet").toBeTruthy();
  for (const id of openIds.filter((id) => id !== wrongId)) expect(srs[id], `niet beantwoord (${id}) telt niet`).toBeUndefined();
  await expect(ex.locator("#exredo")).toHaveText("Oefen fouten en open vragen (10)");
  await ex.locator("#exredo").click();
  await expect(ex.locator(".exhead")).toContainText("Vraag 1 / 10");
  await ex.locator("#exstop").click();
  await expect(ex.locator(".xh")).toHaveCount(2); // de laatste examens op het startscherm
});

// ---------- 20. uitspraak controleren bij Kaarten ----------
test("Kaarten: herkenning in letters (Joel) is geen fout, juiste klank in letters telt als goed", async ({ page }) => {
  await page.goto("/");
  const judge = (alts) => page.evaluate((alts) => window.__hz(`(()=>{ const box = document.createElement("div"), d = DK.c.find(x=>x.hz==="九");
    chkJudge(d, ${JSON.stringify(alts)}, box); return box.textContent; })()`), alts);
  const joel = await judge(["Joel."]);
  expect(joel).not.toContain("niet helemaal juist");
  expect(joel).toContain("geen Chinees");
  expect(await judge(["Jiu"])).toContain("Goed gezegd");
  expect(await judge(["九。", "Joel"])).toContain("Goed gezegd");
  expect(await judge(["酒"])).toContain("Goed gezegd"); // zelfde klank, ander teken
  expect(await judge(["十"])).toContain("niet helemaal juist");
});

// ---------- 21. Opzoeken: de betekenis van een hele zin ----------
test("Opzoeken: hele zin vertaald (eerst uit de app, anders automatisch), los woord niet", async ({ page }) => {
  const asked = [];
  await page.route("https://api.mymemory.translated.net/**", (r) => {
    asked.push(decodeURIComponent(r.request().url()));
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: "Ik wil graag naar China gaan." } }) });
  });
  await page.goto("/#opzoeken");
  const q = page.locator("#dq"), tr = page.locator("#dtrans");
  await q.fill("你叫什么名字？"); // staat bij Zinnen: geen vraag naar buiten
  await expect(tr).toContainText("Hoe heet je?");
  await expect(tr).toContainText("uit Zinnen");
  await q.fill("我很想去中国。");
  await expect(tr).toContainText("Ik wil graag naar China gaan.");
  await expect(tr).toContainText("automatische vertaling");
  await q.fill("名字");
  await expect(page.locator(".ditem")).toHaveCount(1);
  await expect(tr).toHaveCount(0);
  expect(asked, "alleen de onbekende zin gaat naar de vertaaldienst").toEqual(["https://api.mymemory.translated.net/get?q=我很想去中国。&langpair=zh-CN|nl"]);
  // dienst niet bereikbaar: een melding, de woorden blijven staan
  await page.unroute("https://api.mymemory.translated.net/**");
  await q.fill("我们明天去北京吧");
  await expect(tr).toContainText("vertalen lukte niet");
  await expect(page.locator(".ditem").first()).toBeVisible();
});

test("Opzoeken: Nederlandse of Engelse zin wordt een Chinese zin, met de woorden eronder", async ({ page }) => {
  const asked = [];
  await page.route("https://api.mymemory.translated.net/**", (r) => {
    const u = decodeURIComponent(r.request().url()); asked.push(u);
    const t = u.includes("fiets") ? "我想骑我的自行车。" : "我想喝一杯水。";
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: t } }) });
  });
  await page.goto("/#opzoeken");
  await page.locator('[data-dlang="nl"]').click();
  const q = page.locator("#dq"), res = page.locator("#dres");
  await q.fill("ik wil rijden op mijn fiets");
  await expect(res.locator(".dbig")).toHaveText("我想骑我的自行车");
  await expect(res).toContainText("automatische vertaling");
  await expect(res.locator(".ditem").first()).toBeVisible(); // de woorden van de Chinese zin
  await expect(res.locator("#dtrans")).toHaveCount(0); // niet terugvertalen
  await q.fill("Hoe heet je?"); // staat bij Zinnen: geen vraag naar buiten
  await expect(res.locator(".dbig")).toHaveText("你叫什么名字");
  await expect(res).toContainText("uit Zinnen");
  await q.fill("fiets"); // één woord: zoals vroeger
  await expect(res.locator(".dq2")).toContainText("fiets");
  await page.locator('[data-dlang="en"]').click();
  await q.fill("I want a glass of water");
  await expect(res.locator(".dbig")).toHaveText("我想喝一杯水");
  expect(asked.map((u) => u.split("langpair=")[1])).toEqual(["nl|zh-CN", "en|zh-CN"]);
});

test("Opzoeken: pinyin van een zin met de toonveranderingen van 一, 不 en 个", async ({ page }) => {
  await page.goto("/#opzoeken");
  const q = page.locator("#dq"), py = page.locator("#dres .dhead .dpy");
  for (const [zin, want] of [
    ["我想喝一杯水。", "wǒ xiǎng hē yì bēi shuǐ"],
    ["请再说一遍！", "qǐng zàishuō yíbiàn"],
    ["我不是老师。", "wǒ búshì lǎoshī"],
    ["我不喝茶。", "wǒ bù hēchá"],
    ["今天星期一。", "jīntiān xīngqīyī"],
    ["一月一号", "yīyuè yīhào"],
    ["两个人", "liǎng ge rén"],
    ["一百个学生", "yìbǎi ge xuésheng"],
  ]) {
    await q.fill(zin);
    await expect(py, zin).toHaveText(want);
  }
  await expect(page.locator("#dres .ditem .dhz")).toHaveText(["一百", "个", "学生"]); // 个 na een getal: los
});

// ---------- 22. 404, Jiaojiao voor schermlezers, woordtegels zonder leestekens ----------
test("404: eigen pagina met knop naar de beginpagina (en naar het juiste deel)", async ({ page }) => {
  const r = await page.goto("/bestaat/niet");
  expect(r.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Deze pagina bestaat niet");
  await expect(page.locator("#sect")).toBeHidden();
  await page.goto("/oefenen/toets");
  await expect(page.locator("#sect")).toHaveAttribute("href", "/#oefenen/toets");
  await page.locator("#home").click();
  await expect(page.locator("#tabs [data-tab]")).toHaveCount(5);
  // de browser meldt zelf dat die adressen 404 geven: dat is hier de bedoeling
  errors = errors.filter((e) => !/status of 404 .*\/(bestaat\/niet|oefenen\/toets)\)$/.test(e));
});

test("Jiaojiao heeft role=img en een label", async ({ page }) => {
  await page.goto("/");
  const jj = page.locator('.jj svg[role="img"][aria-label="Jiaojiao"]');
  await expect(jj.first()).toBeVisible();
  expect(await page.locator('.jj[aria-hidden="true"]').count()).toBe(0);
});

test("Zinpuzzel en Zin ordenen: geen leestekens op de tegels, het einde staat vast", async ({ page }) => {
  await page.goto("/");
  const bad = await page.evaluate(() => window.__hz("puzLines().filter(p=>p.t.toks.some(t=>/[\\p{P}\\s]/u.test(t.hz))).map(p=>p.d.hz).join(' | ')"));
  expect(bad, "zinnen met leestekens op een tegel").toBe("");
  const t = await page.evaluate(() => window.__hz("JSON.stringify(zinTokens(ZINL.find(d=>d.hz==='不说。我说汉语。')))"));
  expect(JSON.parse(t)).toMatchObject({ toks: [{ hz: "不" }, { hz: "说" }, { hz: "我" }, { hz: "说" }, { hz: "汉语" }], end: "。" });
  await page.goto("/#spelen/zinpuzzel");
  await exv(page).locator("#exstart").click();
  await expect(exv(page).locator("[data-tok]").first()).toBeVisible();
  for (const s of await exv(page).locator("[data-tok] .hz").allTextContents()) expect(s).not.toMatch(/[，。？！、,.?!]/);
});

// ---------- 23. lettertypes van de eigen server (fonts/, gemaakt door tools/make_fonts.js) ----------
test("Lettertypes: van de eigen server, niets bij Google Fonts, alle tekens in de subset", async ({ page }) => {
  for (const f of ["index.html", "404.html", "sw.js"])
    expect(fs.readFileSync(path.join(SITE, f), "utf8"), f).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  // elk Chinees teken van de site staat in de subset (anders: node tools/make_fonts.js opnieuw draaien)
  const have = new Set(fs.readFileSync(path.join(SITE, "fonts", "chars.txt"), "utf8"));
  const text = ["index.html", "404.html", "data/restaurant.json"].map((f) => fs.readFileSync(path.join(SITE, f), "utf8")).join("\n")
    .split("\n").filter((l) => !/^const HZPY/.test(l)).join("\n");
  const missing = [...new Set([...text].filter((c) => /\p{Script=Han}/u.test(c) && !have.has(c)))].join("");
  expect(missing, "tekens zonder lettertype: draai node tools/make_fonts.js").toBe("");

  const outside = [], loaded = [];
  page.on("request", (r) => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) outside.push(r.url()); });
  page.on("response", (r) => { if (r.url().includes("/fonts/")) loaded.push(`${r.status()} ${r.url().split("/fonts/")[1]}`); });
  await page.goto("/");
  const st = await page.evaluate(async () => {
    const hz = await document.fonts.load('700 40px "Noto Serif SC"', "汉字我"), lat = await document.fonts.load("800 16px Figtree", "Hallo nǐ hǎo");
    return { hz: hz.length, lat: lat.length, ok: document.fonts.check('700 40px "Noto Serif SC"', "汉字") && document.fonts.check("400 16px Figtree", "nǐ") };
  });
  expect(st.hz).toBeGreaterThan(0);
  expect(st.lat).toBe(2); // latin en latin-ext (pinyin met tonen)
  expect(st.ok).toBe(true);
  expect(outside).toEqual([]);
  expect(loaded.length).toBeGreaterThan(2);
  for (const l of loaded) expect(l).toMatch(/^(200|304) /);
});

// ---------- 24. pinyin: 拜拜 op drie manieren, neutrale toon mag weg; examen zonder dubbele antwoordreeksen ----------
test("Pinyin: 拜拜 als bai2 bai, bai4 bai4 of bai2 bai2; neutrale toon zonder nummer of met 5", async ({ page }) => {
  await page.goto("/");
  const r = JSON.parse(await page.evaluate(() => window.__hz(`(()=>{ const d = DK.w.find(x=>x.hz.startsWith("拜拜"));
    return JSON.stringify(Object.fromEntries(["bai2 bai","bai2 bai5","bai2bai","báibai","bai4 bai4","bàibài","bai2 bai2","báibái","bai3 bai3","bai1 bai1","bao4 bao4"].map(s=>[s, checkPy(s, d.py)]))); })()`)));
  for (const s of ["bai2 bai", "bai2 bai5", "bai2bai", "báibai", "bai4 bai4", "bàibài", "bai2 bai2", "báibái"]) expect(r[s], s).toBe("ok");
  expect(r["bai3 bai3"]).toBe("tone");
  expect(r["bai1 bai1"]).toBe("tone");
  expect(r["bao4 bao4"]).toBe("spell");
  // neutrale toon in een ander woord: 妈妈 als ma1 ma of ma1 ma5, niet ma1 ma1
  const m = await page.evaluate(() => window.__hz(`["ma1 ma","ma1 ma5","ma1 ma1"].map(s=>checkPy(s, "māma")).join(",")`));
  expect(m).toBe("ok,ok,tone");
});

test("Examen: nooit twee keer dezelfde reeks antwoorden in één examen", async ({ page }) => {
  await page.goto("/");
  const dup = await page.evaluate(() => window.__hz(`(()=>{ let n = 0;
    for(let r=0; r<40; r++){ const keys = examMake(20).map(xKey).filter(Boolean); n += keys.length - new Set(keys).size; }
    return n; })()`));
  expect(dup).toBe(0);
  // ook met een kleine selectie (les 2: 5 tekens; Voornaamwoorden, Plaatsen): daar gebeurde het vroeger in bijna elk examen
  const small = await page.evaluate(() => window.__hz(`(()=>{ const keep = [D, st.deck, st.les], out = {};
    try{
      for(const [dk, les] of [["c","2"], ["w","Voornaamwoorden"], ["w","Plaatsen"]]){
        D = DK[dk]; st.deck = dk; st.les = les; let n = 0;
        for(let r=0; r<15; r++){ const keys = examMake(20).map(xKey).filter(Boolean); n += keys.length - new Set(keys).size; }
        out[dk+les+" ("+pool().length+")"] = n;
      }
    } finally { [D, st.deck, st.les] = keep; }
    return JSON.stringify(out); })()`));
  const sm = JSON.parse(small);
  expect(Object.keys(sm).length).toBe(3);
  for (const [k, n] of Object.entries(sm)) expect(n, `dubbele reeksen in ${k}`).toBe(0);
});

// ---------- 25. fouten van deze ronde, consistentie (tonen, intro, credits, Tekens/Woorden, knoppen, score, Opzoeken, pinyin, balken, Typen) ----------
const hz = (page, s) => page.evaluate((s) => window.__hz(s), s);
test("Fouten oefenen als kaarten: alle fouten (ook grammatica en getallen) in één tijdelijke selectie", async ({ page }) => {
  await page.goto("/#vandaag");
  // een ronde met 5 fouten: een teken, een woord, een toonvraag, een grammaticazin en een getal
  const r = JSON.parse(await hz(page, `(()=>{ const c = DK.c.find(x=>x.hz==="五"), w = DK.w.find(x=>x.hz==="男朋友"), t = DK.c.find(x=>x.hz==="三");
    const gq = gramQs().find(x=>x.w==="哪") || gramQs()[0];
    const items = [{d:c}, {d:w}, {t:"tone", d:t, nocard:true}, {t:"gram", d:gq.d, ans:gq.w, nocard:true}, {t:"num", d:{hz:"二十五", py:"èrshíwǔ", nl:"25"}, nocard:true}];
    hard.add(c.id); hard.add(w.id); saveHard();
    stopEx(); ex = {kind:"mix", items, i:5, ok:0, wrong: items.map(q=>({q, d:q.d, got:"x"})), t0:Date.now()};
    results();
    return JSON.stringify({gram: gq.w, gramHz: gq.d.hz, cards: lastFoutCards.map(x=>x.hz)}); })()`));
  // grammatica: alleen het juiste woord; getal: 二, 十, 五 (五 maar één keer); toon: de tekenkaart 三
  expect(r.cards.filter((h) => h === "五").length).toBe(1);
  expect(r.cards).toEqual(expect.arrayContaining(["五", "男朋友", "三", "二", "十"]));
  expect(r.cards.some((h) => h.includes(r.gram))).toBe(true);
  for (const h of r.cards) expect(r.gramHz.includes(h) && !h.includes(r.gram) && h !== "五" && h !== "三" && h !== "二" && h !== "十", `geen extra kaart uit de grammaticazin: ${h}`).toBe(false);
  const ex = exv(page);
  await expect(ex.locator("#exhard")).toHaveText(`Oefen je 5 fouten (${r.cards.length} kaarten)`);
  await expect(ex.locator(".res")).toContainText("5 fouten, waarvan 2 bij Moeilijk gezet.");
  await ex.locator("#exhard").click();
  await expect(page.locator("#lesbtn")).toContainText(`Fouten van deze ronde (${r.cards.length})`);
  for (const b of await page.locator("[data-deck]").all()) await expect(b).toHaveAttribute("aria-pressed", "false");
  expect(await hz(page, "D.length")).toBe(r.cards.length);
  await expect(page.locator("#list .it")).toHaveCount(r.cards.length);
  // duidelijke balk bovenaan Kaarten; "fout" wordt nooit bewaard
  await expect(page.locator("#foutbar")).toContainText("Je oefent je 5 fouten van deze ronde");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hz-pref")).les)).not.toBe("fout");
  // weg uit Kaarten: Memory en Toets hebben weer de gewone selectie (alle tekens)
  await page.locator('#tabs [data-tab="spel"]').click();
  await page.locator('#subnav [data-gview="mem"]').click();
  await expect(exv(page)).toContainText("Tekens, alles (48 kaarten)".replace("48", String(await hz(page, "DK.c.length"))));
  await page.goto("/#oefenen/toets");
  await expect(exv(page)).not.toContainText("Fouten van deze ronde");
  expect(await hz(page, "pool().length")).toBe(await hz(page, "DK.c.length"));
  // terug naar Kaarten: ook daar weer alles, zonder balk
  await page.locator('[data-view="cards"]').click();
  await expect(page.locator("#foutbar")).toBeHidden();
  await expect(page.locator("#lesbtn")).not.toContainText("Fouten van deze ronde");
});

test("Fouten van deze ronde: na herladen weg; alles gedaan = Klaar met je fouten!, knop terug naar alle kaarten", async ({ page }) => {
  await page.goto("/#vandaag");
  await hz(page, `(()=>{ const items = ["五","三"].map(h=>({d:DK.c.find(x=>x.hz===h)}));
    stopEx(); ex = {kind:"mix", items, i:2, ok:0, wrong: items.map(q=>({q, d:q.d, got:"x"})), t0:Date.now()}; results(); })()`);
  await exv(page).locator("#exhard").click();
  await expect(page.locator("#foutbar")).toContainText("Je oefent je 2 fouten van deze ronde");
  // beide kaarten op Ken ik: klaar
  for (let i = 0; i < 2; i++) { await page.locator("#flipbtn").click(); await page.locator("#r3").click(); }
  await expect(page.locator("#donetitle")).toHaveText("Klaar met je fouten!");
  await expect(page.locator("#again")).toBeHidden();
  await expect(page.locator("#foutbar")).toBeHidden(); // maar één knop terug
  await page.locator("#foutdone").click();
  await expect(page.locator("#foutbar")).toBeHidden();
  expect(await hz(page, "st.les")).toBe("all");
  await expect(page.locator("#flipbtn")).toBeVisible();
  // opnieuw starten en herladen: de gewone selectie is terug
  await page.goto("/#vandaag");
  await hz(page, `(()=>{ const items = [{d:DK.c.find(x=>x.hz==="五")}];
    stopEx(); ex = {kind:"mix", items, i:1, ok:0, wrong: items.map(q=>({q, d:q.d, got:"x"})), t0:Date.now()}; results(); })()`);
  await exv(page).locator("#exhard").click();
  await expect(page.locator("#foutbar")).toContainText("Je oefent je fout van deze ronde");
  await page.locator("#foutend").isVisible();
  await page.reload();
  await expect(page.locator("#foutbar")).toBeHidden();
  expect(await hz(page, "st.les")).toBe("all");
});

test("Toets: de score bovenaan telt meteen mee bij Juist!", async ({ page }) => {
  await page.goto("/#oefenen/toets");
  await exv(page).locator("#exstart").click();
  await expect(exv(page).locator("#exok")).toHaveText("0 goed");
  const k = await hz(page, "ex.items[ex.i].opts.indexOf(ex.items[ex.i].ans)");
  await exv(page).locator(`[data-opt="${k}"]`).click();
  await expect(exv(page).locator("#fb")).toContainText("Juist!");
  await expect(exv(page).locator("#exok")).toHaveText("1 goed");
  await expect(exv(page).locator(".exhead")).toContainText("Vraag 1 /");
});

test("Teksten: Tonen als keuze, iPhone in de intro, overal dezelfde credits, Getallen zonder selectie, Typen legt het aantal uit", async ({ page }) => {
  await page.goto("/#oefenen/tonen");
  await expect(exv(page).locator('[data-tmode="14"]')).toHaveText("Toon 1 of toon 4?");
  await expect(exv(page).locator('[data-tmode="23"]')).toHaveText("Toon 2 of toon 3?");
  await expect(exv(page)).not.toContainText("Stap");
  // intro stap 3: ook de uitleg voor de iPhone, dezelfde zin als bij Instellingen
  const p3 = await hz(page, "introSteps()[2].p");
  expect(p3).toContain("<b>iPhone (Safari):</b> tik op de deelknop (vierkantje met pijl omhoog) en dan <i>Zet op beginscherm</i>.");
  expect(await page.locator("#app").innerHTML()).toContain("<b>iPhone (Safari):</b> tik op de deelknop (vierkantje met pijl omhoog) en dan <i>Zet op beginscherm</i>.");
  // credits
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  const credits = html.match(/Gemaakt door[^.<·]*/g);
  expect(credits.length).toBeGreaterThan(1);
  for (const c of credits) expect(c.trim()).toBe("Gemaakt door Alexander, met hulp van AI");
  // Getallen: geen regel "Woorden, alles (1 kaart)" en geen Tekens/Woorden
  await page.goto("/#oefenen/getallen");
  await expect(exv(page).locator("#exstart")).toBeVisible();
  await expect(exv(page)).not.toContainText("kaart");
  await expect(page.locator("#selbar")).toBeHidden();
  // Typen: zegt waarom er minder kaarten zijn
  await page.goto("/#oefenen/typen");
  await page.locator('[data-deck="w"]').click();
  const n = await hz(page, "DK.w.length"), t = await hz(page, "DK.w.filter(typeOK).length");
  await expect(exv(page)).toContainText(`(${t} van ${n} kaarten: ${n - t} woorden met … of cijfers hebben geen pinyin om te typen)`);
});

test("Pinyin: woorden aan elkaar, getallen ook (sānshísì), spaties tussen woorden", async ({ page }) => {
  await page.goto("/");
  const r = JSON.parse(await hz(page, `JSON.stringify({n34:numZh(34)[1], n12:numZh(12)[1], n10:numZh(10)[1], n105:numZh(105)[1], n250:numZh(250)[1], n200:numZh(200,true)[1],
    nan:DK.w.find(x=>x.hz==="男朋友").py, nv:DK.w.find(x=>x.hz==="女朋友").py, mei:numMaand(4).py, typ:checkPy("nan2peng2you", "nánpéngyou"), typ2:checkPy("san1 shi2 si4", numZh(34)[1])})`));
  expect(r).toEqual({ n34: "sānshísì", n12: "shí'èr", n10: "shí", n105: "yībǎi líng wǔ", n250: "liǎngbǎi wǔshí", n200: "liǎngbǎi",
    nan: "nánpéngyou", nv: "nǚpéngyou", mei: "wǔyuè", typ: "ok", typ2: "ok" });
});

test("Herhalen: de vier knoppen geven altijd een ander moment", async ({ page }) => {
  await page.goto("/");
  const bad = await hz(page, `(()=>{ const out = [], now = Date.now();
    const cards = [null, {s:0.4,d:7,reps:1,lapses:0,last:now}, {s:1.2,d:5,reps:1,lapses:0,last:now-DAY}, {s:3,d:6,reps:2,lapses:0,last:now-3*DAY},
      {s:20,d:5,reps:4,lapses:0,last:now-20*DAY}, {s:45,d:4,reps:5,lapses:0,last:now-40*DAY}, {s:200,d:3,reps:8,lapses:0,last:now-150*DAY}, {s:600,d:2,reps:9,lapses:0,last:now-500*DAY}];
    for(const c of cards){ const v = fsrsAll(c).ivl, L = [1,2,3,4].map(g=>fsrsLabel(c,g));
      if(!(v[2] < v[3] && v[3] < v[4]) || new Set(L).size!==4) out.push(JSON.stringify({c, v, L})); }
    return out.join(" | "); })()`);
  expect(bad).toBe("");
});

test("Opzoeken: melding in een kaart, Engels grijs met (EN), maatwoorden met spatie na de komma", async ({ page }) => {
  await page.goto("/#opzoeken");
  const q = page.locator("#dq");
  await page.locator('[data-dlang="nl"]').click();
  await q.fill("qqqzzz");
  await expect(page.locator("#dres .exbox.dnote")).toContainText("Niets gevonden");
  await page.locator('[data-dlang="zh"]').click();
  await q.fill("狗");
  const it = page.locator("#dres .ditem").first();
  await expect(it).toBeVisible();
  await expect(it.locator(".dcl")).toHaveText(/^Maatwoord .+, .+/);
  expect((await it.locator(".ddefs").allTextContents()).join(" ")).not.toContain("maatwoord");
  // een woord dat niet in je lijst staat: Engels, grijs, met (EN); geen Nederlands op dezelfde regel
  const notMine = await hz(page, `["冰箱","洗衣机","眼镜","钥匙"].find(w=>!OWN().get(w))`);
  await q.fill(notMine);
  const li = page.locator("#dres .ditem .ddefs.den li").first();
  await expect(li).toContainText("(EN)");
  await expect(page.locator("#dres .ditem .dnl")).toHaveCount(0);
  const col = await page.locator("#dres .ddefs.den").evaluate((e) => getComputedStyle(e).color);
  const mut = await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--mut)"; document.body.appendChild(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  expect(col).toBe(mut);
  // een woord uit je lijst: alleen de Nederlandse betekenis
  const mine = await hz(page, `DK.w.find(x=>x.hz==="苹果") ? "苹果" : DK.w[0].hz`);
  await q.fill(mine);
  await expect(page.locator("#dres .ditem .dnl").first()).toBeVisible();
  await expect(page.locator("#dres .ditem").first().locator(".ddefs.den")).toHaveCount(0);
});

test("Wereld: muiswiel scrolt de pagina, Ctrl + wiel zoomt", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.goto("/#spelen/wereld");
  await expect(page.locator("#geocv")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#geo")).toHaveCSS("touch-action", "none");
  await page.locator("#geo").evaluate((e) => e.scrollIntoView({ block: "center" }));
  // de bol mag het wiel niet tegenhouden (anders scrolt de pagina niet)
  await page.evaluate(() => addEventListener("wheel", (e) => { window.__wheelBlocked = e.defaultPrevented; }));
  const k0 = await hz(page, "G.k");
  const box = await page.locator("#geo").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => window.__wheelBlocked)).toBe(false);
  expect(await hz(page, "G.k")).toBe(k0);
  await expect(page.locator("#geo .geohint")).toHaveClass(/on/);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await expect.poll(() => hz(page, "G.k")).toBeGreaterThan(k0);
});

test("Voortgang per les en per thema: alle balken eindigen op dezelfde plaats", async ({ page }) => {
  await page.goto("/#vandaag");
  for (const d of await page.locator("details.pdet").all()) await d.locator("summary").click();
  const rights = await page.locator(".prow .track").evaluateAll((ts) => ts.map((t) => Math.round(t.getBoundingClientRect().right)));
  expect(rights.length).toBeGreaterThan(5);
  expect(new Set(rights).size, "rechterkant van de balken").toBe(1);
  expect(await page.locator(".prow b").first().evaluate((b) => getComputedStyle(b).fontVariantNumeric)).toContain("tabular-nums");
});

test.describe("gsm (375 x 812): plaats van Tekens/Woorden, knoppen, grammaticazinnen", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  test("Tekens/Woorden overal onder de sub-balk; in Spelen blijft de plaats gereserveerd", async ({ page }) => {
    const pos = () => page.evaluate(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const sn = r("#subnav .seg"), sb = r("#selbar");
      return { sn: sn && Math.round(sn.top), sb: sb && Math.round(sb.top), sbh: sb && Math.round(sb.height), ex: Math.round(r("#v-ex").top), vis: getComputedStyle(document.querySelector("#selbar")).visibility }; });
    await page.goto("/#oefenen/toets");
    const o = await pos();
    expect(o.sn).toBeLessThan(o.sb);
    await page.goto("/#spelen/memory");
    const m = await pos();
    expect(m.sn).toBeLessThan(m.sb);
    expect(m.vis).toBe("visible");
    for (const g of ["puz", "geo", "rest", "bouw"]) {
      await page.locator(`#subnav [data-gview="${g}"]`).click();
      await expect(page.locator(`#subnav [data-gview="${g}"]`)).toHaveAttribute("aria-pressed", "true");
      const p = await pos();
      expect(p.sn, `sub-balk springt niet (${g})`).toBe(m.sn);
      expect(p.ex, `spel begint op dezelfde hoogte (${g})`).toBe(m.ex);
      expect(p.vis).toBe(g === "bouw" ? "visible" : "hidden");
    }
  });
  test("Beoordelen: de vier knoppen hebben dezelfde lettergrootte", async ({ page }) => {
    await page.goto("/#oefenen/kaarten");
    await page.locator("#flipbtn").click();
    const fs4 = await page.locator("#rate button").evaluateAll((bs) => bs.map((b) => getComputedStyle(b).fontSize));
    expect(fs4.length).toBe(4);
    expect(new Set(fs4).size).toBe(1);
    for (const b of await page.locator("#rate button").all()) expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  });
  test("Grammatica: de zin past op één regel en de antwoorden staan in beeld", async ({ page }) => {
    await page.goto("/#zinnen/grammatica");
    await exv(page).locator("#exstart").click();
    const g = exv(page).locator(".gramq");
    await expect(g).toHaveClass(/\blong\b/);
    // elke grammaticazin in dit vak: één regel, niet breder dan het vak
    const bad = await g.evaluate((el) => { const out = [], lh = parseFloat(getComputedStyle(el).fontSize) * 1.8;
      for (const q of window.__hz("gramQs()")) { el.textContent = q.blank; if (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().height > lh) out.push(q.blank); }
      return out; });
    expect(bad, "zinnen die niet op één regel passen").toEqual([]);
    const last = await exv(page).locator(".opt").last().boundingBox();
    const tabs = await page.locator("#tabs").boundingBox();
    expect(last.y + last.height).toBeLessThanOrEqual(tabs.y);
  });
});

// ---------- 26. Wereld op een gsm: één vinger draait de bol, naast de bol scrolt de pagina ----------
test.describe("gsm (375 x 812): Wereld met de vinger", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  test("Wereld: 1 vinger op de bol draait (pagina blijft staan), naast de bol scrolt de pagina, bol max. 70% hoog", async ({ page }) => {
    await page.goto("/#spelen/wereld");
    await expect(page.locator("#geocv")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#geo")).toHaveCSS("touch-action", "none");
    const geo = page.locator("#geo");
    expect((await geo.boundingBox()).height).toBeLessThanOrEqual(812 * 0.7 + 1);
    // echte aanraking met één vinger (touchStart, touchMove, touchEnd via Chromium)
    const cdp = await page.context().newCDPSession(page);
    const drag = async (x, y, dx, dy) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * i / 10, y: y + dy * i / 10 }] }); await page.waitForTimeout(16); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(300);
    };
    await page.evaluate(() => scrollTo(0, 0));
    let b = await geo.boundingBox();
    const y0 = await page.evaluate(() => scrollY), r0 = await hz(page, "JSON.stringify(G.rot)");
    await drag(Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), -100, -60);
    expect(await hz(page, "JSON.stringify(G.rot)"), "1 vinger op de bol draait de bol").not.toBe(r0);
    expect(await page.evaluate(() => scrollY), "en de pagina scrolt niet mee").toBe(y0);
    // in de rand naast de bol: de pagina scrolt (en de bol draait niet)
    const r1 = await hz(page, "JSON.stringify(G.rot)");
    expect(await page.evaluate(([x, y]) => !document.elementFromPoint(x, y).closest("#geo"), [6, Math.round(b.y + b.height / 2)])).toBe(true);
    await drag(6, Math.round(b.y + b.height / 2), 0, -200);
    expect(await page.evaluate(() => scrollY), "naast de bol scrolt de pagina").toBeGreaterThan(y0);
    expect(await hz(page, "JSON.stringify(G.rot)")).toBe(r1);
  });
});

// ---------- 27. Lichte modus (Instellingen): voor trage toestellen en weinig mobiele data ----------
const isLite = (page) => page.evaluate(() => document.documentElement.classList.contains("lite"));
const liteOn = (page) => page.addInitScript(() => localStorage.setItem("hz-pref", JSON.stringify({ lite: "on" })));

test("Lichte modus: Automatisch, Uit, Aan; Aan = geen patroon, schaduw of animatie, trekvolgorde pas bij de knop", async ({ page }) => {
  await open(page);
  expect(await isLite(page), "gewoon toestel: Automatisch = uit").toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).not.toBe("none");
  await page.locator("#setbtn").click();
  const sec = page.locator("#lite");
  await expect(sec).toContainText("Voor trage of oudere gsm's en weinig mobiele data.");
  await expect(sec.locator('[data-set="lite"][aria-pressed="true"]')).toHaveText("Automatisch");
  await expect(page.locator("#litenow")).toContainText("uit op dit toestel");
  await sec.locator('[data-set="lite"][data-v="on"]').click();
  expect(await isLite(page)).toBe(true);
  await expect(page.locator("#litechip"), "zelf aangezet: geen chip in de kop").toBeHidden();
  await page.locator("#setclose").click();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toBe("none");
  expect(await page.locator(".face").first().evaluate((e) => getComputedStyle(e).boxShadow)).toBe("none");
  expect(await hz(page, "AU.preload"), "geen audio vooraf laden").toBe("none");
  // na herladen meteen licht (het scriptje bovenaan, nog voor de rest)
  await page.reload();
  expect(await isLite(page)).toBe(true);
  // Kaarten: het teken staat er meteen; de trekvolgorde speelt pas bij de knop Trekvolgorde
  await tab(page, "oef");
  await page.locator('#subnav [data-view="cards"]').click();
  await expect.poll(() => hz(page, "!!W")).toBe(true);
  await hz(page, "W.animateCharacter = () => { window.__anim = (window.__anim||0) + 1; }; 0");
  await page.locator("#flipbtn").click();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__anim || 0), "geen animatie bij het omdraaien").toBe(0);
  await page.locator("#play").click();
  expect(await page.evaluate(() => window.__anim || 0)).toBe(1);
});

test("Lichte modus Automatisch: aan bij databesparing, 1 GB geheugen of 2G-internet, met chip in de kop naar de instelling", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 1, configurable: true }));
  await open(page);
  expect(await isLite(page)).toBe(true);
  const chip = page.locator("#litechip");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveText("Lichte modus aan");
  await chip.click();
  await expect(page.locator("#setdlg")).toBeVisible();
  await expect(page.locator("#litenow")).toContainText("Nu aan");
  await page.locator('#lite [data-set="lite"][data-v="off"]').click();
  expect(await isLite(page)).toBe(false);
  await expect(chip).toBeHidden();
  // databesparing telt ook; 4 kernen of 2 GB niet
  expect(await page.evaluate(() => { Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 2, configurable: true });
    Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { get: () => 2, configurable: true }); return hzLiteAuto(); })).toBe(false);
  expect(await page.evaluate(() => { Object.defineProperty(Navigator.prototype, "connection", { get: () => ({ saveData: true }), configurable: true }); return hzLiteAuto(); })).toBe(true);
  // heel traag internet (Chrome en Edge): 2G en trager wel, 3G niet
  const net = (t) => page.evaluate((t) => { Object.defineProperty(Navigator.prototype, "connection", { get: () => ({ saveData: false, effectiveType: t }), configurable: true }); return hzLiteAuto(); }, t);
  expect(await net("slow-2g")).toBe(true);
  expect(await net("2g")).toBe(true);
  expect(await net("3g")).toBe(false);
  expect(await net("4g")).toBe(false);
});

test("Lichte modus Automatisch: het internet wordt heel traag, dan gaat hij aan; weer snel, dan uit", async ({ page }) => {
  await page.addInitScript(() => {
    const c = new EventTarget(); c.saveData = false; c.effectiveType = "4g"; window.__net = c;
    Object.defineProperty(Navigator.prototype, "connection", { get: () => c, configurable: true });
  });
  await open(page);
  expect(await isLite(page)).toBe(false);
  await page.evaluate(() => { __net.effectiveType = "2g"; __net.dispatchEvent(new Event("change")); });
  expect(await isLite(page)).toBe(true);
  await expect(page.locator("#litechip")).toBeVisible();
  await page.evaluate(() => { __net.effectiveType = "4g"; __net.dispatchEvent(new Event("change")); });
  expect(await isLite(page)).toBe(false);
  await expect(page.locator("#litechip")).toBeHidden();
  // zelf op Uit gezet: dan verandert traag internet niets
  await hz(page, "st.lite = 'off'; 0");
  await page.evaluate(() => { __net.effectiveType = "slow-2g"; __net.dispatchEvent(new Event("change")); });
  expect(await isLite(page)).toBe(false);
});

test("Lichte modus: Wereld zonder bol (geo.js en world.json niet geladen), lijst met vlaggen, vragen tot het eindscherm", async ({ page }) => {
  await liteOn(page);
  const geo = [];
  page.on("request", (r) => { if (/geo\.js|world\.json/.test(r.url())) geo.push(r.url()); });
  await open(page);
  await tab(page, "spel");
  await page.locator('#subnav [data-gview="geo"]').click();
  const ex = exv(page);
  await expect(ex.locator("#glist .gpl")).toHaveCount(await hz(page, "geoPlaces().length"));
  await expect(ex.locator("canvas")).toHaveCount(0);
  await ex.locator("#glist .gpl").first().click();
  await expect(ex.locator("#geoinfo .gbig")).toBeVisible();
  await ex.locator("#exstart").click();
  for (let i = 0; i < 10; i++) {
    await expect(ex.locator(".opt:not([disabled])").first()).toBeVisible();
    const k = await hz(page, "ex.items[ex.i].opts.indexOf(ex.items[ex.i].ans)");
    // de eerste vraag fout: dan zegt hij hoe ver het ernaast ligt
    await ex.locator(`[data-opt="${i === 0 ? (k + 1) % 4 : k}"]`).click();
    if (i === 0) await expect(ex.locator("#fb")).toContainText("km verder");
    await ex.locator("#exnext").click();
  }
  await expect(ex.locator(".res h2")).toHaveText("9 / 10");
  expect(geo, "geen bol geladen").toEqual([]);
});

test("Lichte modus: Gaat het traag? één keer vragen; Nee wordt onthouden, Aanzetten zet hem aan", async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem("t")) { localStorage.removeItem("hz-liteask"); sessionStorage.setItem("t", "1"); } });
  await open(page);
  // de meting zelf: 3 seconden beelden tellen
  await hz(page, "fpsProbe(); 0");
  await expect.poll(() => page.evaluate(() => window.__fps || 0), { timeout: 8000 }).toBeGreaterThan(0);
  await page.evaluate(() => { document.getElementById("litebar")?.remove(); localStorage.removeItem("hz-liteask"); });
  const bar = page.locator("#litebar");
  await hz(page, "fpsDone(40); 0");
  await expect(bar, "vlot genoeg: niets vragen").toHaveCount(0);
  await hz(page, "fpsDone(12); 0");
  await expect(bar).toContainText("Gaat het traag? Lichte modus aanzetten");
  await bar.getByRole("button", { name: "Nee, bedankt" }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await hz(page, "fpsDone(12); 0");
  await expect(bar, "na Nee nooit meer").toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("hz-liteask"));
  await hz(page, "fpsDone(12); 0");
  await bar.getByRole("button", { name: "Aanzetten" }).click();
  expect(await isLite(page)).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hz-pref")).lite)).toBe("on");
  expect(await page.evaluate(() => localStorage.getItem("hz-liteask"))).toBe("yes");
});

test("Lichte modus: Opzoeken zoekt pas bij Enter; alle audio bewaren zegt eerst hoeveel MB", async ({ page }) => {
  await liteOn(page);
  const dict = [];
  page.on("request", (r) => { if (r.url().includes("/dict/")) dict.push(r.url()); });
  await open(page);
  await tab(page, "dict");
  await expect(exv(page).locator("#dlite")).toContainText("Enter");
  await exv(page).locator("#dq").fill("mingzi");
  await page.waitForTimeout(800);
  expect(dict, "niets tijdens het typen").toEqual([]);
  await exv(page).locator("#dq").press("Enter");
  await expect(exv(page).locator("#dres")).toContainText("名字");
  expect(dict.length).toBeGreaterThan(0);
  await page.locator("#setbtn").click();
  await page.locator("#offline").click();
  await expect(page.locator("#appmsg")).toContainText(/ongeveer \d+ MB/);
});

test("Oefenblad op het scherm: met pen of muis in de vakjes schrijven, vinger scrollt, ongedaan maken en wissen", async ({ page }) => {
  await open(page);
  await tab(page, "oef");
  await page.locator('#subnav [data-view="print"]').click();
  await exv(page).locator('[data-pmode="screen"]').click();
  await expect(exv(page).locator(".sheet.ink .srow").first()).toBeVisible();
  await expect(exv(page).locator("#doprint")).toHaveCount(0);
  const bxs = exv(page).locator(".sheet.ink .bxs").first();
  await bxs.scrollIntoViewIfNeeded();
  const box = await bxs.locator(".bx").nth(1).boundingBox();
  // donkere pixels in de canvas van de eerste rij
  const ink = () => bxs.evaluate((b) => {
    const c = b.querySelector("canvas.inkc"); if (!c) return 0;
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 100) n++; return n;
  });
  // muis
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 8 });
  await page.mouse.up();
  const one = await ink();
  expect(one).toBeGreaterThan(50);
  // pen (zoals de Apple Pencil) schrijft, vinger niet zolang Vinger schrijft uit staat
  const stroke = (type) => bxs.evaluate((b, type) => {
    const r = b.querySelectorAll(".bx")[3].getBoundingClientRect(), t = b.querySelector(".bx");
    const ev = (n, x) => t.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: 7, pointerType: type, pressure: 0.6, clientX: r.left + r.width * x, clientY: r.top + r.height * 0.3, button: 0 }));
    ev("pointerdown", 0.2); for (let x = 0.3; x <= 0.8; x += 0.1) ev("pointermove", x); ev("pointerup", 0.8);
  }, type);
  await stroke("touch");
  expect(await ink()).toBe(one);
  await stroke("pen");
  await expect(bxs.locator("canvas.inkp"), "voorspelling weg na het neerleggen van de pen").toHaveCount(0);
  const two = await ink();
  expect(two).toBeGreaterThan(one);
  await expect(exv(page).locator("#inkundo")).toBeEnabled();
  // het schrift blijft staan bij een andere schermbreedte
  await page.setViewportSize({ width: 820, height: 1000 });
  await page.waitForTimeout(400);
  expect(await ink()).toBeGreaterThan(50);
  await exv(page).locator("#inkundo").click();
  expect(await ink()).toBeGreaterThan(0);
  await exv(page).locator(".srow").first().getByRole("button", { name: "Wissen" }).click();
  expect(await ink()).toBe(0);
  await expect(exv(page).locator("#inkclear")).toBeDisabled();
  // vinger aan: nu schrijft de vinger wel
  await exv(page).locator('[data-pfinger="1"]').click();
  await expect(exv(page).locator(".sheet.ink.finger")).toHaveCount(1);
  await stroke("touch");
  expect(await ink()).toBeGreaterThan(0);
  await exv(page).locator("#inkclear").click();
  expect(await ink()).toBe(0);
  // de inkt ligt precies onder de muis, ook op een breed scherm (daar staat CSS zoom op de pagina)
  for (const width of [1000, 1700]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(200);
    await page.evaluate(() => inkClear());
    await bxs.scrollIntoViewIfNeeded();
    const b4 = await bxs.locator(".bx").nth(4).boundingBox();
    const y = b4.y + b4.height * 0.6;
    await page.mouse.move(b4.x + b4.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(b4.x + b4.width * 0.7, y, { steps: 6 });
    await page.mouse.up();
    const under = (cx, cy) => bxs.evaluate((b, [cx, cy]) => {
      const c = b.querySelector("canvas.inkc"), r = c.getBoundingClientRect();
      const px = Math.round((cx - r.left) / r.width * c.width), py = Math.round((cy - r.top) / r.height * c.height);
      return c.getContext("2d").getImageData(px, py, 1, 1).data[3];
    }, [cx, cy]);
    expect(await under(b4.x + b4.width * 0.5, y), `inkt onder de muis bij ${width}px`).toBeGreaterThan(100);
    expect(await under(b4.x + b4.width * 0.5, y + b4.height * 0.2), `niet ernaast bij ${width}px`).toBe(0);
  }
  // terug naar papier
  await exv(page).locator('[data-pmode="paper"]').click();
  await expect(exv(page).locator("#doprint")).toBeVisible();
});

test("gsm: tabbalk weg zolang het toetsenbord open is, terug als je het sluit (ook als het vakje gekozen blijft, zoals met de terugknop op Android)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  // het toetsenbord nabootsen: de zichtbare hoogte (visualViewport) wordt kleiner
  await page.addInitScript(() => {
    let h = null;
    Object.defineProperty(VisualViewport.prototype, "height", { get() { return h ?? window.innerHeight; }, configurable: true });
    window.__kbd = (open) => { h = open ? 380 : null; window.visualViewport.dispatchEvent(new Event("resize")); };
  });
  await open(page);
  await tab(page, "oef");
  await page.locator('#subnav [data-view="type"]').click();
  await exv(page).locator("#exstart").click();
  const tabs = page.locator("#tabs");
  await exv(page).locator("#pyin").focus();
  await expect(tabs).toBeVisible();                    // gekozen, maar nog geen toetsenbord
  await page.evaluate(() => window.__kbd(true));
  await expect(tabs).toBeHidden();
  await page.evaluate(() => window.__kbd(false));      // toetsenbord dicht, vakje nog gekozen
  await expect(exv(page).locator("#pyin")).toBeFocused();
  await expect(tabs).toBeVisible();
  await tab(page, "today");
  await expectContent(page, "Vandaag");
});

test("Back-up maken en terugzetten: voortgang, examens en restaurantrecord komen terug", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    localStorage.setItem("hz-exam", JSON.stringify([{ t: Date.now(), s: 17, n: 20 }]));
    localStorage.setItem("hz-rbest", "42");
    localStorage.setItem("hz-srs", JSON.stringify({ "c-1": { due: Date.now() + 864e5 * 30, s: 30, d: 5, reps: 3, lapses: 0, last: Date.now() } }));
  });
  await page.reload();
  await page.locator("#setbtn").click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#bkout").click()]);
  const file = await dl.path();
  const data = JSON.parse(fs.readFileSync(file, "utf8")).data;
  expect(data["hz-exam"][0].s).toBe(17);
  expect(data["hz-rbest"]).toBe(42);
  // alles wissen en terugzetten
  await page.evaluate(() => { for (const k of ["hz-exam", "hz-rbest", "hz-srs"]) localStorage.removeItem(k); });
  page.once("dialog", (d) => d.accept());
  await page.locator("#bkfile").setInputFiles(file);
  await expect(page.locator("#bkmsg")).toContainText("teruggezet");
  expect(await page.evaluate(() => [JSON.parse(localStorage.getItem("hz-exam"))[0].s, +localStorage.getItem("hz-rbest"), !!JSON.parse(localStorage.getItem("hz-srs"))["c-1"]])).toEqual([17, 42, true]);
  // ook meteen in de app, zonder herladen
  expect(await page.evaluate(() => window.__hz("[xhist[0].s, rbest]"))).toEqual([17, 42]);
});

test("offline: na één bezoek opent de app zonder internet, met kaarten en oefeningen", async ({ page, context }) => {
  await open(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();                       // nu onder de service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.waitForTimeout(1500);           // lettertypes en strokes.json bewaren
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#tabs [data-tab]")).toHaveCount(5);
  await expectContent(page, "Vandaag offline");
  await tab(page, "oef");
  await page.locator('#subnav [data-view="cards"]').click();
  await page.locator("#card").click();
  await expect(page.locator("#hw svg").first()).toBeVisible();   // trekvolgorde uit de bewaarde strokes.json
  await page.locator('#subnav [data-view="test"]').click();
  await exv(page).locator("#exstart").click();
  await exv(page).locator(".opt").first().click();
  await expect(exv(page).locator("#fb")).not.toBeEmpty();
  await context.setOffline(false);
});

test("Grammatica: 没有 (niet hebben) met uitleg, voorbeeldzinnen en oefenvragen; dialoog Heb je…? bij Lezen", async ({ page }) => {
  await open(page);
  await tab(page, "zin");
  await page.locator('[data-zview="read"]').first().click();
  await expect(exv(page)).toContainText("Heb je…?");
  await expect(exv(page)).toContainText("我没有哥哥，也没有姐姐。");
  await page.locator('[data-zview="gram"]').first().click();
  const g = exv(page).locator("details.gram").filter({ has: page.locator("summary", { hasText: "没有" }) });
  await expect(g).toHaveCount(1);
  await g.locator("summary").click();
  await expect(g).toContainText("nooit 不有");
  await expect(g.locator(".gline")).toHaveCount(2);
  // de oefenvragen met 没有: elke zin uit de dialogen gevonden, 不有 als foute keuze
  const qs = await page.evaluate(() => JSON.parse(window.__hz(`JSON.stringify(gramQs().filter(q=>q.w==="没有").map(q=>[q.blank, q.alt]))`)));
  expect(qs.length).toBe(3);
  for (const [blank, alt] of qs) { expect(blank).toContain("＿＿"); expect(alt).toContain("不有"); }
});

// ---------- XP en levels ----------
// eenmalig (per tab) een eigen XP-stand zetten, ook als de pagina daarna herlaadt
const xpStart = (page, val) => page.addInitScript((v) => {
  if (sessionStorage.getItem("xpset")) return; sessionStorage.setItem("xpset", "1");
  if (v === null) localStorage.removeItem("hz-xp"); else localStorage.setItem("hz-xp", JSON.stringify(v));
}, val);
const hzv = (page, s) => page.evaluate((s) => window.__hz(s), s);

test("XP: juist +10, fout 0, Typen +15, max. 3 keer per kaart per dag, Kaarten +5 alleen voor geplande of nieuwe kaarten, dagdoel +50 met reeksbonus, levels, level omhoog met Jiaojiao en extraatje", async ({ page }) => {
  await xpStart(page, { xp: 0, day: -1, per: {}, shown: 1, acc: "" });
  await open(page);
  await expect(page.locator("#v-ex [data-xpbar]")).toContainText("Lv 1");
  await expect(page.locator("#v-ex [data-xpbar]")).toContainText("0 / 100 XP");
  // Toets: één juist, één fout
  await tab(page, "oef");
  await page.locator('#subnav [data-view="test"]').click();
  await exv(page).locator("#exstart").click();
  const right = () => hzv(page, "ex.items[ex.i].opts.indexOf(ex.items[ex.i].ans)");
  await exv(page).locator(`.opt[data-opt="${await right()}"]`).click();
  expect(await hzv(page, "XP.xp")).toBe(10);
  await exv(page).locator("#exnext").click();
  const wrong = ((await right()) + 1) % 4;
  await exv(page).locator(`.opt[data-opt="${wrong}"]`).click();
  expect(await hzv(page, "XP.xp"), "fout = 0, er gaat niets af").toBe(10);
  // Typen: +15
  await page.locator('#subnav [data-view="type"]').click();
  await exv(page).locator("#exstart").click();
  await exv(page).locator("#pyin").fill(await hzv(page, "numbered(pyVariants(ex.items[ex.i].d.py)[0])"));
  await exv(page).locator("#pyin").press("Enter");
  expect(await hzv(page, "XP.xp")).toBe(25);
  // dezelfde kaart hoogstens 3 keer per dag
  expect(await hzv(page, `[xpAdd(10,"c-x"), xpAdd(10,"c-x"), xpAdd(10,"c-x"), xpAdd(10,"c-x")]`)).toEqual([10, 10, 10, 0]);
  // Kaarten: +5 voor een nieuwe of geplande kaart, één keer per dag; een kaart die niet aan de beurt is: 0 XP
  await hzv(page, "stopEx()");
  await page.locator('#subnav [data-view="cards"]').click();
  await expect(page.locator("#flipbtn")).toHaveText("Draai om");
  const x0 = await hzv(page, "XP.xp");
  await page.locator("#flipbtn").click(); await page.locator("#r3").click();
  expect(await hzv(page, "XP.xp"), "nieuwe kaart: +5").toBe(x0 + 5);
  await page.locator("#flipbtn").click();
  await hzv(page, "srs[cur.id] = {due: Date.now() + 864e5*10, s: 10, d: 5, reps: 2, lapses: 0, last: Date.now()}");
  await page.locator("#r4").click();
  expect(await hzv(page, "XP.xp"), "kaart die niet aan de beurt is: 0").toBe(x0 + 5);
  expect(await hzv(page, "XP.per['k:c-y'] = 1; xpAdd(5, 'k:c-y', false, 1)"), "één keer per kaart per dag").toBe(0);
  // dagdoel: +50 en 5 per dag van de reeks (reeks wordt 4: +20)
  expect(await hzv(page, "stopEx(); days = {last:dayNo()-1, streak:3, day:dayNo(), n:goal()-1}; const a0 = XP.xp; practiced(); XP.xp - a0")).toBe(70);
  expect(await hzv(page, "days = {last:dayNo()-1, streak:20, day:dayNo(), n:goal()-1}; const a1 = XP.xp; practiced(); XP.xp - a1"), "reeksbonus hoogstens 50").toBe(100);
  // levels: 100, 150, 200 ... XP per level
  expect(await hzv(page, "[xpLevel(99).L, xpLevel(100).L, xpLevel(249).L, xpLevel(250).L, xpLevel(700).L, xpNeed(1), xpNeed(5)]")).toEqual([1, 2, 2, 3, 5, 100, 300]);
  // level 5: venster met Jiaojiao, titel en de strohoed
  await hzv(page, `stopEx(); XP.xp = 695; XP.shown = 4; XP.per = {}; xpAdd(10, "lv")`);
  const dlg = page.locator("#lvdlg");
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText("Level 5!");
  await expect(dlg).toContainText("学生 Student");
  await expect(dlg).toContainText("strohoed");
  await expect(dlg.locator(".jj svg .jjx")).toHaveCount(1);
  await dlg.locator("#lvok").click();
  await expect(dlg).toBeHidden();
  expect(await hzv(page, "[XP.acc, XP.shown]")).toEqual(["hat", 5]);
  // Instellingen › Jij: balk, gekozen extraatje, de volgende nog op slot; Niets doet de hoed af
  await page.locator("#setbtn").click();
  const jij = page.locator("#jij");
  await expect(jij).toContainText("Lv 5");
  await expect(jij.locator('[data-set="acc"][data-v="hat"]')).toHaveAttribute("aria-pressed", "true");
  await expect(jij.getByRole("button", { name: "Eetstokjes (Lv 10)" })).toBeDisabled();
  await jij.locator('[data-set="acc"][data-v=""]').click();
  expect(await hzv(page, "XP.acc")).toBe("");
  await expect(page.locator("#jij .jj .jjx")).toHaveCount(0);
  // back-up neemt hz-xp mee
  expect(await hzv(page, "BK_KEYS.includes('hz-xp') && BK_KEYS.includes('hz-wotd')")).toBe(true);
});

test("XP: +10 stijgt op bij een juist antwoord, niet bij Minder beweging of in de lichte modus; bestaande gebruiker krijgt 10 XP per gekende kaart", async ({ page }) => {
  await xpStart(page, null);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("srsset")) return; sessionStorage.setItem("srsset", "1");
    const c = { due: Date.now() + 864e5 * 40, s: 30, d: 5, reps: 4, lapses: 0, last: Date.now() };
    localStorage.setItem("hz-srs", JSON.stringify({ 1: c, 2: c, 3: c, 4: { ...c, s: 3 } }));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  expect(await hzv(page, "[XP.xp, XP.shown]"), "3 gekende kaarten = 30 XP, geen feestje").toEqual([30, 1]);
  await tab(page, "oef");
  await page.locator('#subnav [data-view="test"]').click();
  await exv(page).locator("#exstart").click();
  const k = await hzv(page, "ex.items[ex.i].opts.indexOf(ex.items[ex.i].ans)");
  await exv(page).locator(`.opt[data-opt="${k}"]`).click();
  await expect(page.locator(".xpfly")).toHaveText("+10 XP");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await exv(page).locator("#exnext").click();
  await page.waitForTimeout(1100);
  const k2 = await hzv(page, "ex.items[ex.i].opts.indexOf(ex.items[ex.i].ans)");
  await exv(page).locator(`.opt[data-opt="${k2}"]`).click();
  await page.waitForTimeout(100);
  await expect(page.locator(".xpfly")).toHaveCount(0);
  expect(await hzv(page, "XP.xp")).toBe(50);
});

// ---------- Woord van de dag ----------
test("Woord van de dag: elke dag hetzelfde woord, alleen CHIN1-woorden, blokjes per lettergreep, hint meteen, winnen met XP en reeks, delen zonder antwoord, Nog een", async ({ page, browser }) => {
  await xpStart(page, { xp: 0, day: -1, per: {}, shown: 999, acc: "" });
  await page.addInitScript(() => {
    window.__copied = null;
    try { Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); } catch (e) {}
    // op een gsm opent Delen het deelmenu van het toestel (navigator.share), op de computer wordt het gekopieerd
    navigator.share = async (d) => { window.__copied = d.text; };
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page);
  // kaart op Vandaag
  await expect(exv(page).locator(".wdcard")).toContainText("Woord van de dag");
  await exv(page).locator("#wdgo").click();
  await expect(page).toHaveURL(/#spelen\/woord$/);
  const ans = await hzv(page, "wdKeyOf(wdOfDay(wdNo()).S)");
  const A = await hzv(page, "JSON.stringify(wdOfDay(wdNo()).S)").then(JSON.parse);
  // hetzelfde woord op een ander toestel (nieuwe browser, niets bewaard)
  const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage();
  await p2.addInitScript(() => { localStorage.setItem("hz-test", "1"); localStorage.setItem("hz-intro", "1"); });
  await p2.goto("http://localhost:8080/");
  await expect(p2.locator("#tabs [data-tab]")).toHaveCount(5);
  expect(await p2.evaluate(() => window.__hz("wdKeyOf(wdOfDay(wdNo()).S)"))).toBe(ans);
  await ctx2.close();
  // een vaste husseling: elk woord één keer per ronde
  expect(await hzv(page, "const pp = wdPerm(wdList().length); new Set(pp).size === pp.length && wdList().length > 50")).toBe(true);
  // geen CHIN1-woord, of geen 2 lettergrepen
  const inp = exv(page).locator("#wdin");
  await inp.fill("xxx1yyy2"); await inp.press("Enter");
  await expect(exv(page).locator("#wdmsg")).toContainText("staat niet in CHIN1");
  await inp.fill("ni3"); await inp.press("Enter");
  await expect(exv(page).locator("#wdmsg")).toContainText("2 lettergrepen");
  expect(await hzv(page, "wd.g.length")).toBe(0);
  // toonknoppen zetten een cijfer waar de cursor staat
  await inp.fill("lao"); await exv(page).locator('[data-wdtone="3"]').click();
  await expect(inp).toHaveValue("lao3");
  // de hint kan meteen, ook voor de eerste poging
  await expect(exv(page).locator("#wdhint")).toBeVisible();
  // 3 foute gokken (andere woorden), met de kleuren zelf nagerekend
  const others = (await hzv(page, `JSON.stringify(wdList().map(w=>[wdKeyOf(w.S), w.S]).filter(x=>x[0]!==wdKeyOf(wdOfDay(wdNo()).S)))`).then(JSON.parse)).slice(0, 3);
  const exp = (G) => G.map((g, k) => ["i", "f", "t"].map((p) => g[p] === A[k][p] ? "ok" : (g[p] === A[1 - k][p] && G[1 - k][p] !== A[1 - k][p] ? "near" : "no")));
  for (let r = 0; r < 3; r++) {
    await inp.fill(others[r][0]); await inp.press("Enter");
    const row = exv(page).locator(".wdgrid .wdrow:not(.wdlab)").nth(r);
    const got = await row.locator(".wdb").evaluateAll((bs) => bs.map((b) => ["ok", "near", "no"].find((c) => b.classList.contains(c))));
    expect(got, `rij ${r + 1}`).toEqual(exp(others[r][1]).flat());
    // symbool voor kleurenblinden
    const sym = await row.locator(".wdb i").allInnerTexts();
    expect(sym).toEqual(got.map((c) => ({ ok: "✓", near: "~", no: "✗" })[c]));
  }
  // hint; blijft na herladen
  await exv(page).locator("#wdhint").click();
  const nl = await hzv(page, "wd.w.d.nl");
  await expect(exv(page).locator(".wdhintt")).toContainText(nl);
  await page.reload();
  await expect(exv(page).locator(".wdgrid .wdrow:not(.wdlab) .wdb.ok, .wdgrid .wdrow:not(.wdlab) .wdb.near, .wdgrid .wdrow:not(.wdlab) .wdb.no")).toHaveCount(18);
  await expect(exv(page).locator(".wdhintt")).toBeVisible();
  // raden met toontekens in de 4e poging: 60 - 30 = 30 XP, reeks 1
  const marks = await hzv(page, "wdOfDay(wdNo()).d.py.split('/')[0]");
  await exv(page).locator("#wdin").fill(marks); await exv(page).locator("#wdin").press("Enter");
  await expect(exv(page).locator(".wdres")).toContainText("Geraden in 4 / 6");
  await expect(exv(page).locator(".wdres")).toContainText("+30 XP");
  expect(await hzv(page, "[XP.xp, WD.streak, wdAlive()]"), "alleen de XP van het woord: 60 - 3 x 10").toEqual([30, 1, 1]);
  // delen: nummer, 4/6, 4 rijen blokjes, niet het antwoord
  await exv(page).locator("#wdshare").click();
  await expect.poll(() => page.evaluate(() => window.__copied)).not.toBeNull();
  const txt = await page.evaluate(() => window.__copied);
  expect(txt).toMatch(/^Woord van de dag #\d+ · 4\/6\n/);
  expect(txt.split("\n").filter((l) => /🟩|🟨|⬜/.test(l))).toHaveLength(4);
  const w = await hzv(page, "JSON.stringify([wd.w.d.hz, wd.w.d.py])").then(JSON.parse);
  expect(txt).not.toContain(w[0]); expect(txt).not.toContain(w[1]);
  // voeg toe aan mijn kaarten
  await exv(page).locator("#wdadd").click();
  expect(await hzv(page, "hard.has(wd.w.d.id)")).toBe(true);
  await expect(exv(page).getByRole("button", { name: "Staat bij je kaarten" })).toBeDisabled();
  // Vandaag-kaart
  await tab(page, "today");
  await expect(exv(page).locator(".wdcard")).toContainText("Geraden in 4 / 6");
  await expect(exv(page).locator(".wdcard")).toContainText("Reeks: 1 dag");
  // Nog een: geen XP, geen reeks
  await exv(page).locator("#wdgo").click();
  await exv(page).locator("#wdmore").click();
  await expect(exv(page).locator("h2")).toContainText("Oefenwoord");
  const xp0 = await hzv(page, "XP.xp");
  await exv(page).locator("#wdin").fill(await hzv(page, "wdKeyOf(wd.w.S)")); await exv(page).locator("#wdin").press("Enter");
  await expect(exv(page).locator(".wdres")).toContainText("Geraden in 1 / 6");
  expect(await hzv(page, "[XP.xp - " + xp0 + ", WD.streak]")).toEqual([0, 1]);
  // past op 375 px
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Woord van de dag: 6 keer fout = niet geraden, reeks terug naar 0, het woord met uitspraak en betekenis", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("wdset")) return; sessionStorage.setItem("wdset", "1");
    localStorage.setItem("hz-wotd", JSON.stringify({ days: {}, streak: 5, best: 5, last: 0 }));
  });
  await page.goto("/#spelen/woord");
  await expect(exv(page).locator("#wdin")).toBeVisible();
  await page.evaluate(() => window.__hz("WD.last = wdNo()-1; saveWd()"));
  const others = await page.evaluate(() => JSON.parse(window.__hz(`JSON.stringify(wdList().map(w=>wdKeyOf(w.S)).filter(k=>k!==wdKeyOf(wdOfDay(wdNo()).S)).slice(0,6))`)));
  // een neutrale toon mag je ook met de volle toon van het teken typen (xue2sheng1 = xue2sheng); de blokjes tonen 5
  const [nk, full] = await page.evaluate(() => JSON.parse(window.__hz(`const T = wdOfDay(wdNo()), w = wdList().find(w=>w!==T && w.S.some((s,k)=>s.t===5 && wdOwn(cjk(w.d)[k], s.i+s.f)));
    JSON.stringify([wdKeyOf(w.S), w.S.map((s,k)=>s.i+s.f+(s.t===5 ? wdOwn(cjk(w.d)[k], s.i+s.f)[0] : s.t)).join("")])`)));
  expect(full).not.toBe(nk);
  await exv(page).locator("#wdin").fill(full); await exv(page).locator("#wdin").press("Enter");
  expect(await page.evaluate(() => window.__hz("wd.g.length"))).toBe(1);
  expect(await page.evaluate(() => window.__hz("wdKeyOf(wd.g[0])"))).toBe(nk);
  const tones = await exv(page).locator(".wdgrid .wdrow:not(.wdlab)").first().locator(".wdb b").allInnerTexts();
  expect([tones[2], tones[5]]).toContain("5");
  for (const k of others.filter((k) => k !== nk).slice(0, 5)) { await exv(page).locator("#wdin").fill(k); await exv(page).locator("#wdin").press("Enter"); }
  await expect(exv(page).locator(".wdres")).toContainText("niet geraden");
  await expect(exv(page).locator(".wdans .hz")).toHaveText(await page.evaluate(() => window.__hz("wdOfDay(wdNo()).d.hz")));
  await expect(exv(page).locator(".wdans [data-say]").first()).toBeVisible();
  expect(await page.evaluate(() => window.__hz("[WD.streak, WD.best, XP.xp]"))).toEqual([0, 5, 0]);
});

test("Kaarten: de trekvolgorde wordt niet gemaakt terwijl Kaarten verborgen is (geen svg met breedte -4), wel zodra je terugkomt", async ({ page }) => {
  const errs = [];
  page.on("console", (m) => { if (/attribute (width|height)/.test(m.text())) errs.push(m.text()); });
  await open(page);
  await tab(page, "oef");
  await page.locator('#subnav [data-view="cards"]').click();
  await expect(page.locator("#hw svg")).toHaveCount(1);
  await tab(page, "today");
  await hzv(page, "mkWriter()");
  expect(await hzv(page, "[W === null, wLazy]")).toEqual([true, true]);
  await tab(page, "oef");
  await expect(page.locator("#hw svg")).toHaveCount(1);
  expect(Number(await page.locator("#hw svg").getAttribute("width"))).toBeGreaterThan(50);
  expect(errs).toEqual([]);
});
