/*! Eissa Card v5 — image preloader / intro
 *
 * Choreography adapted from "next-timeline-scale" (stacked images grow in, fly away with a scale "punch" while the
 * backdrop wipes off), with three changes: the frames are the owner's own portraits (no hotlinked images), the stack
 * flies INTO the hero portrait card (the last frame IS the hero image, so the hand-off is invisible), and the whole
 * thing is skippable, once-per-session, and can never leave the page stuck.
 *
 * Boot contract (inline <head> script in index.html): window.EISSA_FX = { gsap: <url>, intro: <bool> } and
 * <html class="fx-intro"> when the intro should play. Without that class this file does nothing.
 * Emits window event "eissa:intro-done" exactly once (also when skipped/failed).
 *
 * Failure model: the overlay is shown by CSS (class fx-intro) and hidden by a CSS failsafe after 6 s; the scroll lock
 * (fx-intro-lock) and `inert` are applied ONLY by this script and always released by finish(), which every error path calls.
 */
(function () {
  "use strict";
  var d = document.documentElement;
  var CFG = window.EISSA_FX || {};
  if (!CFG.intro || !d.classList.contains("fx-intro")) return;

  var root = document.getElementById("fx-intro");
  var GSAP_URL = CFG.gsap || "https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js";
  var GSAP_SRI = "";                 // optional: paste "sha384-…" here (see docs/NOTES.md)
  var FRAME_URLS = ["01", "02", "03", "04", "05", "06", "07", "08", "09"].map(function (n) { return "assets/img/intro/" + n + ".webp"; });
  var MAX_WAIT_MS = 2600;            // images + GSAP must be ready within this, otherwise the intro is skipped
  var HARD_LIMIT_MS = 5500;          // whatever happens, the intro is over this long after navigation start (CSS failsafe: 6 s)
  var LATE_MS = 3000;                // if the page needed longer than this to get here, an intro would only add waiting: skip it
  var D = 0.5;                       // base tween duration (s)
  var STACK_STAGGER = 0.085, MOVE_STAGGER = 0.06;

  var tl = null, done = false, skipping = false, inerted = [], failTimer = 0, frames = [];
  var vw = 0, vh = 0, card = null, hasTarget = false, fw = 0, fh = 0, skipBtn = null;

  function finish() {
    if (done) return;
    done = true;
    clearTimeout(failTimer);
    try { if (tl) tl.kill(); } catch (e) {}
    d.classList.remove("fx-intro", "fx-intro-lock");
    d.classList.add("fx-intro-done");
    inerted.forEach(function (el) { el.removeAttribute("inert"); });
    inerted = [];
    if (root) { var st = root.querySelector(".fx-intro-stack"); if (st) st.textContent = ""; root.style.opacity = ""; }
    window.removeEventListener("resize", skip);
    window.removeEventListener("keydown", onKey, true);
    try { if (document.activeElement && root && root.contains(document.activeElement)) document.activeElement.blur(); } catch (e) {}
    window.dispatchEvent(new CustomEvent("eissa:intro-done"));
  }
  function skip() {
    if (done || skipping) return;
    skipping = true;
    var g = window.gsap;
    if (g && root) {
      try { if (tl) tl.pause(); g.to(root, { opacity: 0, duration: 0.25, ease: "power1.out", onComplete: finish }); return; } catch (e) {}
    }
    finish();
  }
  function onKey(ev) { if (ev.key === "Escape" || ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); skip(); } }

  function setup() {
    var t = (window.performance && performance.now) ? performance.now() : 0;      // ms since navigation start
    if (t > LATE_MS) { console.warn("[intro] skipped: page was slow to start (" + Math.round(t) + " ms)"); finish(); return; }
    failTimer = setTimeout(finish, Math.max(400, HARD_LIMIT_MS - t));
    try { sessionStorage.setItem("eissa_intro_v5", "1"); } catch (e) {}   // once per session, even if this attempt fails

    // Lock scroll (gutter reserved, so nothing shifts) and keep keyboard/AT users out of the covered page.
    d.classList.add("fx-intro-lock");
    Array.prototype.forEach.call(document.body.children, function (el) {
      if (el === root || el.tagName === "SCRIPT" || el.tagName === "NOSCRIPT" || el.id === "fx-ink" || el.hasAttribute("inert")) return;
      el.setAttribute("inert", ""); inerted.push(el);
    });
    skipBtn = document.getElementById("fx-skip");
    if (skipBtn) skipBtn.addEventListener("click", function (ev) { ev.stopPropagation(); skip(); });
    root.addEventListener("pointerdown", skip, { passive: true });
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", skip, { passive: true });

    /* geometry: size the frames from the hero card so the last one can land exactly on it.
       Everything is measured against the overlay itself, not window.innerWidth: with a classic scrollbar (or the reserved
       scrollbar gutter) the fixed overlay is narrower than the window, and its centre is where the frames start. */
    var rr = root.getBoundingClientRect();
    vw = rr.width; vh = rr.height;
    card = document.querySelector(".hero-art .art-card");
    var cr = card ? card.getBoundingClientRect() : null;
    hasTarget = !!cr && cr.width > 80 && cr.height > 80 && cr.top < vh * 0.6 && cr.bottom > vh * 0.25 &&
                (cr.left + cr.width / 2) > 0 && (cr.left + cr.width / 2) < vw;
    if (hasTarget) { fw = Math.min(cr.width * 0.72, 340, vw * 0.7); fh = fw * cr.height / cr.width; }
    else { fw = Math.min(vw * 0.68, 340, vh * 0.42); fh = fw * 1.25; }
    if (fh > vh * 0.7) { var k = vh * 0.7 / fh; fw *= k; fh *= k; }
    root.style.setProperty("--fx-w", Math.round(fw) + "px");
    root.style.setProperty("--fx-h", Math.round(fh) + "px");

    /* frames: nine crops + the hero portrait itself (same URL the real hero <img> uses, so it is already cached) */
    var stack = root.querySelector(".fx-intro-stack");
    var heroImg = document.querySelector(".hero-portrait-img");
    var heroSrc = (heroImg && (heroImg.currentSrc || heroImg.src)) || "assets/img/hero-portrait-900.webp";
    var urls = FRAME_URLS.concat([heroSrc]);
    var decoded = urls.map(function (u, i) {
      var f = document.createElement("div");
      f.className = "fx-frame" + (i === urls.length - 1 ? " fx-frame--hero" : "");
      f.style.zIndex = String(i + 1);
      var im = new Image();
      im.alt = ""; im.decoding = "async"; im.draggable = false;
      f.appendChild(im); stack.appendChild(f); frames.push(f);
      return new Promise(function (resolve) {
        im.onload = function () { (im.decode ? im.decode() : Promise.resolve()).then(resolve, resolve); };
        im.onerror = resolve;
        im.src = u;
      });
    });

    var timeout = new Promise(function (_, reject) { setTimeout(function () { reject(new Error("intro assets timed out")); }, MAX_WAIT_MS); });
    Promise.race([Promise.all([Promise.all(decoded), loadGsap()]), timeout]).then(function (r) {
      if (!done && !skipping) play(r[1]);
    }).catch(function (e) {
      console.warn("[intro] skipped:", e && e.message);
      finish();
    });
  }

  function loadGsap() {
    if (window.gsap) return Promise.resolve(window.gsap);
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = GSAP_URL; s.async = true; s.crossOrigin = "anonymous";
      if (GSAP_SRI) s.integrity = GSAP_SRI;
      s.onload = function () { window.gsap ? resolve(window.gsap) : reject(new Error("gsap missing")); };
      s.onerror = function () { reject(new Error("gsap failed to load")); };
      document.head.appendChild(s);
    });
  }

  /* the timeline */
  function play(gsap) {
    var last = frames[frames.length - 1];
    var bg = root.querySelector(".fx-intro-bg");
    var dx = 0, dy = 0, S = 1;
    if (hasTarget) {
      var c = card.getBoundingClientRect();                       // measure again: layout may have settled
      var o = root.getBoundingClientRect();
      dx = c.left + c.width / 2 - (o.left + o.width / 2);
      dy = c.top + c.height / 2 - (o.top + o.height / 2);
      S = c.width / fw;
    }
    if (hasTarget) {                                                // scaled radius == the card's real radius
      var cr = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
      if (cr && S) last.style.borderRadius = (cr / S) + "px";
    }
    var notLast = frames.slice(0, -1);
    var moveDur = D * 1.15;
    var totalMove = moveDur + MOVE_STAGGER * (notLast.length - 1);

    gsap.set(frames, { x: 0, y: 0, scale: 0 });
    tl = gsap.timeline({ onComplete: finish });

    // 1 ─ the stack grows in, one frame after another (same position syntax as the original demo)
    tl.to(frames[0], { scale: 1, duration: D, ease: "power3.out" });
    tl.to(frames.slice(1), { scale: 1, duration: D, ease: "power3.out", stagger: STACK_STAGGER }, "<" + D / 3);

    // 2 ─ everything but the hero frame flies to the card; a scale "punch" rides along; the backdrop wipes away
    tl.to(notLast, { x: dx, y: dy, duration: moveDur, ease: "power2.inOut", stagger: MOVE_STAGGER });
    if (skipBtn) tl.to(skipBtn, { opacity: 0, duration: 0.2, ease: "power1.out" }, "<");     // don't sit on top of the revealed page
    tl.to(frames, {
      keyframes: { "15%": { scale: 1.08 }, "45%": { scale: Math.max(1.3, S * 1.12), ease: "power2.out" }, "100%": { scale: S } },
      duration: moveDur, stagger: MOVE_STAGGER
    }, "<");
    tl.to(bg, { scaleY: 0, duration: totalMove, ease: "power2.inOut" }, "<");

    // 3 ─ the hero frame lands last, exactly on the card
    tl.to(last, { x: dx, y: dy, duration: moveDur, ease: "power2.inOut" }, "<" + (moveDur - 0.1));

    // 4 ─ hand-off: the hero frame covers every other frame, so those vanish unseen; then only the hero frame dissolves
    //     onto the real card underneath (identical picture). Fading all ten at once would show the stack ghosting through.
    tl.to(notLast, { opacity: 0, duration: 0.01 }, "+=0.04");
    tl.to(last, { opacity: 0, duration: 0.3, ease: "power1.out" }, "<");
  }

  if (!root) { finish(); return; }
  try { setup(); } catch (e) { console.warn("[intro] setup failed:", e && e.message); finish(); }
})();
