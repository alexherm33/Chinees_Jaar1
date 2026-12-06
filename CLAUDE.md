# CLAUDE.md

## Tests

- `tests/smoke.spec.js` (Playwright, Chromium) tests the built site in GitHub Actions before every
  deploy (`.github/workflows/pages.yml`). If it fails, nothing goes live.
- **New features always get a check in this test.** A new tab, exercise or game gets a test that
  opens it and plays it through to the end screen. A new kind of audio goes into `audioUrls()` in
  `site/index.html`.
- Selectors use button text or data attributes (`data-tab`, `data-view`, `data-zview`, `data-gview`,
  ids such as `#exstart` and `#exnext`), never CSS positions.
- The whole test must stay under 3 minutes.
- Running it locally: `npm install`, `npx playwright install chromium`, `npx playwright test`.
  With the installed Edge: set `PW_CHANNEL=msedge`.
  Without `site/audio` (GitHub generates it) the audio check is skipped.

## Spaced repetition (FSRS-5)

All cards (characters `DK.c` and words `DK.w`) are scheduled with FSRS-5, implemented by hand in
`site/index.html` (section "Herhalen op tijd: FSRS-5"; no library). Weights `FW` are the FSRS-5 defaults,
desired retention 0.9.

- **Storage:** localStorage `hz-srs`, one entry per card id:
  `{due, s, d, reps, lapses, last, xd}`.
  - `due` and `last` are timestamps in ms.
  - `s` is stability in days: the time after which recall is about 90 %.
  - `d` is difficulty, 1–10.
  - `xd` is the day number (`dayNo()`) of the last review from an exercise.
  - A card that isn't in `hz-srs` is new.
  - Save with `saveSrs()`. `hz-srs` is part of `BK_KEYS` (backup and restore).
- **Ratings:** 1 Again, 2 Hard, 3 Good, 4 Easy. In Kaarten these are the buttons Nog niet, Bijna,
  Ken ik and Makkelijk, and keys 1–4.
  - `fsrsAll(card)` returns the four possible next states.
  - `srsRate(d, g)` applies one.
  - `fsrsLabel()` gives the "comes back in" text under the buttons.
- **Scheduling rules:**
  - New card: stability starts at `w[g-1]`, difficulty at `D0(g)`.
  - Review: the stability and difficulty formulas of FSRS-5.
  - Same-day review: short-term stability `s * exp(w17 * (g - 3 + w18))`.
  - Again: due again in 10 minutes. Kaarten also puts the card back 3 places in the queue.
  - Hard, Good and Easy: the interval `round(s)` days, then due at local midnight of that day.
  - Intervals are kept strictly in order: Hard < Good < Easy (Good at least 2 days), so each button
    shows a different time. If two rounded labels match ("2 mnd"), `fsrsLabel()` shows days instead.
- **Exercises** (Vandaag, Toets, Luisteren, Typen, Memory, Wereld, Bouw het teken, Examen):
  - `exReview(d, good)` gives Good for a correct answer and Again for a wrong one.
  - At most once per card per day (`xd`), so a long Toets doesn't count extra.
  - Examen only reports mistakes (Again) when it is handed in; correct and unanswered questions don't count.
  - Bouw and Examen can ask characters that are not cards (word characters from `BOUW_X`, id `bx-…`,
    `tts:true`); `exReview` skips them because they are not in `CARDS`.
  - "Fouten oefenen als kaarten" (`exhard`) opens the temporary selection `st.les = "fout"` (`FOUT`,
    characters and words together), only in Kaarten: `show()` calls `foutEnd()` when you leave Kaarten,
    which restores `foutPrev`; `store.set` never writes `les: "fout"` to `hz-pref`. `foutCards()` maps each mistake to cards: the card itself;
    grammar: only the right answer in the blank; numbers: each character. Only real card mistakes go
    to the `hard` set.
  - Questions with `nocard` (Getallen, Grammatica, the tone questions in Vandaag) and the Tonen
    exercise are not cards and don't count.
- **Derived states:**
  - `isDue`: the due day is today or earlier.
  - `isKnown` ("gekend"): `s >= 21`.
  - `isLearning`: reviewed but not known yet.
  - `isHard` ("Moeilijk"): not known yet and (`lapses >= 2` or `d >= 8`), or in the `hard` set.
    The `hard` set holds cards that were wrong in an exercise or rated Nog niet; Ken ik or
    Makkelijk removes them.
- **Order:**
  - Kaarten: due cards first (oldest due first), then new cards; cards that aren't due are skipped.
  - Vandaag: the same, then hard cards, up to the daily goal (`mixCards()`, at least 7 cards),
    plus 5 other questions.
- **Migration:** on first load without `hz-srs`, `srsLoad()` converts the old Leitner data
  (`hz-box` box 0–3 and `hz-due`):
  - stability `max([0.4, 1.5, 5, 21][box], old interval)`;
  - the old due date is kept.
  - `hz-box` and `hz-due` stay as a backup and are no longer written.
  - Restoring an old backup without `hz-srs` runs the same conversion.
- **Undo** (Kaarten, 5 s or Ctrl/Cmd+Z) restores the card's `srs` entry, the `hard` flag and the
  day count.

## Lichte modus

- `st.lite` in `hz-pref`: `auto` (default), `off` or `on`. `lite()` is the effective state; the class
  `html.lite` is set by the inline script in `<head>` (`hzLiteAuto()`: `connection.saveData === true` or
  `deviceMemory <= 1` or `connection.effectiveType` 2g/slow-2g, Chromium only; no CPU-core rule) and by `applyLite()`.
  A `connection` change event re-applies it while the setting is Automatisch.
- `fpsProbe()` counts frames for 3 s (globe mount, card flip); `fpsDone(fps)` shows the banner `#litebar`
  once below 25 fps. The answer is stored in localStorage `hz-liteask` (`yes`/`no`): never asked again.
- In light mode: Wereld uses the list (`geoListHtml`, `geoBox`), `waar`/`hoor` become choice questions
  (`geoItem`), `geoMount`/`geoLoad` are never called; `calm()` = light mode or prefers-reduced-motion;
  no flip animation in Kaarten; `AU.preload = "none"`; Opzoeken only on Enter; `saveOffline` warns with MB first.
- Tests pin a normal device in `beforeEach` (`deviceMemory` 8, `saveData` false, `hz-liteask` = no).

## XP, levels and Woord van de dag

- `xpAdd(n, key, quiet)` is the only way to give XP. `key` is a card id (or `"q:…"`, `"z:"+hz`, `"rp:"+hz`, `"r:"+order`):
  at most `XP_CAP` (3) times per key per day; `null` = no cap (daily goal, Woord van de dag). Never subtract XP.
- Amounts: correct 10; Kaarten rating (Bijna or better) 5, only for cards that are due or new (`xpFresh`), key `"k:"+id`
  with cap 1 (`xpAdd`'s 4th argument); Kaarten Zelf tekenen 15 (≤ `X_DRAW_MAX` mistakes), same rule, key `"kd:"+id`; Typen and speaking (Rollenspel, `chkJudge`) 15;
  Examen 20 per correct question at hand-in (one summed `xpFly`); daily goal in `practiced()` 50 + min(50, 5 × streak).
- Levels: `xpNeed(n) = 100 + 50(n-1)`, `XP_TITLES`, `XP_EXTRAS` (every 5 levels; drawn in `jiaojiao()` via `jjAcc()`).
  Level-up dialog `#lvdlg` via `lvMaybe()` only when no exercise runs (`ex` null; polled every 800 ms).
- Storage `hz-xp` = `{xp, day, per, shown, acc}`; first load without it: 10 XP per known card. Kaarten Undo restores XP.
- Woord van de dag (`gview` `woord`, `wdView`): `wdList()` = 2-syllable `DK.w` words; `wdOfDay(n)` uses a fixed
  mulberry32 shuffle (seed 20261201) and `wdNo()` = days since `WD_START` + 1. Changing the word list changes the order.
  Neutral tones: the regex also accepts the character's own full tone (`wdOwn`, built from all cards and sentences); the
  guess is stored as tone 5. The hint is available from the first try. Storage `hz-wotd`; the open game is `wd` (not `ex`). Both keys are in `BK_KEYS`.
- Tests: `beforeEach` sets `hz-xp` with `shown: 999` so no level-up dialog opens in other tests.

## Data files

- `site/data/restaurant.json` (products and 80 fixed orders for Jiaojiao's Restaurant) is generated by
  `node tools/make_restaurant.js`. Change the generator, not the JSON.
- `tools/make_audio.py` records each order as `audio/r-<id>.mp3` and `r-<id>-slow.mp3`.
- `audioUrls()` is async because it reads that file.
- `site/fonts/` (self-hosted Figtree and a Noto Serif SC subset, `fonts.css`, `chars.txt`) is generated by
  `node tools/make_fonts.js`. Rerun it after adding Chinese text to the site; the smoke test fails if a
  character is missing from `chars.txt`. No links to fonts.googleapis.com or fonts.gstatic.com.

## Pinyin

- One rule everywhere: a word is written together (nánpéngyou, xīngqīyī, sānshísì, shí'èr), with spaces
  only between words. Hundreds and 零 are separate words (yībǎi líng wǔ). `numZh()` builds number pinyin
  with `pyJoin()`, which adds the apostrophe before a, e or o.
