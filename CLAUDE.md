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
