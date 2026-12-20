# Eissa Card v5 — notes

What changed, how to tune it, what was checked and what was not. Read this before you push.
(A short Arabic summary is at the end — ملخص بالعربية في آخر الملف.)

## 1. The short version

You asked for four effects and for suggestions. All four are in. Each one is optional and fails soft: with a blocked CDN, JS
off, `prefers-reduced-motion`, Save-Data or a 2g/3g connection the page falls back to the v4.2 page (plus the static dots behind
the hero and the *Enter the world ✦* link, which are plain CSS/HTML).

| # | Effect | Files | To switch it off |
|---|--------|-------|------------------|
| 1 | Ink-bleed theme switch | `assets/fx/ink-bleed.js` | delete its `<script>` line at the bottom of `index.html`; the theme button then does the plain switch it always did |
| 2 | Image preloader (intro) | `assets/fx/preloader.js` + the boot script in `<head>` | in that boot script change `var play = true;` to `var play = false;` |
| 3 | Three.js hero dots | `assets/fx/hero-3d.js` | delete its `<script>` line; the static CSS dots stay |
| 4 | Scroll-world | `world/` | delete the "Enter the world ✦" row from `index.html` (and the `world/` folder if you like) |

Plus the "suggest more" items that are already done: saved theme/language applied before first paint, hero and avatars as WebP,
a correct square PWA icon, a *Skip intro* button (Esc / click / tap also skip), a 1200×630 share image (78 KB; the old one was a
2.4 MB PNG, too big for WhatsApp previews), an opt-in lighter loading mode for the ink effect (§4.1), `tests/smoke.mjs`, and a GitHub
Actions workflow that runs it (§9). More ideas are in §10.

## 2. Install and revert

1. Unzip over the repository root (the folder that holds `index.html`). Only `index.html` is replaced; `assets/fx/`,
   `assets/img/`, `world/`, `docs/`, `tests/` and `.github/` are new. Your three PNGs are untouched (the hero fallback image and the
   JSON-LD still use `1000081078.png`; the Open Graph and Twitter tags now use the new share image).
2. Commit and push. There is nothing to build. GitHub Pages serves it as it is.
3. Revert: `git revert <the commit>`, or restore the old `index.html` and delete the new folders.

Everything uses relative URLs, so it works from `https://eissa89.github.io/eissa-card/` (a sub-folder) and from a custom domain.

## 3. What changed in `index.html`

`index.html` went from 140.8 KB to 145.0 KB. Every edit is small and listed here; nothing else on the page was touched
(copy, colours, fonts, section order, analytics, JSON-LD).

| Where | Change |
|-------|--------|
| `<head>`, replaces the version meta (4.2.0 → 5.0.0) | **Boot script.** Applies the saved theme and language before first paint (the original did it from a script at the end of `<body>`, so a dark-mode or English visitor could see a flash of the default first). Sets `window.EISSA_FX`. Decides whether the intro plays: **not** with reduced motion, Save-Data / 2g, a deep link other than `#` or `#hero`, or when it already played in this tab session. Preloads the first intro frame and warms up the connection to cdnjs. |
| after the inline `<style>` | `<link rel="stylesheet" href="assets/fx/fx.css">` — all effect styles live there. |
| first thing in `<body>` | The intro overlay markup (`#fx-intro`, with the *Skip intro* button). Hidden unless `<html class="fx-intro">`. |
| header avatar, resume avatar | `1000081078.png` → `assets/img/avatar-192.webp`. Same whole-portrait framing as before (CSS `object-fit: cover` still does the cropping); 3.9 KB instead of 2.3 MB. |
| hero image | A WebP `<source>` with `srcset`/`sizes` (600 w and 900 w) in front of the existing `<img>`; the PNG stays as the fallback. |
| manifest (inline JS) | Icon → `assets/img/icon-192.png`, a real 192×192 square face crop. The original declared the non-square 1200×1500 PNG as 192×192. Revert: change the URL back. |
| Open Graph / Twitter tags | `og:image` and `twitter:image` → `https://eissa89.github.io/eissa-card/assets/img/share-1200x630.jpg` (1200×630 JPEG, 78 KB: your poster centred on matching paper, made from `1000081078.png`). The old tags pointed at the 2.4 MB PNG and declared it as 1200×1500 although it is 1122×1402; Meta documents "under 600 KB" for WhatsApp previews and other sources report about 300 KB, so it was probably never shown there. `og:image:width/height` now say 1200×630 and `og:image:type` was added. The JSON-LD `image` keeps the portrait. Revert: put the old URL back. Note that link-preview caches (WhatsApp, Facebook, X) keep the old image for a while; their debuggers can re-scrape. |
| hero `<section>` | Wrapped in `<div class="hero-stage">` together with `<canvas id="fx-hero-canvas">` (the 3D dots sit behind the content). |
| case-study subtitle | A new row with the *Enter the world ✦* link to `world/`, plus the `rs.world_cta` strings (AR and EN). The GitHub button keeps its place. |
| `setTheme()` | Dispatches `eissa:themechange` (the hero re-reads `--accent`). |
| theme button click | Asks `InkBleed.toggle()` first; if it is missing or declines, the old `setTheme(...)` runs. |
| end of `<body>` | Three `defer` script tags: `preloader.js`, `ink-bleed.js`, `hero-3d.js`. |

The language switch needed no change: the boot script and `world/` both read the existing `site_lang` / `site_theme` keys.

## 4. The effects

### 4.1 Ink-bleed theme switch — `assets/fx/ink-bleed.js`

* On click the *target* theme is captured with html2canvas (only a region around the viewport, never the whole long page), then a
  WebGL2 shader spreads it out from the theme button like ink on wet paper for 1.4 s. The real theme is applied underneath and the
  overlay fades out.
* Tiers: **ink** (WebGL2 + snapshot) → **View Transition** circle reveal → **CSS cross-fade**. Reduced motion switches instantly.
  A second click while the ink is moving settles it and goes back; the page always ends on the right theme.
* The snapshot is sanity-checked (theme colours and vertical alignment) before it is trusted. If it is wrong or not ready yet, that
  click uses the next tier and the following click gets the ink.
* **Rule for your CSS:** inside `<body>` do not use `color-mix()`, `oklch()`, `oklab()`, `lab()`, `lch()`, `hwb()`, `color()` or
  `light-dark()`. Browsers compute them to `color(srgb …)` / `oklab(…)` forms that html2canvas 1.4.1 cannot parse; it throws, every
  snapshot fails, and the ink quietly falls back to the circle reveal. (`tests/smoke.mjs` checks this in both themes. Your original
  CSS is clean; the first version of my hero dots used `color-mix()` and was caught and fixed.) Styles for `/world/` are not affected.
* **Arabic and letter-spacing:** your page tracks its Arabic kickers and headings (`letter-spacing` of about 1–2.6 px). html2canvas
  paints text that has a non-zero letter-spacing one character at a time, and a letter drawn alone cannot join its neighbours. So
  `prepareClone()` zeroes the tracking on Arabic-bearing elements in the snapshot clone only (`untrackArabic()`); the live page is
  untouched. Measured on your page at 768–1440 px: no element or page height changes, and the width of a few short labels moves by
  at most about 10 px for the 1.4 s the snapshot is on screen. Latin text is left alone. The screenshots from the first GitHub run
  with the real library (headline, menu, body text and the small kickers) show the Arabic with its letters joined. I have not looked
  at the version without this fix, so I cannot say how much it matters; if Arabic headings ever look odd *during* the ink (and fine
  after it), `untrackArabic()` is where to look.
* **Pills (a dot and a text in a rounded box):** html2canvas 1.4 paints every block-level box before any inline-level box. An
  `inline-flex` box with its own background whose children are flex items (block-level) is therefore painted children first,
  background last, and comes out *empty*. In the same screenshots the "FRONTEND DEVELOPER" badge under your name did exactly that.
  `prepareClone()` now gives such boxes `position: relative` in the snapshot clone only (`liftInlineBoxes()`), which makes the
  library paint each box as a unit and moves nothing. On your page that one badge is the only box built this way, at every width and
  in both languages and themes. If you add another badge made of an inline-flex box with a dot or icon *element* and a text *element*
  inside, nothing needs to be done: the same function covers it, and the smoke test (§9) fails if a pill ever comes out empty.
* **Cost to know about:** after the page loads (and the intro is done) the script loads html2canvas from the CDN when the browser
  is idle and takes a snapshot, so the first click is already ink. Every visitor who is eligible pays for that, including those who
  never touch the toggle. Visitors with reduced motion, Save-Data or a low-memory device (≤ 2 GB) never download it: for them the
  ink tier is off and the theme button uses the View Transition / fade. If you would rather nobody paid for it until they reach for the
  button, set `PREWARM = "intent"` (below): html2canvas is then only loaded after the first hover, focus, touch or click on the theme
  button. The trade-off: that first switch is usually the circle reveal (the snapshot is not ready in time) and the ones after it are ink.
* Knobs (top of the file): `DURATION` (1.4 s), `CSS_FADE_MS`, `VT_MS`, `MAX_SCALE` (1.5, snapshot resolution cap),
  `MOBILE_INK` (`false` = phones use the View Transition / fade only and never download html2canvas), `PREWARM` (`"load"` = default,
  snapshot right after load; `"intent"` = only once the visitor reaches for the theme button), `SPREAD`, `PARAMS`, `RIM`,
  `HTML2CANVAS_URL`.

### 4.2 Image preloader — `assets/fx/preloader.js`

* Ten frames stack in, fly into the hero portrait card, and the overlay lifts: about 3 s in total, once per tab session. Frames 01–09
  are crops of your own three portraits (`assets/img/intro/01..09.webp`, 4:5, 360×450, 4–12 KB each); the tenth frame is the hero
  image itself, so the landing is exact. To change the frames, replace the nine files with any 4:5 images.
* It never blocks the page: if GSAP or the frames are not ready within 2.6 s the intro is skipped; whatever happens the intro is
  over 5.5 s after navigation start; and a CSS-only failsafe hides the overlay after 6 s even if the script never runs. Scrolling is
  locked and the page is `inert` only while the intro actually runs, and both are always released.
* Skip with the *Skip intro* button, Esc, Enter, click/tap, or by resizing the window.
* Knobs: `MAX_WAIT_MS` (2600), `HARD_LIMIT_MS` (5500), `LATE_MS` (3000: if the page was already slow to load, skip the intro),
  `D` (base tween, 0.5 s), `STACK_STAGGER`, `MOVE_STAGGER`, `FRAME_URLS`, and `GSAP_SRI` (see §8).
* Once-per-session is a `sessionStorage` flag (`eissa_intro_v5`). Clear it, or open a new tab, to see the intro again.

### 4.3 Three.js hero — `assets/fx/hero-3d.js`

* A field of a few thousand accent-coloured dots (under 4 000 on desktop, fewer on phones) on a tilted plane behind the hero. It is perfectly still until the pointer (or a tap)
  touches it; then ripples spread and fade, and every 11–19 s a drop falls on its own near the portrait. Colour is read live from
  `--accent`, so light/dark just works.
* **Restraint is the point:** Three.js is imported lazily, after the intro, when the browser is idle, and only if motion is allowed,
  Save-Data / 2g / 3g are off, the device is not low-memory (≤ 2 GB) and WebGL exists. There is no permanent animation loop: frames
  are drawn only while a ripple is alive (the canvas rests about 75 % of the time), nothing runs when the hero is off-screen or the
  tab is hidden, one draw call, pixel ratio capped at 1.5.
* Fail soft: any error, a blocked CDN or a lost GL context removes the canvas; the static CSS dots (`.hero-stage::before` in
  `fx.css`) remain. Those static dots use fixed `rgba()` values equal to `--accent` in each theme (see the rule in §4.1); the WebGL
  dots follow `--accent` by themselves, so if you change `--accent` also update the two `rgba()` values in `fx.css`. Reduced motion shows only the static dots. Print hides all of it.
* Knobs: `THREE_URLS`, `DPR_CAP`, `SPACING` (density), `DOT` (size), `TILT_WIDE` / `TILT_TALL`, `ALPHA_LIGHT` / `ALPHA_DARK`,
  `AMBIENT_FIRST_MS` / `AMBIENT_MIN_MS` / `AMBIENT_MAX_MS` (the self-dropping ripples; to turn them off delete the single
  `scheduleAmbient(true);` call, after which the canvas only draws when someone moves the pointer), `LIFE`, `POINTER_GAP_MS`.
  Only long-stable Three.js API is used, so bumping the version in `THREE_URLS` is safe.

### 4.4 Scroll-world — `world/`

* `world/index.html` is a separate dark, cinematic page: a title card plus the six chapters of THE RED STILLNESS, in Arabic or
  English (it follows the site's `site_lang`, and has its own AR/EN button that remembers your scroll position). RTL is handled in
  `world.css` / `world.js` only; the engine is untouched.
* `world/scrub-engine.js` is the scroll-world skill's engine, **vendored byte-for-byte** under a 13-line attribution header, so it
  can be replaced by a newer copy any time. Its licence was not stated in the archive: check the upstream terms before you
  redistribute it outside this site.
* **Video (today):** each scene plays a scroll-scrubbed clip, with its first frame as the poster. Desktop gets
  `world/assets/vid/<id>.mp4` (1920 × 1080); phones get `<id>-m.mp4`, the middle strip of the *same frames* (720 × 1284), so there
  is one set of footage, not two. The posters are `world/assets/scene-0..6.webp` and `scene-0..6-m.webp`. The clips are **rendered,
  not filmed and not AI-generated** (`tools/world-clips/`, with its own README): abstract light in the site's colours, one continuous
  56-second camera move cut into seven 8-second clips, so each clip ends on the exact frame the next begins with (the seams match
  to 44–51 dB PSNR after encoding) and the look cannot drift between scenes. The subject sits at 64% across and 43% down the desktop
  frame, which is the centre of the phone strip. The left third of the desktop frame carries about 4% of the per-pixel light of the
  rest (worst frame 18%), so the text stays readable; in Arabic the page mirrors the footage and the quiet side is on the right.
  Size: 15.5 MB for the seven desktop clips (1.4–4.5 MB each) and 7.9 MB for the seven phone clips (0.4–2.9 MB each); a visitor
  downloads one set, each clip only when they scroll within about 1.6 screens of it. Save-Data / 2g and reduced motion get the posters
  only.
* **Swapping in other footage** (for example AI-generated clips; optional) — keep the file names and follow
  `tools/world-clips/README.md` (encode and phone crop), or edit only the config block at the top of `world/world.js`:
  * `CLIPS = { intro: "assets/vid/intro.mp4", s1: "assets/vid/s1.mp4", … s6 }` one scrubbed clip per scene (any subset; a scene
    without one stays a still);
  * `CLIPS_MOBILE` the phone encodes (the engine switches on coarse pointers / ≤ 860 px), `STILLS_MOBILE` portrait posters. Without
    phone files, phones use the desktop clip and `world.css` needs an `object-position` rule to frame it;
  * `CONNECTORS = [ intro→s1, s1→s2, s2→s3, s3→s4, s4→s5, s5→s6 ]` fly-through clips between scenes (none today: the scenes
    dissolve into each other, `crossfade: 0.08`), `CONNECTORS_MOBILE` the same for phones;
  * `MIRROR_IN_RTL` flips the footage in Arabic so the subject sits opposite the text. Set it to `false` if your clips already have
    the subject where you want it.
  * The engine's own guidance for encodes: native resolution, `crf ≈ 20`, **short GOP (`-g 8`)**, `+faststart`, no audio; phones
    ≈ 720p with `-g 4` (what `tools/world-clips/encode.sh` does, plus `aq-mode=3` to keep the dark gradients clean). Each clip is
    downloaded whole as a Blob, so scrubbing is always seekable; keep clips small. GitHub refuses single files over 100 MB and warns
    above 50 MB.
  * Save-Data / 2g and reduced motion keep the page stills-only whatever you configure.
* **Browser floor:** the engine's stylesheet needs `@layer` and `color-mix()` (Chrome/Edge 111+, Safari/iOS 16.2+, Firefox 113+).
  Older browsers get the fallback below instead of a half-styled page, and download nothing. The effects on the main page have
  their own gates (WebGL2 for the ink and the hero dots; the View Transition step is optional) and fall back on their own.
* If the engine is missing, throws, or the browser is too old, `#world-fallback` (bilingual, with the case-study link) is shown
  instead. With JS off, a `<noscript>` rule shows the same fallback.

## 5. Supporting changes

* **Images:** hero portrait 2.3 MB PNG → 18 KB (600 w) / 55 KB (900 w) WebP; header/footer avatar 2.3 MB → 3.9 KB.
* **First paint:** saved theme and language are applied in `<head>`; `theme-color` follows.
* **Print:** effects are hidden when printing / saving the resume (`@media print` in `fx.css`).
* **Accessibility:** the intro's decorative layers and the 3D canvas are `aria-hidden`; the *Skip intro* button is reachable by
  keyboard and the covered page is `inert` while the intro plays; `/world/` labels its nav and marks the current scene (`aria-current`).
* **Text contrast (WCAG 2.2 AA), added after the upgrade (§3 describes the upgrade itself, which left colours alone):** small text and
  button text reach 4.5 : 1 in the light theme (the dark theme already did). New colour
  tokens, which in the dark theme simply equal the base colours: `--accent-text` `#B1502C` (rust text), `--secondary-text` `#7F6B38`
  (gold text), `--accent-fill` `#B9532E` (the fill behind cream button text), `--footer-muted` / `--footer-accent` (the footer is dark in
  both themes). The base `--accent` and `--secondary` did not change: they stay for borders, icons, the hero dots and large type, where
  3 : 1 is enough. Two things were plainly broken and are fixed: the "link copied" toast was dark text on a dark box in the dark theme,
  and the copy-link icon was white on cream in the light theme. `tests/smoke.mjs` now fails if any text drops below the minimum in either
  theme (with the dialogs open and the toast showing) and again at phone width with the menu open. That second pass found one more:
  the "EISSA 89" line above the hero title is 20.8 px on a desktop (large text, 3 : 1 is enough) but 17.6 px on a phone, where it needs
  4.5 : 1, so it uses `--accent-text` as well. The check cannot judge text over the hero photo or the WhatsApp glyph (white on
  WhatsApp's green, 1.98 : 1; the button has an `aria-label`).
* **Text contrast on `/world/`**, added after that. Its text sits on pictures and video, so the colours in the stylesheet cannot say
  what is behind it; the check looks. It hides all text, takes a screenshot and compares each line of text with the pixels that were
  behind it (a line passes when 95 % of them reach 4.5 : 1, or 3 : 1 for large text; text shadows are not counted, lines still fading
  in or out are skipped). I first measured the playing clips: 8 screen sizes (1280×720, 1920×1080, a tablet, 390×844 and 360×640 phones,
  Arabic and English) × 7 scenes × 5 scroll positions = 280 samples. 21 of them had a line under 4.5 : 1, all on phones and the tablet
  (desktop was fine, 4.7 : 1 at its tightest): the small label above the intro title was **1.0 : 1** on a 360×640 screen, because the
  engine's dark gradient at the bottom has a fixed height while the text block does not, so on a short screen the block climbs out of
  it and the glowing horizon line passes right behind the label; the finale's label was 1.8 : 1 there and 3.2 : 1 on a 390×844 phone
  (it sits on the glowing rings), its "06 / 06" counter 2.8 : 1 and 4.1 : 1, and the brand name on the tablet 3.7 : 1 (its darkest
  pixel 2.9 : 1). The fix is in `world/world.css`: up to 860 px wide the text block brings its own dark veil, which follows its height;
  the label above the title is a lighter tint of its colour there; the header gets a faint dark gradient; and on every width the label is
  12 % lighter (on desktop it had only 4 % to spare). **What you will see:** on phones the picture directly behind the text is a little
  darker and that label is light peach instead of rust; elsewhere nothing you would notice. After the change 0 of the 280 samples
  fail. `tests/smoke.mjs` repeats the measurement on the scene stills (the picture each clip starts from, and what visitors with
  reduced motion or no H.264 see) for the desktop, the tablet and both phones in Arabic and English, in about 10 seconds. A still is
  only the first picture of its clip, so after replacing the clips or editing `world.css` also run `node tests/smoke.mjs --world-frames`
  (§9), which plays the clips and measures real frames. It does not know what a real iPhone or Android phone draws, and the tests block
  Google Fonts (as every check does), so the text width comes from the fallback fonts.

## 6. Numbers (measured here, same-origin files only)

| First visit, empty cache | v4.2 | v5 |
|--------------------------|------|----|
| Bytes from your own origin | 2 502 KB, 2 requests | 292 KB, 16 requests (9 intro frames and the effect scripts included) |
| Hero portrait | 2 364 KB PNG | 18 KB WebP |

The three CDN libraries come on top and were **not measured** (the build sandbox cannot reach any CDN); Three.js is by far the
heaviest of the three. Open DevTools → Network on the live site to see the real figures. A repeat visit in the same tab session
skips the intro (no GSAP, no frames).

## 7. What was checked, and what was not

Checked in a real headless Chromium 158 (Playwright 1.63, software WebGL), against the real page:

| Suite | Checks | Covers |
|-------|--------|--------|
| ink-bleed | 43 | snapshot, shader run, final theme/glyph/`theme-color`, double click, reduced motion, tier fallbacks, phone, Arabic letter-spacing zeroed in the clone only, inline pills lifted in the clone only (and only the right ones), the smoke test's pill measurement working both ways, and the opt-in `PREWARM = "intent"` mode (nothing downloaded until hover/click, then ink) |
| intro | 54 | lifecycle, scroll lock/`inert`, five skip methods, GSAP blocked/late, reduced motion, Save-Data, deep links, failsafes, phone, EN/dark |
| hero | 72 | gating, render-on-demand, off-screen/hidden-tab pause, theme re-colour, context loss, resize, static fallback |
| world | 64 | 7 scenes in AR and EN, RTL mirroring, counters, last-scene buttons, language switch, real video clips, phone, no-JS and old-browser fallbacks |
| whole page | 84 | original vs new side by side in 7 viewport/theme/language combinations (layout identical; the only visible differences are the new button and the dots), theme and language switching, CDNs blocked, main ↔ world round trip, request weight, no colour function html2canvas cannot parse |
| world clips | 19 | the shipped H.264 clips, desktop and phone sizes: only the first clips load at the top; desktop requests only desktop clips and phones only the cropped ones; in every scene the clip decodes at the right size, follows the scroll (clip time within 0.3 s of where the scroll says, including the slowed scene) and shows a real frame; Arabic mirrored, English not; Save-Data and reduced motion download no video; no console or network errors |
| `tests/smoke.mjs` | 36 (39 when the libraries can be loaded) | the version you can run yourself (§9); it now also decodes and scrubs the world's clips (desktop and phone) when the browser can play H.264, checks each visitor downloads only the right first poster, and checks that every piece of text reaches WCAG AA contrast in both themes, at phone width with the menu open, and on the world page (on the real pixels behind the text, 4 screen sizes × 2 languages). I confirmed it fails when an image goes missing, when copy drifts, when `world.js` throws, when a `color-mix()` returns to the page CSS, when the share image is missing, over 300 KB or not the declared size, when a phone poster is missing, when a clip has the wrong size or will not decode, when the poster preload is for the wrong visitor, and when a text colour drops below the minimum (the old rust, gold, footer text and button fill, the dark-mode toast, the copy-link icon: each one on its own), when the phone-width "EISSA 89" colour goes back to the base rust, and when the world's dark veil is removed (the label then measures 1.8 : 1 and 2.6 : 1 on a small phone); with `--world-frames` also when the label tint or the header gradient is removed (the pill check can only fail with the real html2canvas, so on GitHub) |

**Not checked — please do these yourself:**

* **The real GSAP, html2canvas and Three.js never ran.** The sandbox has no internet, so the tests served small API-compatible
  stand-ins. That proves *our* code's logic and call order; it does not prove the vendors' output. (The html2canvas stand-in
  does refuse the colour functions the real one cannot parse; that is how a `color-mix()` in the hero dots was found. I also read
  every GSAP, html2canvas and Three.js call against the documented APIs.) (The pinned versions do exist:
  GSAP 3.12.5 and html2canvas 1.4.1 on cdnjs, Three.js 0.160.0 on jsDelivr — the last one with a fallback file name.)
* Firefox, Safari / WebKit, iPhone and Android devices, and any real GPU (everything ran on software GL).
* Real video on real devices: the shipped H.264 clips were scrubbed in headless Chromium (software decoding, desktop and phone sizes, Arabic and English), but never on a real iPhone or Android phone, in Safari or in Firefox. Scrubbing a video with the scroll is the heaviest thing this site does: open `/world/` on the slowest phone you have and scroll through it.
* Screen readers, Lighthouse / Web Vitals, and the deployed `github.io` site.
* Contrast of the text over the hero photo (a check cannot know what a photo shows behind the text; the world page's text *is* measured on the real pixels, §5), and contrast on real devices, in Safari and with the real Google Fonts (the tests block the fonts, so the fallback fonts set the text width).
* How the dots and the ink actually look on a real GPU and a real display.

Manual checklist (about ten minutes):

1. Desktop Chrome, first visit in a new tab: the intro plays once, *Skip intro* and Esc work, a reload in the same tab does not replay it.
2. Click the theme button in Arabic and in English: ink spreads from the button, ends on the right theme, the choice survives a reload.
   In Arabic, watch the big headline and the small spaced labels while the ink moves: the letters should stay joined (see §4.1).
3. Move the pointer over the hero: ripples; leave it alone: the dots rest. Tap on a phone.
4. *Enter the world ✦*: scroll through all scenes; use the language button and the back links; try a phone.
5. Safari (macOS and iPhone) and Firefox: repeat 1–4. Expect fallbacks (View Transition or fade) where WebGL2 or the View Transition API is missing.
6. System setting *Reduce motion* on: no intro, instant theme switch, static dots, stills-only world.
7. DevTools → Network → throttle to "Slow 3G" or enable Save-Data: no intro, no Three.js download.
8. Lighthouse on the live URL (mobile); compare with the old site.

## 8. Pinning, vendoring and SRI (recommended for production)

URLs live in three places: `window.EISSA_FX.gsap` in the `<head>` boot script (and `GSAP_URL` in `preloader.js`),
`HTML2CANVAS_URL` in `ink-bleed.js`, `THREE_URLS` in `hero-3d.js`. All are version-pinned.

* **Self-host** (best for speed, privacy and a strict CSP): download the three files into `assets/vendor/`, point the three URLs at
  them. No other change is needed.
* **Subresource Integrity** for a CDN copy: `curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A`, then paste
  `sha384-<result>` into `GSAP_SRI` in `preloader.js`. (I did not ship hashes: I could not download the files here, and a wrong
  hash would silently switch the effect off.) html2canvas and Three load through the same pattern and can get the same treatment.

## 9. Running the smoke test

```
npm i -D playwright && npx playwright install chromium     # once
node tests/smoke.mjs                                       # serves this folder itself
node tests/smoke.mjs --headed                              # watch it
node tests/smoke.mjs --url=https://eissa89.github.io/eissa-card/    # the deployed site
node tests/smoke.mjs --world-frames                        # also measures text contrast on real frames of the world's clips (slow, needs H.264)
```

With internet it uses the real libraries from their CDNs and says so; without, it passes when the page degrades as designed. Exit
code 0 = all passed.

**On GitHub:** `.github/workflows/smoke.yml` runs it on every push to `main` and on every pull request (Actions tab; green tick or red
cross next to the commit). GitHub's runners have internet, so *that* run uses the real GSAP, html2canvas and Three.js, which I could
not do here. It also has a "Run workflow" button that asks for a URL, so you can test the live site from a phone after a deploy.
When the libraries load, three more checks run: html2canvas can snapshot the page in Arabic and in English (so the ink is really
available, not silently falling back), a click plays the ink to the end, and the pills keep their dot and text in the snapshot
(§4.1). Every run also keeps screenshots for 14 days (run page,
*Artifacts*, `smoke-shots`): what html2canvas drew (`snapshot-*.png`) and two frames of the ink in flight (`ink-ar-frame*.png`).
Open them after any CSS change; they are the quickest way to see how the effect looks with the real libraries.
It never blocks Pages from publishing. To turn it off, delete the file. I could check the file's YAML but could not run the workflow
itself here, so treat the first run as a test of the workflow too: if it fails, open the run, find the line that starts with
`FAIL`, and either tell me or compare it with §7. The actions are pinned to `@v6` and Playwright to `1.63.0`, the version the
suite was written with.

## 10. Suggestions ("suggest more")

Ordered by value for effort. Already done and no longer listed: the lighter share image, the opt-in lighter ink loading (§4.1), the
smoke test on GitHub (§9) and the text contrast of every page, the phone menu and the world page included (§5). None of the items below change how the page looks, except the avatar
crop and the footage swap, which you would decide on.

1. **Self-host + SRI + CSP.** Vendor the three libraries (§8) and add a `Content-Security-Policy` meta that allows only your own
   origin and Google Fonts. Removes three third-party requests and a supply-chain risk.
2. **Self-host and subset the fonts.** Cairo, Amiri, Playfair Display and JetBrains Mono come from Google Fonts; subsetting to the
   Arabic + Latin ranges you use and serving WOFF2 from your origin typically saves several round trips.
3. **A real `manifest.webmanifest` and a tiny service worker** (cache the shell and images) for offline use and installability.
   Today the manifest is built by inline JS from a blob URL that is revoked on the next tick, so browsers may never get to read
   it, and the page registers no service worker. A real file avoids both problems.
4. **Lighthouse CI with a performance budget** next to the smoke workflow, so the page cannot quietly get heavier. Run Lighthouse
   once on the live URL first (mobile) and compare with the old site; that number is the baseline.
5. **Intro frequency.** It plays once per tab session. A "once per week" flag in `localStorage` would show it less often to
   repeat visitors.
6. **Drop Three.js.** The hero only needs points, one shader and a camera: about 100 lines of raw WebGL2 would remove the heaviest
   download. Worth it if you want the site to match its own "speed first" case study to the letter.
7. **Avatar crop.** The header avatar shows the whole portrait scaled to 40 px, exactly as before; a tighter face crop would read
   better at that size (the PWA icon already is one).
8. **`content-visibility: auto`** on the long sections below the fold to cut initial rendering work.
9. **Better footage for `/world/`.** The clips are rendered light, not footage (§4.4). If you want filmed or AI-generated scenes, the
   scroll-world skill in your bundle describes how to make them; replace the files under the same names (`tools/world-clips/README.md`
   has the encode and phone-crop steps), or edit the config block in `world.js`.

## 11. Licences and credits

* **GSAP** — GreenSock "Standard No Charge" licence (loaded from cdnjs; not redistributed here).
* **html2canvas** (MIT) and **Three.js** (MIT) — loaded from CDNs.
* **Ink-bleed** — a port of *ink-bleed-theme-changer* (Codemure, MIT), rewritten without GSAP/bundler. **Preloader** — choreography from
  *next-timeline-scale*, with your own images. **Scroll-world engine** — vendored, licence unstated upstream (see §4.4).
* Everything else (`fx.css`, `hero-3d.js`, `world.js`, `world.css`, tests, assets, and the world clips with the tools in `tools/world-clips/` that render them) was written for this site.

---

## ملخص بالعربية

* **ما الجديد:** أربعة مؤثرات اختيارية: (١) انتقال «الحبر» عند تبديل الوضع الداكن/الفاتح، (٢) مقدمة قصيرة بصورك الشخصية تظهر مرة واحدة في كل جلسة ويمكن تخطيها، (٣) نقاط ثلاثية الأبعاد خلف الواجهة الرئيسية تتموّج مع المؤشر، (٤) صفحة `/world/` للتمرير السينمائي لدراسة حالة «الهدوء القرمزي» (بصور مؤقتة الآن، وتُضاف مقاطع الفيديو لاحقًا من ملف واحد هو `world/world.js`).
* **التركيب:** فكّ الضغط فوق مجلد المستودع (يُستبدل `index.html` فقط) ثم ارفع التغييرات إلى GitHub. لا توجد خطوة بناء. للتراجع: `git revert`.
* **الأمان:** كل مؤثر يتعطّل بهدوء؛ عند حجب الـ CDN أو تفعيل «تقليل الحركة» أو «توفير البيانات» يعود الموقع كما كان. جدول إيقاف كل مؤثر في القسم ١.
* **السرعة:** وزن أول زيارة من ملفات موقعك نفسه انخفض من ٢٫٤ ميغابايت إلى ٢٩٢ كيلوبايت تقريبًا (الصورة الرئيسية من ٢٫٣٦ م.ب إلى ١٨ ك.ب بصيغة WebP). مكتبات الـ CDN الثلاث تُضاف فوق ذلك ولم أقِس وزنها.
* **ما لم يُختبر:** لم تُشغَّل المكتبات الحقيقية (GSAP وhtml2canvas وThree.js) لأن بيئتي بلا إنترنت؛ استعملتُ بدائل تحاكي واجهاتها. ولم أجرّب Safari ولا Firefox ولا الهواتف الحقيقية ولا فيديو MP4. قائمة الاختبار اليدوي في القسم ٧.
* **اقتراحات إضافية:** القسم ١٠ (استضافة المكتبات محليًا مع SRI وCSP، تحسين الخطوط، صورة مشاركة مناسبة، تشغيل الاختبار تلقائيًا عند كل رفع، وغيرها).
