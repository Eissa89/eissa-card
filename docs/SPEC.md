# Eissa Card v5 — upgrade spec

Status: **as built (v5.0.0).** Written before the code and updated after the build so it matches what shipped; where the build differs
from the first plan the text says so. What was measured, and what was not, is in `NOTES.md`.

## 1. Objective

Upgrade the bilingual (AR/EN, RTL/LTR) static portfolio at `eissa89.github.io/eissa-card` with four effects the owner chose, plus a few
supporting improvements, **without** a build step, without breaking GitHub Pages, and without making the site slower for people who
do not want motion.

| # | Effect | Source of the idea | What the visitor sees |
|---|--------|--------------------|-----------------------|
| 1 | Ink-bleed theme switch | `ink-bleed-theme-changer` | Click the theme button: the other theme spreads out of the button like ink on wet paper (WebGL2). View Transition circle reveal, then CSS cross-fade, when WebGL2, snapshots or motion are unavailable. |
| 2 | Image preloader | `next-timeline-scale` | A short GSAP intro: the owner's own portraits stack in, fly into the hero card, the overlay lifts. Once per tab session, skippable. |
| 3 | Three.js hero | Three.js skills | A calm field of dots behind the hero that ripples around the pointer ("the red stillness"). Colour comes from the live `--accent`. |
| 4 | Scroll-world shell | `scroll-world` | `/world/` — a scroll-scrubbed tour of THE RED STILLNESS case study: a title card plus six chapters (seven scenes). Plays seven scroll-scrubbed clips (a desktop version and a cropped phone version of each, rendered by `tools/world-clips/`); other footage can replace them under the same file names. |

Supporting work ("suggest more"): saved theme/language applied before first paint, WebP hero and avatar, a correct square PWA icon,
a skip-intro control, a smoke test that ships in the repo.

**Design constraint taken from the site itself.** The flagship case study on this page ends with *"drop the heavy visual atmosphere in favour of
simplicity, speed and content quality"*. So every effect must earn its cost: lazy-loaded, capped, off for reduced-motion / Save-Data, and
never able to block or break the page. Failure always degrades to the current site.

## 2. Commands

```
python3 -m http.server 8080                         # preview (any static server works)
node tests/smoke.mjs                                # serves this folder itself and runs the smoke test
node tests/smoke.mjs --url=http://localhost:8080/   # or test an already running / deployed site
```

The smoke test needs Playwright once (`npm i -D playwright && npx playwright install chromium`). No install, no bundler for the site
itself. Deploy = commit the folder to the Pages branch.

## 3. Project structure (overlay on the existing repo root)

```
index.html                      modified (see §4 and NOTES §3): head boot script, fx.css link, intro overlay, hero wrapper + canvas,
                                CTA row + 2 i18n keys, WebP images, deferred script tags
assets/fx/fx.css                all effect styles (one file, one request)
assets/fx/preloader.js          GSAP intro
assets/fx/ink-bleed.js          WebGL2 ink transition + View Transition / CSS fallbacks
assets/fx/hero-3d.js            Three.js dot field (lazy, render-on-demand)
assets/img/                     hero-portrait-600.webp, hero-portrait-900.webp, avatar-192.webp, icon-192.png, intro/01..09.webp
world/                          index.html, world.css, world.js (config + glue), scrub-engine.js (vendored, unmodified),
                                assets/scene-0..6.webp + scene-0..6-m.webp (posters), assets/vid/ (7 desktop + 7 phone clips)
tools/world-clips/              renders and encodes those clips, and measures them (README inside)
docs/SPEC.md, docs/NOTES.md     this file; what changed, how to tune, what was and was not verified
tests/smoke.mjs                 browser smoke test (36 checks, 39 with the libraries; --world-frames adds contrast on video frames)
```

Changed from the first plan: the first-paint script is inline in `<head>` (it has to run before first paint, so there is no `boot.js`),
the styles are a separate `fx.css` instead of an inline block, and there are nine intro frames plus the hero image itself as the tenth.
Original PNGs stay in place (OG/JSON-LD/Twitter cards still point at `1000081078.png`).

## 4. Code style

- Vanilla JS, `"use strict"`, one IIFE per file, classic scripts with `defer` (works from `file://`; no modules needed on our side — Three.js is
  pulled in with a dynamic `import()`).
- Third-party code only from pinned CDN versions (GSAP 3.12.5, html2canvas 1.4.1, Three.js 0.160.0), loaded lazily, always behind a
  `try/catch` with a safe fallback.
- State is on `<html>` classes/data attributes (`dark`, `fx-intro`, `fx-ink-run`, `fx-theme-fade`), events are `CustomEvent`s on `window`
  (`eissa:themechange`, `eissa:intro-done`). Status APIs for tests and debugging: `InkBleed.status()`, `EissaHero.status()`, `EissaWorld.status()`.
- Existing site code is touched only at these seams: the head boot script, `setTheme` (dispatches an event), the theme button click
  (asks `InkBleed.toggle()` first), and a handful of markup edits (images, hero wrapper, intro overlay, one CTA row). The language switch is
  untouched. The full list is in `NOTES.md` §3.
- `world/scrub-engine.js` is vendored byte-for-byte; all RTL, mobile and brand adaptation lives in `world.css` / `world.js`, so the engine can be swapped.
- Comments in English; user-facing strings go through the existing `translations` object (AR + EN) on the main page and a generated `COPY`
  block (copied from the same `rs.*` strings) in `world.js`; `tests/smoke.mjs` fails if the two copies drift.

## 5. Testing strategy

Verification levels, reported honestly in `NOTES.md`:
- **Real browser, real code:** layout, CSS, preloader markup/failsafe, ink-bleed WebGL2 shader + compositing, theme/lang persistence, reduced motion, mobile viewports, console errors. Headless Chromium 158 via Playwright, software WebGL.
- **Real browser, stand-in library:** GSAP, html2canvas and Three.js cannot be downloaded in the build sandbox (network is blocked), so tests use small API-compatible stand-ins served through request interception. They prove *our* logic and call sequence, not the vendors' internals.
- **Not verifiable here:** the real libraries' output, real GPUs / Safari / Firefox, real iOS scrubbing, MP4/H.264 playback, screen readers, Lighthouse. Listed as a manual checklist in `NOTES.md`.
- **Suites (all passing on the final build):** ink-bleed 18, intro 54, hero 72, world 64, whole-page original-vs-new 84, `tests/smoke.mjs` 21 (also mutation-checked: it fails when an image is missing, when copy drifts, when `world.js` throws, or when a `color-mix()` returns to the page CSS).
- Runtime guards in the shipped code: html2canvas output sanity-check (size + luminance + alignment) before trusting it; intro and hero have hard failsafes; any exception falls back to the old behaviour.

## 6. Boundaries

- **Always:** keep AR/EN + light/dark working; keep every effect optional; keep the site usable with JS or CDN blocked; honour `prefers-reduced-motion`, Save-Data, and `inert`/focus rules during the intro; make no unrequested visual change to the existing page (the whole-page suite compares screenshots of the original and the new page).
- **Ask first / not done:** changing copy, colours, fonts, section order, analytics, OG image. No new dependencies beyond GSAP, html2canvas, Three.js (all CDN, lazy).
- **Never:** hotlink third-party images (the demo's Pinterest URLs are replaced by the owner's portraits), ship un-pinned CDN versions, block first paint on a CDN.

## 7. Success criteria and outcome

| # | Criterion | Outcome |
|---|-----------|---------|
| 1 | With CDNs blocked the page looks and works like v4.2, plus faster images, the static dots behind the hero and the *Enter the world ✦* link. | Met (whole-page suite, CDNs blocked; `/world/` also with JS off). |
| 2 | Theme toggle: ink spreads from the button in ≤ 1.6 s (1.4 s), ends on the correct theme, persists, works in AR and EN, and double-clicking ends in the right theme. | Met in tests (stand-in html2canvas). |
| 3 | Intro: plays at most once per session, can be skipped (button, Esc, Enter, click/tap, resize), never leaves the page inert, never plays under reduced motion, Save-Data or on deep links. | Met in tests; measured length 3.1–3.2 s. |
| 4 | Hero dots: no console errors, zero GPU work when nothing moves, paused off-screen/hidden tab, static fallback for reduced motion and no-WebGL. | Met in tests (stand-in Three.js, software GL). By design the canvas rests about three quarters of the time (a self-dropping ripple is alive 3.6 s of every 11–19 s). |
| 5 | `/world/`: scrolls through the scenes in AR and EN; each scene scrubs a clip with the scroll (the desktop clip, or the cropped phone clip on phones), shows its poster until the clip is ready, and stays on posters for Save-Data / reduced motion. | Met; the shipped H.264 clips were scrubbed in headless Chromium at desktop and phone sizes, in AR and EN. Not tried on a real phone, Safari or Firefox. |
| 6 | Hero image weight drops from 2.4 MB to < 120 KB; header/footer avatars from 2.4 MB to < 10 KB. | Met: 18 KB (600 w) / 55 KB (900 w); avatar 3.9 KB. First-visit same-origin bytes 2 502 KB → 292 KB. |

## 8. Decisions taken (defaults, easy to change)

- Intro length (~3 s) and once-per-session rule → `assets/fx/preloader.js` constants.
- Ink origin = centre of the theme button; duration 1.4 s → `ink-bleed.js` constants.
- Hero ambient ripple every 11–19 s (so the canvas rests most of the time) → `hero-3d.js` constants; delete `scheduleAmbient(true)` to remove it.
- `/world/` is dark-only by design (cinematic page); the portfolio keeps both themes. In Arabic the footage is mirrored so the
  subject sits opposite the text (`MIRROR_IN_RTL` in `world.js`).
- PWA icon is a square face crop (the original declared a non-square 1200×1500 PNG as 192×192); the header/footer avatar keeps the original whole-portrait framing.
- Whether to vendor GSAP / Three / html2canvas locally instead of the CDN: recommended for production, not done (`NOTES.md` §8).
