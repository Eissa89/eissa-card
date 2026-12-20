#!/usr/bin/env node
/* tests/smoke.mjs — one-command check that the site still works, in a real browser.

   Setup (once, in any folder):   npm i -D playwright && npx playwright install chromium
   Run from the repo root:        node tests/smoke.mjs                 (serves this folder itself, no other server needed)
                                  node tests/smoke.mjs --headed        (watch it happen)
                                  node tests/smoke.mjs --url=https://eissa89.github.io/eissa-card/   (test the deployed site)

   It runs the page with the REAL libraries from their CDNs when the network allows it (GSAP, html2canvas, Three.js),
   and says so. When a CDN cannot be reached it still passes if the page degrades the way it is supposed to
   (no intro, plain theme switch, static dot field), so a green run means "works" in both situations.

   Checks: every local file the pages reference exists · the share image (og:image) exists, is under 300 KB and the declared size ·
   intro finishes and unlocks the page · portrait loads as WebP ·
   theme and language switches settle · 3D hero state is consistent · ink effect snapshots and plays (when libraries load) ·
   phone width has no sideways scroll ·
   reduced motion skips every animation · /world/ boots (7 scenes, last-scene buttons, language follows the site) ·
   the same pages work from a sub-folder like GitHub Pages' /eissa-card/ · world copy still equals the main page strings ·
   every piece of text reaches WCAG AA contrast, in both themes (dialogs open, "link copied" toast showing) and at phone width with the menu
   open · on /world/ the text is compared with the real pixels behind it (stills of every scene: desktop, tablet, two phones, both languages).
   Add --world-frames to also measure frames of the playing clips (slow; for when clips or world.css change, see section 6c).

   With the libraries available there are three more checks (39 instead of 36): html2canvas can snapshot the page in Arabic and English,
   a click plays the ink to the end, and the pills (dot + text inside a rounded box) still show their contents in the snapshot.
   Set SMOKE_SHOTS=<folder> to also save what html2canvas drew (snapshot-*.png) and two frames of the ink in flight (ink-*.png);
   the GitHub workflow uploads them.

   Exit code 0 = all passed. Optional env: SMOKE_ROUTES=<module exporting async (context) => {...}> to stub network routes. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v === undefined ? true : v]; }));
const REMOTE = typeof args.url === 'string' ? args.url.replace(/\/?$/, '/') : null;

async function loadPlaywright() {
  try { return await import('playwright'); } catch (e) { /* try the other places below */ }
  for (const base of [process.cwd(), ROOT, process.env.PLAYWRIGHT_MODULES].filter(Boolean)) {
    try { return createRequire(path.join(base, 'noop.js'))('playwright'); } catch (e) { /* next */ }
  }
  console.error('Playwright is not installed.\n  npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const { chromium } = await loadPlaywright();

// ---------------------------------------------------------------- a tiny static server (so nothing else has to run)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webm': 'video/webm', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
function serve(prefix = '') {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (prefix) { if (!p.startsWith(prefix)) { res.writeHead(404).end('outside prefix'); return; } p = p.slice(prefix.length) || '/'; }
    let f = path.join(ROOT, p);
    if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch (e) { /* 404 below */ }
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' }).end(buf);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, origin: `http://127.0.0.1:${server.address().port}` })));
}

// ---------------------------------------------------------------- bookkeeping
const results = [], info = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra)]);
const note = (s) => info.push(s);
async function check(name, fn) { try { await fn(); } catch (e) { ok(name, false, 'threw: ' + (e && e.message ? e.message : e)); } }

const launchArgs = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ headless: !args.headed, args: launchArgs });
let stubRoutes = null;
if (process.env.SMOKE_ROUTES) stubRoutes = (await import(pathToFileURL(path.resolve(process.env.SMOKE_ROUTES)).href)).default;

// Is the CDN reachable from here? (decides how strict the console check is)
let online = true;
if (!stubRoutes) {
  try { const r = await fetch('https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js', { method: 'HEAD', signal: AbortSignal.timeout(5000) }); online = r.ok; } catch (e) { online = false; }
}
note(stubRoutes ? 'network: libraries come from the SMOKE_ROUTES stand-ins' : online ? 'network: CDNs reachable, the REAL GSAP / html2canvas / Three.js are exercised' : 'network: CDNs NOT reachable from here, so this run checks the graceful fallbacks (re-run online for the real libraries)');
const NOISE = online || stubRoutes ? /GPU stall|Too many active WebGL/ : /Failed to load resource|ERR_|GPU stall|Too many active WebGL|\[(intro|ink|hero-3d)\]/;
const isNoise = (m) => NOISE.test(m.text()) || (/Failed to load resource/.test(m.text()) && /fonts\.(googleapis|gstatic)\.com/.test((m.location() || {}).url || ''));

async function open(origin, o = {}) {
  const { pathname = '', theme = 'light', lang = 'ar', session = true, viewport = { width: 1280, height: 800 }, touch = false, reduce = false, watchInk = false, keepImages = false } = o;
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  if (stubRoutes) await stubRoutes(ctx);
  if (watchInk) await ctx.addInitScript(watchH2c, { keepImages });
  if (!REMOTE) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());     // fonts do not matter for these checks and slow them down
  await ctx.addInitScript(({ theme, lang, session }) => {
    window.__introDone = 0; window.addEventListener('eissa:intro-done', () => { window.__introDone = Math.round(performance.now()); });
    try { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('site_theme', theme); localStorage.setItem('site_lang', lang); if (session) sessionStorage.setItem('eissa_intro_v5', '1'); } } catch (e) { /* storage blocked */ }
  }, { theme, lang, session });
  const page = await ctx.newPage();
  const logs = [], failed = [];
  page.on('pageerror', (e) => logs.push('UNCAUGHT ' + e));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !isNoise(m)) logs.push(m.type().toUpperCase() + ' ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(origin)) failed.push(r.status() + ' ' + r.url().slice(origin.length)); });
  await page.goto(origin + pathname, { waitUntil: 'load' });
  return { ctx, page, logs, failed };
}
// Test-side only: wraps window.html2canvas to look at the canvas it returns (the page frees it once it is uploaded to the GPU).
//  - every "pill" is checked: an inline-flex / inline-block box with block-level children (a dot and a text in a rounded box).
//    html2canvas 1.4 paints block-level boxes before inline-level ones, so such a box can come out EMPTY (its background painted over
//    its children); the page lifts them in the clone to prevent that. For each child that shows something (text or a background)
//    the snapshot must differ from the pill's own background where the child is.
//  - with keepImages the last two canvases are kept as PNG data URLs, to be saved as screenshots.
const watchH2c = (arg) => {
  if (window !== window.top) return;
  const INLINE_BOX = /^inline-(flex|block|grid|table)$/, INLINE_LEVEL = /^(inline|none|contents)/;
  const label = (e) => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '');
  const measurePills = (canvas, o) => {
    // read from a scratch copy: many getImageData calls on the library's own canvas make Chrome log a console warning
    const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
    const g = scratch.getContext('2d', { willReadFrequently: true }), pills = [];
    g.drawImage(canvas, 0, 0);
    const toCanvas = (r) => [(r.left + window.pageXOffset - o.x) * o.scale, (r.top + window.pageYOffset - o.y) * o.scale, r.width * o.scale, r.height * o.scale];
    const px = (x, y) => g.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    for (const box of document.body.querySelectorAll('*')) {
      if (!box.firstElementChild || !INLINE_BOX.test(getComputedStyle(box).display) || box.closest('[data-html2canvas-ignore]')) continue;
      const cs = getComputedStyle(box), r = box.getBoundingClientRect();
      const [bx, by, bw, bh] = toCanvas(r);
      if (bw < 8 || bh < 8 || by < 0 || by + bh > canvas.height || bx < 0 || bx + bw > canvas.width) continue;       // not (entirely) inside the captured region
      const padL = parseFloat(cs.paddingLeft), padT = parseFloat(cs.paddingTop);
      let sample;                                                                                              // a pixel of the pill's own background
      if (padL >= 6) sample = px(bx + 4 * o.scale, by + bh / 2); else if (padT >= 6) sample = px(bx + bw / 2, by + 4 * o.scale); else continue;
      const kids = [], hidden = [];
      for (const d of box.querySelectorAll('*')) {
        const dcs = getComputedStyle(d);
        if (INLINE_LEVEL.test(dcs.display)) continue;
        const shows = !!d.textContent.trim() || !/rgba\(.*,\s*0\)$|^transparent$/.test(dcs.backgroundColor) || dcs.backgroundImage !== 'none';
        const [x, y, w, h] = toCanvas(d.getBoundingClientRect());
        if (!shows || w < 3 || h < 3) continue;
        const data = g.getImageData(Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
        let diff = 0, n = 0;
        for (let i = 0; i < data.length; i += 4, n++) if (Math.max(Math.abs(data[i] - sample[0]), Math.abs(data[i + 1] - sample[1]), Math.abs(data[i + 2] - sample[2])) > 28) diff++;
        const frac = Math.round((diff / n) * 1000) / 1000;
        kids.push(label(d) + ' ' + frac);
        if (frac < 0.02) hidden.push(label(d));
      }
      if (kids.length) pills.push({ box: label(box), kids, hidden });
    }
    scratch.width = scratch.height = 0;
    return pills;
  };
  let wrapped;
  Object.defineProperty(window, 'html2canvas', {
    configurable: true,
    get() { return wrapped; },
    set(fn) {
      if (typeof fn !== 'function') { wrapped = fn; return; }
      wrapped = Object.assign(function (el, o) {
        return fn.apply(this, arguments).then((c) => {
          try { window.__h2cPills = measurePills(c, o); } catch (e) { window.__h2cPills = { error: String(e && e.message || e) }; }
          if (arg && arg.keepImages) { try { window.__h2cShots = (window.__h2cShots || []).concat(c.toDataURL('image/png')).slice(-2); } catch (e) { /* tainted canvas */ } }
          return c;
        });
      }, fn);
    }
  });
};
const jump = (page, y) => page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), y);

// ================================================================ the checks
let local = null;
if (!REMOTE) local = await serve('');
const ORIGIN = REMOTE ? new URL(REMOTE).origin : local.origin;
const BASE = REMOTE ? new URL(REMOTE).pathname : '/';

// 1. every local file the pages point at exists ------------------------------------------------------------------------
if (!REMOTE) await check('files', async () => {
  const missing = [];
  const scan = (htmlPath, baseDir) => {
    const html = fs.readFileSync(htmlPath, 'utf8'), refs = new Set();
    for (const m of html.matchAll(/\b(?:src|href|poster)="([^"]+)"/g)) refs.add(m[1]);
    for (const m of html.matchAll(/\bsrcset="([^"]+)"/g)) m[1].split(',').forEach((c) => refs.add(c.trim().split(/\s+/)[0]));
    for (const r of refs) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(r) || r === '') continue;
      const f = path.join(baseDir, decodeURIComponent(r.split(/[?#]/)[0]));
      const target = fs.existsSync(f) && fs.statSync(f).isDirectory() ? path.join(f, 'index.html') : f;
      if (!fs.existsSync(target) || fs.statSync(target).size === 0) missing.push(path.relative(ROOT, htmlPath) + ' → ' + r);
    }
    return refs.size;
  };
  const n1 = scan(path.join(ROOT, 'index.html'), ROOT), n2 = scan(path.join(ROOT, 'world', 'index.html'), path.join(ROOT, 'world'));
  const js = fs.readFileSync(path.join(ROOT, 'world', 'world.js'), 'utf8');
  for (const m of js.matchAll(/"(assets\/(?:scene-\d(?:-m)?\.webp|vid\/[\w-]+\.mp4))"/g)) {         // posters, phone posters and clips named in world.js
    const f = path.join(ROOT, 'world', m[1]);
    if (!fs.existsSync(f) || fs.statSync(f).size === 0) missing.push('world/world.js → ' + m[1]);
  }
  ok(`files: all ${n1 + n2} local references in index.html and world/index.html exist and are not empty`, missing.length === 0, missing.join(', '));
});

// 1b. the share image the page advertises exists, is light enough for link previews and is the size the tags say -----------
//     (WhatsApp is the strict one: widely reported to drop previews above ~300 KB; Meta's own page says "under 600 KB")
function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };          // PNG
  if (buf[0] === 0xff && buf[1] === 0xd8) {                                                                                          // JPEG: walk to the first SOF marker
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}
if (!REMOTE) await check('share image', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const meta = (attr, key) => { const m = html.match(new RegExp('<meta[^>]*' + attr + '="' + key + '"[^>]*content="([^"]*)"', 'i')); return m ? m[1] : ''; };
  const canonical = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] || '';
  const og = meta('property', 'og:image'), tw = meta('name', 'twitter:image');
  const declared = { w: +meta('property', 'og:image:width'), h: +meta('property', 'og:image:height') };
  const bad = [];
  if (!/^https:\/\//.test(og)) bad.push('og:image must be an absolute https URL');
  if (og !== tw) bad.push('twitter:image differs from og:image');
  const rel = og && canonical && og.startsWith(canonical) ? og.slice(canonical.length) : '';
  const f = rel ? path.join(ROOT, decodeURIComponent(rel)) : '';
  let desc = 'the file';
  if (!rel) bad.push('og:image does not start with the canonical URL, so it cannot be matched to a file here');
  else if (!fs.existsSync(f)) bad.push('file missing: ' + rel);
  else {
    const buf = fs.readFileSync(f), kb = Math.round(buf.length / 1024), dim = imageSize(buf);
    desc = `${dim ? dim.w + '×' + dim.h : '?'} ${path.extname(f).slice(1).toUpperCase()}, ${kb} KB`;
    if (!/\.(jpe?g|png)$/i.test(f)) bad.push('use JPEG or PNG for share images (some crawlers ignore WebP)');
    if (buf.length > 300 * 1024) bad.push(`${kb} KB is over 300 KB: WhatsApp may drop the preview image`);
    if (!dim) bad.push('could not read the image size');
    else {
      if (dim.w !== declared.w || dim.h !== declared.h) bad.push(`tags say ${declared.w}×${declared.h} but the file is ${dim.w}×${dim.h}`);
      if (dim.w < 600 || dim.w / dim.h < 1.5 || dim.w / dim.h > 2.1) bad.push('aim for about 1.91:1 and at least 600 px wide (1200×630)');
    }
  }
  ok(`share image: og:image and twitter:image are the same absolute URL and point at a file that exists (${desc}), light enough and the size the tags declare`, bad.length === 0, bad.join('; '));
});

// 2. a first visit: the intro (if it plays) ends by itself and gives the page back ----------------------------------------
await check('intro', async () => {
  const { ctx, page, logs, failed } = await open(ORIGIN, { pathname: BASE, session: false });
  const start = await page.evaluate(() => document.documentElement.className);
  const played = start.split(/\s+/).includes('fx-intro');
  await page.waitForFunction(() => !document.documentElement.classList.contains('fx-intro'), null, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => { window.scrollTo({ top: 300, behavior: 'instant' }); return { cls: document.documentElement.className, y: Math.round(scrollY), inert: document.querySelectorAll('[inert]').length, done: window.__introDone }; });
  ok(`intro: ${played ? 'played and finished' : 'did not start (fell back to no intro)'}; the page is unlocked and scrolls`, !st.cls.split(/\s+/).includes('fx-intro') && !st.cls.split(/\s+/).includes('fx-intro-lock') && st.inert === 0 && st.y >= 299, JSON.stringify(st));
  note(`intro: ${played ? (st.done ? 'finished after ' + st.done + ' ms' : 'ended without the done event (fallback path)') : 'skipped'}`);
  ok('intro: no console errors, no failed local requests', logs.length === 0 && failed.length === 0, JSON.stringify({ logs, failed }));
  await ctx.close();
});

// 3. portrait, theme, language, 3D hero --------------------------------------------------------------------------------
await check('main', async () => {
  const { ctx, page, logs, failed } = await open(ORIGIN, { pathname: BASE });
  const img = await page.evaluate(() => { const i = document.querySelector('.hero-portrait-img'); return { src: i.currentSrc, w: i.naturalWidth }; });
  ok('portrait: loaded as WebP', /\.webp(\?|$)/.test(img.src) && img.w > 0, JSON.stringify(img));
  await page.waitForTimeout(2500);
  const hero = await page.evaluate(() => ({ gl: document.getElementById('hero-stage').classList.contains('fx-gl'), st: window.EissaHero ? window.EissaHero.status() : null }));
  ok('3D hero: either running (WebGL + Three.js available) or cleanly absent (static dots stay)', hero.gl === !!(hero.st && hero.st.on), JSON.stringify(hero));
  note(`3D hero: ${hero.gl ? 'running' : 'not running (' + (online || stubRoutes ? 'WebGL or Three.js unavailable' : 'CDN unreachable') + ')'}`);
  const tState = () => page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), stored: localStorage.getItem('site_theme'), meta: document.getElementById('theme-color-meta').content.toLowerCase(), cls: document.documentElement.className }));
  const before = await tState();
  await page.click('#theme-toggle');
  await page.waitForFunction((was) => document.documentElement.classList.contains('dark') !== was && !/fx-ink-run|fx-no-trans|fx-theme-fade/.test(document.documentElement.className), before.dark, { timeout: 9000 }).catch(() => {});
  await page.waitForTimeout(300);
  const after = await tState();
  ok('theme: one click flips it, stores it, updates the browser colour, leaves no animation classes behind', after.dark !== before.dark && after.stored === (after.dark ? 'dark' : 'light') && after.meta === (after.dark ? '#11100f' : '#faf7f2') && !/fx-ink-run|fx-no-trans|fx-theme-fade/.test(after.cls), JSON.stringify({ before, after }));
  await page.click('#theme-toggle'); await page.waitForTimeout(2200);
  ok('theme: and back', (await tState()).dark === before.dark);
  const l0 = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir, h1: document.querySelector('h1').innerText }));
  await page.click('#lang-toggle'); await page.waitForTimeout(500);
  const l1 = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir, h1: document.querySelector('h1').innerText, stored: localStorage.getItem('site_lang') }));
  ok('language: one click flips language and direction, changes the headline, stores the choice', l1.lang !== l0.lang && l1.dir !== l0.dir && l1.h1 !== l0.h1 && l1.stored === l1.lang, JSON.stringify({ l0, l1 }));
  ok('main page: console clean and no failed local requests', logs.length === 0 && failed.length === 0, JSON.stringify({ logs, failed }));
  await ctx.close();
});

// 3b. nothing in the page's CSS may compute to a colour function html2canvas cannot parse --------------------------------
// The ink-bleed snapshot uses html2canvas 1.4.1, which throws on color(), oklab(), oklch(), lab(), lch(), hwb() and light-dark(). Browsers compute
// color-mix() to color(srgb ...), so a single color-mix() anywhere inside <body> (pseudo-elements included) would make every snapshot fail and the
// theme button would quietly fall back to the plain circle reveal. Keep this check if you edit the CSS.
await check('colours', async () => {
  const { ctx, page } = await open(ORIGIN, { pathname: BASE });
  const scan = () => page.evaluate(() => {
    const BAD = /\b(color|oklab|oklch|lab|lch|hwb|light-dark|color-mix)\(/;
    const PROPS = ['color', 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'box-shadow',
      'text-shadow', 'text-decoration-color', '-webkit-text-stroke-color', 'outline-color', 'border-image-source', 'fill', 'stroke', 'caret-color'];
    const skip = (e) => ['fx-ink', 'fx-intro', 'cursor', 'toast'].includes(e.id) || e.classList.contains('fx-hero-canvas') || e.classList.contains('custom-cursor') ||
      e.hasAttribute('data-html2canvas-ignore') || e.tagName === 'SCRIPT';
    const bad = []; let n = 0;
    const one = (e, p) => { const cs = getComputedStyle(e, p); for (const k of PROPS) { const v = cs.getPropertyValue(k); if (BAD.test(v)) bad.push((e.id || String(e.className) || e.tagName) + (p || '') + ' ' + k + ': ' + v.slice(0, 80)); } };
    const walk = (e) => { if (skip(e)) return; n++; one(e); one(e, '::before'); one(e, '::after'); for (const c of e.children) walk(c); };
    walk(document.body);
    return { elements: n, offenders: bad.length, sample: bad.slice(0, 3) };
  });
  const light = await scan();
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  const dark = await scan();
  ok('ink-bleed: no colour function html2canvas cannot parse in the light theme', light.elements > 100 && light.offenders === 0, JSON.stringify(light));
  ok('ink-bleed: ... and none in the dark theme', dark.elements > 100 && dark.offenders === 0, JSON.stringify(dark));
  await ctx.close();
});

// 3b2. text contrast (WCAG 2.2 AA), in both themes ---------------------------------------------------------------------------
// Worked out from the page's own colours, so no screenshots are needed: every element that owns text is compared with the first opaque
// background behind it. It needs 4.5:1, or 3:1 for large text (24 px, or 18.66 px and bold) and for icon glyphs (one or two symbols such
// as ✓ ✉ ☎ ◎ ↗ ×, and the f / in on the social buttons). It runs with the three dialogs open and the "link copied" toast showing, so those
// are covered. Left out because CSS cannot say what is behind the text: text on the hero photo (.art-card), and the WhatsApp glyph (white on
// WhatsApp's own green, 1.98:1; the button has an aria-label).
// If this fails after a colour change: small text uses --accent-text / --secondary-text, button text sits on --accent-fill, the footer uses
// --footer-muted / --footer-accent. The base --accent and --secondary are for borders, icons and large type.
await check('contrast', async () => {
  const { ctx, page } = await open(ORIGIN, { pathname: BASE, reduce: true });
  await page.waitForTimeout(600);
  const audit = () => page.evaluate(() => {
    document.querySelectorAll('.modal').forEach((m) => m.classList.add('open'));
    const meta = document.getElementById('modal-project-meta'); if (meta) meta.removeAttribute('hidden');
    const toast = document.getElementById('toast'); if (toast) { toast.querySelector('span').textContent = 'Link copied'; toast.classList.add('show'); }
    const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    const hex = (c) => '#' + [c.r, c.g, c.b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('').toUpperCase();
    const backdrop = (el) => {                                      // the opaque colour behind el, or null when a picture or gradient is in the way
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== 'none') return null;
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
      }
      let base = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
      return base;
    };
    const out = { n: 0, photo: 0, whatsapp: 0, picture: 0, fails: [] };
    for (const el of document.body.querySelectorAll('*')) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || el.closest('svg')) continue;
      const txt = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      if (!txt || !(el.offsetWidth || el.offsetHeight)) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      if (el.closest('.art-card')) { out.photo++; continue; }
      if (el.closest('.social-button.whatsapp')) { out.whatsapp++; continue; }
      const bg = backdrop(el), fg0 = parse(cs.color);
      if (!bg || !fg0) { out.picture++; continue; }
      const fg = fg0.a < 1 ? over(fg0, bg) : fg0;
      const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
      const px = parseFloat(cs.fontSize), bold = (parseInt(cs.fontWeight, 10) || 400) >= 700;
      const icon = !!el.closest('.social-button') || /^[^\p{L}\p{N}]{1,2}$/u.test(txt);
      const need = icon || px >= 24 || (px >= 18.66 && bold) ? 3 : 4.5;
      out.n++;
      if (ratio < need) out.fails.push(`${(el.className && String(el.className).split(' ')[0]) || el.tagName.toLowerCase()} "${txt.slice(0, 24)}" ${hex(fg)} on ${hex(bg)} = ${ratio.toFixed(2)}:1 (needs ${need})`);
    }
    return out;
  });
  const light = await audit();
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.waitForTimeout(400);
  const dark = await audit();
  for (const [name, r] of [['light', light], ['dark', dark]])
    ok(`contrast: every piece of text in the ${name} theme reaches WCAG AA (${r.n} checked, dialogs open and toast showing)`, r.n > 150 && r.fails.length === 0, `${r.fails.length} below the minimum, ${r.n} checked: ` + r.fails.slice(0, 6).join(' | '));
  note(`contrast: ${light.n} text items checked per theme; not judged: ${light.photo} on the hero photo, ${light.whatsapp} WhatsApp glyph, ${light.picture} on a picture or gradient`);
  // the same at phone width with the menu open (it is hidden on a desktop-width page, so the checks above never see it)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.classList.remove('dark'); document.getElementById('mobile-nav').classList.add('open'); });
  await page.waitForTimeout(400);
  const phoneLight = await audit();
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.waitForTimeout(400);
  const phoneDark = await audit();
  for (const [name, r] of [['light', phoneLight], ['dark', phoneDark]])
    ok(`contrast: phone width, menu open, ${name} theme: every piece of text reaches WCAG AA (${r.n} checked)`, r.n > 100 && r.fails.length === 0, `${r.fails.length} below the minimum, ${r.n} checked: ` + r.fails.slice(0, 6).join(' | '));
  await ctx.close();
});

// 3c. the ink effect with html2canvas: it can snapshot this page, and a click plays the ink to the end -------------------------
// Needs html2canvas (the real one from the CDN, or the stand-in from SMOKE_ROUTES), so it is skipped when the CDN is unreachable.
// With SMOKE_SHOTS=<folder> it also saves what html2canvas drew (snapshot-*.png) and two frames of the ink in flight (ink-*.png),
// which is how to see, for example, whether the Arabic text in the snapshot keeps its letters joined. The GitHub workflow uploads them.
const SHOTS = process.env.SMOKE_SHOTS ? path.resolve(process.env.SMOKE_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const saveDataUrl = (name, url) => { if (SHOTS && url) fs.writeFileSync(path.join(SHOTS, name), Buffer.from(url.split(',')[1], 'base64')); };
if (online || stubRoutes) await check('ink', async () => {
  const eligible = (page) => page.evaluate(() => ({ webgl2: !!document.createElement('canvas').getContext('webgl2'), lowMem: !!(navigator.deviceMemory && navigator.deviceMemory <= 2), saveData: !!(navigator.connection && navigator.connection.saveData) }));
  const waitSnapshot = async (page) => {
    const h = await page.waitForFunction(() => { const s = window.InkBleed && window.InkBleed.status(); return s && (s.snapshot || s.broken || s.failures >= 2) ? s : null; }, null, { timeout: 40000, polling: 250 }).catch(() => null);
    return h ? h.jsonValue() : page.evaluate(() => (window.InkBleed ? window.InkBleed.status() : 'InkBleed missing'));
  };
  const seen = [];
  for (const lang of ['ar', 'en']) {
    const { ctx, page, logs } = await open(ORIGIN, { pathname: BASE, lang, theme: 'light', watchInk: true, keepImages: !!SHOTS });
    const elig = await eligible(page);
    if (!elig.webgl2 || elig.lowMem || elig.saveData) { note('ink-bleed: not checked on this machine (' + JSON.stringify(elig) + '), the page treats it as unable or unwilling to run the ink'); await ctx.close(); return; }
    const st = await waitSnapshot(page);
    const good = !!(st && st.snapshot && !st.broken && !st.failures);
    seen.push({ lang, good, st: good ? 'ok' : st, logs: logs.filter((l) => /\[ink\]/.test(l)), pills: good ? await page.evaluate(() => window.__h2cPills || null) : null });
    if (good) {
      if (SHOTS) saveDataUrl(`snapshot-${lang}-dark.png`, await page.evaluate(() => (window.__h2cShots || []).slice(-1)[0] || null));   // light page -> the snapshot is of the DARK theme
      if (lang === 'ar') {                                                                   // play it once, in the site's main language
        await page.click('#theme-toggle');
        const started = await page.waitForFunction(() => document.documentElement.classList.contains('fx-ink-run'), null, { timeout: 2000 }).then(() => true).catch(() => false);
        let frame = 0;
        for (const wait of [300, 450]) {                                                     // two frames while the ink is moving (timing is approximate)
          if (!SHOTS || !(await page.evaluate(() => document.documentElement.classList.contains('fx-ink-run')))) break;
          await page.waitForTimeout(wait);
          fs.writeFileSync(path.join(SHOTS, `ink-ar-frame${++frame}.png`), await page.screenshot());
        }
        await page.waitForFunction(() => !/fx-ink-run|fx-no-trans|fx-theme-fade/.test(document.documentElement.className), null, { timeout: 9000 }).catch(() => {});
        await page.waitForTimeout(300);
        const end = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), cls: document.documentElement.className, stored: localStorage.getItem('site_theme'), overlay: !!(document.getElementById('fx-ink') && document.getElementById('fx-ink').classList.contains('is-active')) }));
        ok('ink-bleed: a click plays the ink to the end, lands on the other theme, leaves nothing behind and logs no errors',
          started && end.dark && end.stored === 'dark' && !/fx-ink-run|fx-no-trans|fx-theme-fade/.test(end.cls) && !end.overlay && logs.length === 0, JSON.stringify({ started, end, logs }));
      }
    }
    await ctx.close();
  }
  ok('ink-bleed: html2canvas takes a usable snapshot of the page in Arabic and in English (so the ink is available, not silently falling back)', seen.length === 2 && seen.every((s) => s.good), JSON.stringify(seen));
  if (stubRoutes) note('ink-bleed: the "pills keep their contents" check needs the real html2canvas, so it is skipped with stand-ins');
  else {
    const measured = seen.filter((s) => Array.isArray(s.pills));
    if (measured.length < seen.length) note('ink-bleed: could not measure the pills in the snapshot (' + JSON.stringify(seen.map((s) => s.pills)) + ')');
    ok('ink-bleed: pills (a dot and a text in a rounded box) keep their contents in the snapshot instead of coming out empty', measured.every((s) => s.pills.every((p) => p.hidden.length === 0)), JSON.stringify(measured.map((s) => ({ lang: s.lang, pills: s.pills }))));
    // what was measured: per child, the share of its pixels that differ from the pill's own background (0.02 or more counts as "shows something")
    note('ink-bleed: pills looked at in the snapshot — ' + measured.map((s) => s.lang + ': ' + (s.pills.map((p) => p.box + ' [' + p.kids.join(', ') + ']').join('; ') || 'none inside the captured area (nothing to check)')).join(' | '));
  }
});

// 4. phone width --------------------------------------------------------------------------------------------------------
await check('phone', async () => {
  for (const [name, p] of [['main', BASE], ['world', BASE + 'world/']]) {
    const { ctx, page } = await open(ORIGIN, { pathname: p, viewport: { width: 390, height: 844 }, touch: true, lang: 'en', theme: 'dark' });
    await page.waitForTimeout(700);
    const w = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, ctrl: [...document.querySelectorAll('button, a.sw-topcta')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); }).length }));
    ok(`phone (390px): ${name} page has no sideways scroll and no control off-screen`, w.over <= 0 && w.ctrl === 0, JSON.stringify(w));
    await ctx.close();
  }
});

// 5. reduced motion -----------------------------------------------------------------------------------------------------
await check('reduced', async () => {
  const { ctx, page, logs } = await open(ORIGIN, { pathname: BASE, session: false, reduce: true });
  await page.waitForTimeout(1200);
  const s = await page.evaluate(() => ({ intro: document.documentElement.classList.contains('fx-intro'), gl: document.getElementById('hero-stage').classList.contains('fx-gl') }));
  await page.click('#theme-toggle'); await page.waitForTimeout(600);
  const t = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), ink: !!(document.getElementById('fx-ink') && document.getElementById('fx-ink').classList.contains('is-active')) }));
  ok('reduced motion: no intro, no 3D canvas, theme flips instantly without the ink animation', !s.intro && !s.gl && t.dark && !t.ink && logs.length === 0, JSON.stringify({ s, t, logs }));
  await ctx.close();
});

// 6. the world page -----------------------------------------------------------------------------------------------------
await check('world', async () => {
  const { ctx, page, logs, failed } = await open(ORIGIN, { pathname: BASE + 'world/', lang: 'en' });
  const st = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir, status: window.EissaWorld && window.EissaWorld.status(), dots: document.querySelectorAll('.sw-route__dot').length }));
  ok('world: boots with 7 scenes in the site language (English here)', st.lang === 'en' && st.dir === 'ltr' && st.status && st.status.scenes === 7 && st.dots === 7, JSON.stringify(st));
  await jump(page, 1e6); await page.waitForTimeout(700);
  const end = await page.evaluate(() => ({ op: +document.querySelectorAll('.sw-copy')[6].style.opacity, primary: document.querySelector('.sw-btn--primary') && document.querySelector('.sw-btn--primary').href, gh: document.querySelector('.sw-btn--ghost') && document.querySelector('.sw-btn--ghost').href }));
  ok('world: the last scene shows "back to the case study" and GitHub', end.op > 0.9 && end.primary === ORIGIN + BASE + '#red-stillness' && /github\.com\/Eissa89\/THE-RED-STILLNESS/.test(end.gh), JSON.stringify(end));
  await jump(page, 0);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('.world-lang')]); await page.waitForTimeout(400);
  ok('world: the language button switches to Arabic (rtl) and keeps working', await page.evaluate(() => document.documentElement.lang === 'ar' && document.documentElement.dir === 'rtl' && !!window.EissaWorld));
  ok('world: console clean and no failed local requests', logs.length === 0 && failed.length === 0, JSON.stringify({ logs, failed }));
  await ctx.close();
});

// 6b. the world's clips: they download, decode, and the scroll moves them (desktop clips on a desktop, the cropped phone clips on a phone) ----
//     Needs a browser that can play H.264. When it cannot, the check says so and passes: the page then shows the posters, which is the fallback.
await check('world-clips', async () => {
  for (const [label, o, w, h] of [['desktop', {}, 1920, 1080], ['phone', { viewport: { width: 390, height: 844 }, touch: true }, 720, 1284]]) {
    const { ctx, page, logs, failed } = await open(ORIGIN, { pathname: BASE + 'world/', lang: 'en', ...o });
    await page.waitForTimeout(500);
    // the first poster is preloaded in the HTML: a phone must fetch the portrait one and nobody both (the other would be a wasted download and a console warning)
    const posters = await page.evaluate(() => [...new Set(performance.getEntriesByType('resource').map((e) => e.name.split('/').pop()).filter((n) => /^scene-0(-m)?\.webp$/.test(n)))]);
    const wantPoster = label === 'phone' ? 'scene-0-m.webp' : 'scene-0.webp';
    ok(`world clips (${label}): only the matching first poster is downloaded (${wantPoster})`, posters.length === 1 && posters[0] === wantPoster, JSON.stringify(posters));
    const canPlay = await page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
    if (!canPlay) { note(`world clips (${label}): this browser cannot play H.264, so the clips were not decoded here`); ok(`world clips (${label}): skipped, this browser has no H.264 (posters are the fallback)`, true); await ctx.close(); continue; }
    const clips = await page.evaluate(() => window.EissaWorld && window.EissaWorld.status().clips);
    // the middle of the page: the engine loads the clips near the scroll position, then scrubs the one on screen
    await jump(page, await page.evaluate(() => Math.round((document.documentElement.scrollHeight - innerHeight) / 2)));
    let got = null;
    for (let t = 0; t < 40 && !(got && got.good); t++) {                                                          // up to 20 s on a slow runner
      await page.waitForTimeout(500);
      got = await page.evaluate(() => {
        let best = null, bo = -1;
        document.querySelectorAll('.sw-scene').forEach((s) => { const op = parseFloat(getComputedStyle(s).opacity) || 0; if (op > bo) { bo = op; best = s; } });
        const v = best && best.querySelector('.sw-scene__video');
        if (!v) return { good: false, why: 'no video element on the visible scene' };
        let mean = 0;
        try { const c = document.createElement('canvas'); c.width = 48; c.height = 27; const g = c.getContext('2d'); g.drawImage(v, 0, 0, 48, 27); const d = g.getImageData(0, 0, 48, 27).data; for (let i = 0; i < d.length; i += 4) mean += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; mean /= d.length / 4; } catch (e) { mean = -1; }
        return { vw: v.videoWidth, vh: v.videoHeight, dur: +v.duration.toFixed(2), t: +v.currentTime.toFixed(2), ready: v.readyState, mean: +mean.toFixed(1), src: (v.currentSrc || '').slice(0, 5) };
      });
      if (got.vw !== undefined) got.good = got.ready >= 2 && got.t > 0.3 && got.mean > 3;
    }
    ok(`world clips (${label}): ${clips} clips configured; the clip on screen decoded at ${w}x${h}, is being scrubbed and shows a real frame`, clips === 7 && got && got.good && got.vw === w && got.vh === h && got.dur > 7 && got.dur < 9, JSON.stringify({ clips, got }));
    ok(`world clips (${label}): no errors and no failed requests`, logs.length === 0 && failed.length === 0, JSON.stringify({ logs, failed }));
    await ctx.close();
  }
});

// 6c. text contrast on the world page, measured on the real pixels behind the text ------------------------------------------------
// The world's text sits on pictures, so the colours in the stylesheet cannot say what is behind it (3b2 only works for flat backgrounds).
// This check looks. In each view it hides ALL text (colour: transparent), takes a screenshot, and compares the colour of every line of text
// with the pixels that were behind that line. A line passes when 95 % of those pixels give 4.5:1 (3:1 for large text): the 5th percentile,
// because a picture has no single background colour and one bright speck should not fail a line. Text shadows are not counted (they only help).
// Lines that are still fading in or out (opacity under 0.85) are skipped, so each scene is looked at where its text is fully showing.
// Default run: the STILL of each scene, which is what visitors with reduced motion, a slow connection or no H.264 see, and the picture every clip
// starts from. It is exact and quick. Views: desktop, tablet, a phone and the smallest phone (360 x 640: the text block is tallest relative to
// the screen, so it is the worst case), each in Arabic and English.
//   node tests/smoke.mjs --world-frames   also plays the clips and measures real frames (the text around the middle of each scene, the header at
//                         four more places in every scene; about 10 minutes, needs H.264).
//                         add --world-views=phone,small to look at only some of the views (a view is chosen when its name starts with one of these).
//   Run it whenever the clips are replaced or world.css changes: a still is only the first picture of its clip.
// If this fails after a CSS change: on screens up to 860 px wide the copy block has its own dark veil (.sw-copy::before), the small
// label above the title (.sw-copy__eyebrow) takes a lighter tint, and the header has a soft scrim (.sw-topbar::before); see world/world.css.
const WORLD_VIEWS = [
  ['desktop 1280x720', { width: 1280, height: 720 }, false],
  ['tablet 820x1180', { width: 820, height: 1180 }, true],
  ['phone 390x844', { width: 390, height: 844 }, true],
  ['small phone 360x640', { width: 360, height: 640 }, true],
];
const WORLD_SCROLL = [1.0, 1.3, 1.3, 1.3, 1.7, 1.3, 1.2];                       // viewport heights of scrolling per scene (SCENES in world/world.js)
const WORLD_IDS = ['intro', 's1', 's2', 's3', 's4', 's5', 's6'];
const worldSpots = (frames) => {                                               // [scene, share of that scene's scroll, is the scene's text fully showing there]
  const out = frames ? [[0, 0.08, true], [0, 0.12, true]] : [[0, 0, true]];    // the landing view: the intro text (and, at 0, the scroll hint); the clip has not moved at 0, so frames start just after
  for (let i = 1; i <= 5; i++) for (const f of frames ? [0.42, 0.5, 0.58] : [0.5]) out.push([i, f, true]);
  for (const f of frames ? [0.4, 0.7, 1] : [0.5]) out.push([6, f, true]);      // the last scene keeps its buttons until the end of the page
  // while the clips move, the header (brand, buttons, route dots, nav) crosses bright parts of every scene, also where the text is fading
  if (frames) for (let i = 0; i <= 6; i++) for (const f of [0.2, 0.35, 0.65, 0.8]) out.push([i, f, false]);
  return out;
};
// runs in the page: every line of visible text with its colour, size and the rectangles it covers
const worldTextLines = () => {
  const c0 = document.createElement('canvas'); c0.width = c0.height = 1;
  const g0 = c0.getContext('2d', { willReadFrequently: true });
  const norm = (css) => { g0.clearRect(0, 0, 1, 1); g0.fillStyle = '#000'; g0.fillStyle = css; g0.fillRect(0, 0, 1, 1); const d = g0.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; };
  const out = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = tw.nextNode());) {
    const text = n.textContent.trim(), el = n.parentElement;
    if (!text || !el || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
    let op = 1;
    for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') { op = 0; break; } op *= parseFloat(cs.opacity); }
    if (op < 0.85) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth).map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
    if (!rects.length) continue;
    const cs = getComputedStyle(el), col = norm(cs.color), px = parseFloat(cs.fontSize), weight = parseInt(cs.fontWeight, 10) || 400;
    out.push({ text: text.slice(0, 26), cls: (el.className && String(el.className).split(' ')[0]) || el.tagName.toLowerCase(), px, r: col.r, g: col.g, b: col.b, a: col.a * op, rects, need: px >= 24 || (px >= 18.66 && weight >= 700) ? 3 : 4.5 });
  }
  return out;
};
// runs in the page: for each line, the contrast of its colour against the pixels that were behind it in the screenshot (min, 5th percentile, median)
const worldBackdrops = async ({ b64, lines }) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = (r, gg, b) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
  return lines.map((it) => {
    const ratios = [];
    for (const r of it.rects) {
      const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)), w = Math.min(c.width - x, Math.ceil(r.w)), h = Math.min(c.height - y, Math.ceil(r.h));
      if (w < 1 || h < 1) continue;
      const d = g.getImageData(x, y, w, h).data;
      for (let i = 0; i < d.length; i += 12) {                                  // every third pixel is plenty
        const l1 = L(it.a * it.r + (1 - it.a) * d[i], it.a * it.g + (1 - it.a) * d[i + 1], it.a * it.b + (1 - it.a) * d[i + 2]), l2 = L(d[i], d[i + 1], d[i + 2]);
        ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
      }
    }
    ratios.sort((p, q) => p - q);
    const at = (q) => (ratios.length ? ratios[Math.min(ratios.length - 1, Math.floor(q * ratios.length))] : null);
    return { text: it.text, cls: it.cls, px: it.px, need: it.need, samples: ratios.length, min: ratios[0], p5: at(0.05), median: at(0.5) };
  });
};
const onlyViews = typeof args['world-views'] === 'string' ? args['world-views'].split(',') : null;      // e.g. --world-views=phone,small (the names above start with these)
const worldContrast = async (frames) => {
  const HIDE_TEXT = '*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}';
  const NO_TRANSITIONS = '*,*::before,*::after{transition:none!important}';
  const report = [];
  for (const [view, viewport, touch] of WORLD_VIEWS.filter(([v]) => !onlyViews || onlyViews.some((p) => v.startsWith(p)))) {
    const row = { view, lines: 0, views: 0, bad: [], tightest: null };
    for (const lang of ['ar', 'en']) {
      const { ctx, page } = await open(ORIGIN, { pathname: BASE + 'world/', lang, viewport, touch, reduce: !frames });
      await page.waitForFunction(() => !!window.EissaWorld, null, { timeout: 15000 });
      await page.addStyleTag({ content: NO_TRANSITIONS });
      const vh = viewport.height;
      for (const [i, f, text] of worldSpots(frames)) {
        const tag = `${lang} ${WORLD_IDS[i]}@${f}`;
        const y = i === 6 && f === 1 ? await page.evaluate(() => document.documentElement.scrollHeight - innerHeight) : Math.round((WORLD_SCROLL.slice(0, i).reduce((a, b) => a + b, 0) + f * WORLD_SCROLL[i]) * vh);
        await jump(page, y);
        // wait until what is on screen is the picture we mean to look at (a still decoded, or a clip seeked and holding still)
        const t0 = Date.now(); let st;
        for (;;) {
          st = await page.evaluate(async (frames) => {
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const scenes = [...document.querySelectorAll('.sw-scene')];
            let best = null, bo = -1;
            scenes.forEach((s) => { const op = parseFloat(getComputedStyle(s).opacity) || 0; if (op > bo) { bo = op; best = s; } });
            const idx = scenes.indexOf(best), img = best && best.querySelector('.sw-scene__still'), v = best && best.querySelector('.sw-scene__video');
            if (img && !img.complete) await new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); setTimeout(r, 3000); });
            if (img && img.decode) { try { await img.decode(); } catch (e) { /* shown below as "still not loaded" */ } }
            const copy = +(document.querySelectorAll('.sw-copy')[idx] || { style: {} }).style.opacity;
            const t = v ? v.currentTime : null;
            if (frames) await new Promise((r) => setTimeout(r, 250));
            return { idx, copy, still: !!(img && img.complete && img.naturalWidth > 0), clip: !!(v && best.classList.contains('has-clip') && v.readyState >= 2 && !v.seeking), moved: frames && v ? Math.abs(v.currentTime - t) > 0.001 : false };
          }, frames);
          if (!frames || (st.clip && !st.moved) || Date.now() - t0 > 20000) break;
        }
        if (st.idx !== i || !st.still || (text && !(st.copy >= 0.85)) || (frames && !st.clip)) { row.bad.push(`${tag}: not looking at what was meant (${JSON.stringify(st)})`); continue; }
        const lines = await page.evaluate(worldTextLines);
        const hide = await page.addStyleTag({ content: HIDE_TEXT });
        const png = await page.screenshot({ type: 'png' });
        await hide.evaluate((n) => n.remove());
        const res = await page.evaluate(worldBackdrops, { b64: png.toString('base64'), lines });
        row.views++; row.lines += res.length;
        for (const r of res) {
          if (r.p5 === null) continue;
          if (r.p5 < r.need) row.bad.push(`${tag}: ${r.cls} "${r.text}" ${r.p5.toFixed(2)}:1 (needs ${r.need}, lowest pixel ${r.min.toFixed(2)})`);
          const margin = r.p5 / r.need;
          if (!row.tightest || margin < row.tightest.margin) row.tightest = { margin, text: `${tag} ${r.cls} "${r.text}" ${r.p5.toFixed(2)}:1 vs ${r.need}` };
        }
      }
      await ctx.close();
    }
    report.push(row);
  }
  return report;
};
await check('world-contrast', async () => {
  for (const row of await worldContrast(false)) {
    ok(`world contrast, stills (${row.view}, Arabic and English): all text reaches WCAG AA on the pixels behind it (${row.lines} lines in ${row.views} views)`, row.bad.length === 0 && row.views === 2 * worldSpots(false).length && row.lines > 60, `${row.bad.length} problems, ${row.views} views, ${row.lines} lines: ` + row.bad.slice(0, 6).join(' | '));
    note(`world contrast (stills, ${row.view}): tightest ${row.tightest ? row.tightest.text : 'nothing measured'}`);
  }
});
if (args['world-frames']) await check('world-contrast-frames', async () => {
  const canPlay = await (async () => { const { ctx, page } = await open(ORIGIN, { pathname: BASE + 'world/', lang: 'en' }); const r = await page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"')); await ctx.close(); return r; })();
  if (!canPlay) { note('world contrast (frames): this browser cannot play H.264, so no frames were measured'); ok('world contrast, frames: skipped, this browser has no H.264', true); return; }
  for (const row of await worldContrast(true)) {
    ok(`world contrast, real frames (${row.view}, Arabic and English): all text reaches WCAG AA on the pixels behind it (${row.lines} lines in ${row.views} views)`, row.bad.length === 0 && row.views === 2 * worldSpots(true).length && row.lines > 100, `${row.bad.length} problems, ${row.views} views, ${row.lines} lines: ` + row.bad.slice(0, 6).join(' | '));
    note(`world contrast (frames, ${row.view}): tightest ${row.tightest ? row.tightest.text : 'nothing measured'}`);
  }
});

// 7. served from a sub-folder (GitHub Pages project sites live at /<repo>/) -------------------------------------------------
if (!REMOTE) await check('subpath', async () => {
  const sub = await serve('/eissa-card');
  for (const p of ['/eissa-card/', '/eissa-card/world/']) {
    const { ctx, page, failed, logs } = await open(sub.origin, { pathname: p });
    await page.waitForTimeout(800);
    ok(`sub-folder: ${p} loads with no failed requests or errors`, failed.length === 0 && logs.length === 0, JSON.stringify({ failed, logs }));
    await ctx.close();
  }
  sub.server.close();
});

// 8. the world's text still equals the main page's strings ---------------------------------------------------------------------
if (!REMOTE) await check('drift', async () => {
  const js = fs.readFileSync(path.join(ROOT, 'world', 'world.js'), 'utf8');
  const COPY = JSON.parse(js.match(/var COPY = (\{[\s\S]*?\n  \});/)[1]);
  const found = {};
  for (const ln of fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').split('\n')) { const m = ln.match(/^\s*"(rs\.[a-z0-9_]+)":\s*(".*"),?\s*$/); if (m) (found[m[1]] ||= []).push(JSON.parse(m[2])); }
  const drift = [];
  ['ar', 'en'].forEach((lang, li) => {
    for (let i = 1; i <= 6; i++) { if (COPY[lang].chapters[i - 1].title !== found[`rs.s${i}_title`][li]) drift.push(`${lang} s${i} title`); if (COPY[lang].chapters[i - 1].body !== found[`rs.s${i}_desc`][li]) drift.push(`${lang} s${i} text`); }
    if (COPY[lang].intro.body !== found['rs.overview'][li]) drift.push(`${lang} overview`);
  });
  ok('copy: world/world.js chapter text equals the rs.* strings in index.html' + (drift.length ? ' (update COPY in world.js)' : ''), drift.length === 0, drift.join(', '));
});

// ---------------------------------------------------------------- report
if (local) local.server.close();
await browser.close();
const pass = results.filter((r) => r[0] === 'PASS').length;
for (const [s, n, x] of results) console.log(`${s}  ${n}${x ? '\n        ↳ ' + x.slice(0, 600) : ''}`);
console.log('\n' + info.join('\n'));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
