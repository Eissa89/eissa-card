/*! Eissa Card v5 — hero "still water" (Three.js)
 *
 * A field of accent-coloured dots lies on a tilted plane behind the hero. It is perfectly still until something touches
 * it: the pointer (or a tap) drops ripples that spread and fade, and every few seconds a drop falls on its own near the
 * portrait. It is the flagship case study ("The Red Stillness — dangerous calm before a storm") as a one-line idea.
 *
 * Restraint is the point, because the site argues for performance:
 *   - Nothing is downloaded unless it is allowed AND useful: no reduced-motion, no Save-Data / 2g / 3g, no low-memory
 *     device, WebGL actually available. Three.js is imported lazily, after the intro, when the browser is idle.
 *   - Render-on-demand: there is no permanent animation loop. Frames are drawn only while a ripple is alive, so an idle
 *     page costs zero GPU. Hidden tab / hero scrolled out of view → nothing runs.
 *   - ~3 000 points, one draw call, pixel ratio capped at 1.5.
 *   - Fail-soft: any error, a blocked CDN or a lost GL context removes the canvas and the static CSS dots (fx.css,
 *     .hero-stage::before) remain, exactly as before.
 * Colour is read live from the CSS variable --accent, so the light/dark switch (and any future palette change) just works.
 *
 * Only long-stable Three.js API is used (WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry/BufferAttribute,
 * ShaderMaterial, Points, Vector3/Vector4), so bumping THREE_URLS to a newer release is safe.
 */
(function () {
  "use strict";
  var d = document.documentElement;
  var stage = document.getElementById("hero-stage");
  var canvas = document.getElementById("fx-hero-canvas");
  if (!stage || !canvas) return;

  /* ---------- tuning knobs ---------- */
  var THREE_URLS = [                                   // tried in order; first one that loads wins
    "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js",
    "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"
  ];
  var DPR_CAP = 1.5;
  var SPACING = 0.34;            // dot spacing in "units" (1 unit ≈ 100 CSS px at the middle of the plane)
  var DOT = 3.0;                 // resting dot diameter in CSS px
  var TILT_WIDE = 58 * Math.PI / 180, TILT_TALL = 30 * Math.PI / 180;   // how far the plane leans back (0 = facing the viewer); tall phone-shaped stages lean less so the field stays even
  var FOV = 35, CAM_Z = 10;
  var SLOTS = 12;                // simultaneous ripples (must match N in the shader)
  var LIFE = 3.6;                // seconds a ripple lives (must match LIFE in the shader)
  var ALPHA_LIGHT = 0.62, ALPHA_DARK = 0.78;
  var AMBIENT_FIRST_MS = 1400, AMBIENT_MIN_MS = 11000, AMBIENT_MAX_MS = 19000;   // a ripple every 11-19 s, alive 3.6 s: the canvas rests ~75% of the time
  var POINTER_GAP_MS = 150, POINTER_GAP_UNITS = 0.45;

  /* ---------- shaders (ShaderMaterial: Three adds modelViewMatrix, projectionMatrix, position) ---------- */
  var VERT = [
    "#define N 12",
    "#define SPEED 1.15",
    "#define LIFE 3.6",
    "uniform float uTime;",
    "uniform float uPx;",
    "uniform float uDot;",
    "uniform float uCamZ;",
    "uniform float uAlpha;",
    "uniform float uGrow;         // how much a ripple swells a dot (px of extra diameter per unit of wave energy)",
    "uniform float uBoost;        // how much a ripple brightens a dot",
    "uniform vec4  uDrops[N];     // xy = position on the plane, z = birth time, w = strength",
    "uniform vec2  uFocus;        // where the dots are densest/brightest (the portrait side)",
    "uniform vec2  uFocusR;",
    "uniform vec2  uV;            // plane extent along v: x = near edge (bottom of the hero), y = far edge",
    "varying float vA;",
    "void main() {",
    "  vec3 p = position;",
    "  float h = 0.0, glow = 0.0;",
    "  for (int i = 0; i < N; i++) {",
    "    vec4 dr = uDrops[i];",
    "    float age = uTime - dr.z;",
    "    if (age > 0.0 && age < LIFE) {",
    "      float x = distance(position.xy, dr.xy) - age * SPEED;",
    "      float env = exp(-x * x * 4.0) * exp(-age * 1.05) * dr.w;",
    "      h += env * cos(x * 7.0);",
    "      glow += env;",
    "    }",
    "  }",
    "  p.z = h * 0.16;",
    "  vec4 mv = modelViewMatrix * vec4(p, 1.0);",
    "  gl_Position = projectionMatrix * mv;",
    "  float persp = uCamZ / max(0.001, -mv.z);",
    "  gl_PointSize = clamp(uPx * (uDot + glow * uGrow) * persp, 1.5, 18.0);",
    "  float m = 1.0 - smoothstep(0.15, 1.0, length((position.xy - uFocus) / uFocusR));",
    "  float tv = (position.y - uV.x) / (uV.y - uV.x);",
    "  float far = 1.0 - smoothstep(0.45, 1.0, tv);",
    "  float near = smoothstep(0.0, 0.16, tv);",
    "  float a = uAlpha * (0.30 + 0.70 * m) * far * near;",
    "  vA = clamp(a * (1.0 + glow * uBoost) + max(h, 0.0) * 0.35 * m, 0.0, 1.0);",
    "}"
  ].join("\n");
  var FRAG = [
    "uniform vec3 uColor;",
    "varying float vA;",
    "void main() {",
    "  float r = length(gl_PointCoord - vec2(0.5));",
    "  float a = (1.0 - smoothstep(0.34, 0.5, r)) * vA;",      // solid disc with a thin anti-aliased rim
    "  if (a < 0.004) discard;",
    "  gl_FragColor = vec4(uColor, a);",
    "}"
  ].join("\n");

  /* ---------- state ---------- */
  var T = null, renderer = null, scene = null, camera = null, points = null, material = null, uniforms = null;
  var started = false, running = false, disposed = false, visible = true, shaderFailed = false, raf = 0, ambientTimer = 0, layoutTimer = 0;
  var W = 0, H = 0, dpr = 1, cols = 0 /* total points */, rows = 0, unit = 1, frames = 0, lastDropAt = -1e9, lastDropU = 1e9, lastDropV = 1e9;
  var t0 = 0, nextSlot = 0, lastAliveUntil = 0, colorProbe = null, ro = null, io = null, mo = null;
  var mqReduce = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;

  var now = function () { return performance.now(); };
  var secs = function () { return (now() - t0) / 1000; };

  /* ---------- gates ---------- */
  function allowed() {
    try {
      if (mqReduce && mqReduce.matches) return false;
      var c = navigator.connection;
      if (c && (c.saveData || /(^|-)(2|3)g$/.test(c.effectiveType || ""))) return false;
      if (navigator.deviceMemory && navigator.deviceMemory <= 2) return false;
    } catch (e) {}
    return true;
  }
  function webglOK() {                               // probe on a throw-away canvas, then release the context at once
    try {
      var c = document.createElement("canvas");
      var gl = c.getContext("webgl2") || c.getContext("webgl");
      if (!gl) return false;
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }
  function loadThree() {
    var i = 0;
    return new Promise(function (resolve, reject) {
      (function next(err) {
        if (i >= THREE_URLS.length) return reject(err || new Error("three.js unavailable"));
        var url = THREE_URLS[i++];
        import(url).then(resolve, next);              // eslint-disable-line -- dynamic import(), valid in classic scripts
      })();
    });
  }

  /* ---------- colour: read --accent through a probe element, so any CSS colour syntax works ---------- */
  function readColor() {
    if (!colorProbe) {
      colorProbe = document.createElement("i");
      colorProbe.setAttribute("aria-hidden", "true");
      colorProbe.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;color:var(--accent)";
      stage.appendChild(colorProbe);
    }
    var m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(getComputedStyle(colorProbe).color || "");
    var rgb = m ? [m[1] / 255, m[2] / 255, m[3] / 255] : [0.78, 0.35, 0.2];
    if (uniforms) {
      uniforms.uColor.value.set(rgb[0], rgb[1], rgb[2]);                     // plain Vector3: no colour-space conversion
      uniforms.uAlpha.value = d.classList.contains("dark") ? ALPHA_DARK : ALPHA_LIGHT;
    }
    return rgb;
  }

  /* ---------- geometry of the field ---------- */
  var tilt = TILT_WIDE, sinT = Math.sin(tilt), cosT = Math.cos(tilt), tanHalf = Math.tan(FOV * Math.PI / 360);
  function setTilt(aspect) {
    var k = Math.min(1, Math.max(0, (1 - aspect) / 0.55));                 // aspect ≥ 1 → wide tilt, ≤ 0.45 → tall tilt
    tilt = TILT_WIDE + (TILT_TALL - TILT_WIDE) * k;
    sinT = Math.sin(tilt); cosT = Math.cos(tilt);
  }
  function screenToPlane(nx, ny) {                   // NDC → plane coordinates (units), for the camera/plane set up below
    var dx = nx * tanHalf * (W / H), dy = ny * tanHalf, dz = -1;           // ray direction (camera looks down -z, no lookAt)
    var ox = 0, oy = 0, oz = CAM_Z;                                        // camera position
    var nyN = sinT, nzN = cosT;                                            // plane normal (0, sinθ, cosθ)
    var denom = nyN * dy + nzN * dz;
    if (Math.abs(denom) < 1e-6) return null;
    var t = -(nyN * oy + nzN * oz) / denom;
    if (t <= 0) return null;
    var px = ox + t * dx, py = oy + t * dy, pz = oz + t * dz;
    return { u: px / unit, v: (py * cosT - pz * sinT) / unit };
  }
  function planeV(ndcY) {                            // NDC y → v on the plane (units)
    return (ndcY * tanHalf * CAM_Z) / (unit * (cosT - ndcY * tanHalf * sinT));
  }
  function buildGeometry() {
    // The plane only needs to exist where the camera can see it: from just below the bottom of the hero up to ~80 % of
    // its height (further than that the dots would be sub-pixel anyway). Each row is as wide as the view at that depth,
    // so no dot is wasted off-screen.
    var vb = planeV(-1.08), vt = planeV(0.8), aspect = W / H;
    var nr = Math.max(8, Math.round((vt - vb) / SPACING));
    var dv = (vt - vb) / (nr - 1);
    var rowsData = [], total = 0;
    for (var j = 0; j < nr; j++) {
      var v = vb + j * dv;
      var hw = 1.06 * tanHalf * aspect * (CAM_Z + v * unit * sinT) / unit;      // half width visible at this depth
      var n = Math.max(6, Math.round(2 * hw / SPACING));
      rowsData.push([v, hw, n]); total += n;
    }
    cols = total; rows = nr;
    var arr = new Float32Array(total * 3), k = 0;
    for (var r = 0; r < nr; r++) {
      var rv = rowsData[r][0], rhw = rowsData[r][1], rn = rowsData[r][2], step = 2 * rhw / rn;
      for (var i = 0; i < rn; i++) {
        arr[k++] = -rhw + (i + 0.25 + (r % 2) * 0.5) * step;                    // every other row is shifted: calmer than a hard grid
        arr[k++] = rv;
        arr[k++] = 0;
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(arr, 3));
    if (points) { points.geometry.dispose(); points.geometry = g; }
    else { points = new T.Points(g, material); points.frustumCulled = false; scene.add(points); }
    points.rotation.x = -tilt;
    uniforms.uV.value.set(vb, vt);
  }
  function placeFocus() {                            // densest where the portrait is
    var art = stage.querySelector(".hero-art"), r = stage.getBoundingClientRect();
    var wide = W > 900;
    var cx = r.width * (document.documentElement.dir === "rtl" ? 0.28 : 0.72), cy = r.height * 0.5;
    if (art) {
      var a = art.getBoundingClientRect();
      if (a.width > 40) { cx = a.left - r.left + a.width / 2; cy = a.top - r.top + a.height / 2; if (!wide) cy = a.bottom - r.top + 110; }   // stacked: the card is opaque, so glow just below it
    }
    var p = screenToPlane((cx / r.width) * 2 - 1, 1 - (cy / r.height) * 2);
    if (!p) return;
    uniforms.uFocus.value.set(p.u, p.v);
    uniforms.uFocusR.value.set(wide ? 0.34 * (W / 100) : 0.8 * (W / 100), wide ? 0.34 * (W / 100) : 0.9 * (W / 100));
  }
  function layout() {
    if (!renderer) return;
    var r = stage.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    var ratio = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    if (w === W && h === H && ratio === dpr) { placeFocus(); return; }
    W = w; H = h; dpr = ratio;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);                   // false: leave the CSS size alone (fx.css sets it)
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    var worldPerPx = (2 * tanHalf * CAM_Z) / h;
    unit = 100 * worldPerPx;
    setTilt(w / h);
    buildGeometry();
    points.scale.set(unit, unit, unit);
    uniforms.uPx.value = dpr;
    uniforms.uGrow.value = W > 900 ? 4.0 : 2.2;                // phones: the same ripple, calmer (it passes behind the text)
    uniforms.uBoost.value = W > 900 ? 1.7 : 1.1;
    placeFocus();
  }

  /* ---------- drops & drawing (render-on-demand) ---------- */
  function addDrop(u, v, strength) {
    var t = secs();
    var s = nextSlot++ % SLOTS;
    uniforms.uDrops.value[s].set(u, v, t, strength);
    lastAliveUntil = Math.max(lastAliveUntil, t + LIFE);
    lastDropAt = now(); lastDropU = u; lastDropV = v;
    kick();
  }
  function drawNow() {
    if (!renderer || disposed) return;
    uniforms.uTime.value = secs();
    renderer.render(scene, camera);
    frames++;
  }
  function kick() {
    if (running || disposed || !visible || document.hidden) return;
    running = true;
    raf = requestAnimationFrame(loop);
  }
  function loop() {
    raf = 0;
    if (disposed) return;
    try { drawNow(); } catch (e) { fail(e); return; }
    if (visible && !document.hidden && secs() < lastAliveUntil + 0.05) raf = requestAnimationFrame(loop);
    else { running = false; try { drawNow(); } catch (e) { fail(e); } }      // one last frame at rest
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; running = false; }
  function redraw() { if (!renderer || disposed) return; if (running) return; try { drawNow(); } catch (e) { fail(e); } }

  /* ---------- input ---------- */
  function pointerToPlane(ev) {
    var r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    var nx = ((ev.clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((ev.clientY - r.top) / r.height) * 2;
    if (nx < -1 || nx > 1 || ny < -1 || ny > 1) return null;
    return screenToPlane(nx, ny);
  }
  function onMove(ev) {
    if (ev.pointerType === "touch" || !visible) return;
    var t = now();
    if (t - lastDropAt < POINTER_GAP_MS) return;
    var p = pointerToPlane(ev);
    if (!p) return;
    var dd = Math.hypot(p.u - lastDropU, p.v - lastDropV);
    if (dd < POINTER_GAP_UNITS) return;
    addDrop(p.u, p.v, 0.8);
  }
  function onDown(ev) {
    if (!visible) return;
    var p = pointerToPlane(ev);
    if (p) addDrop(p.u, p.v, 1.6);
  }

  /* ---------- ambient drop ---------- */
  function ambientPoint() {                          // somewhere around the portrait card (the card is opaque: a drop under it would be invisible)
    var r = stage.getBoundingClientRect(), art = stage.querySelector(".hero-art");
    if (!r.width || !r.height) return null;
    var cx = r.width * (d.dir === "rtl" ? 0.28 : 0.72), cy = r.height * 0.5, hw = 160, hh = 200;
    if (art) { var a = art.getBoundingClientRect(); if (a.width > 40) { cx = a.left - r.left + a.width / 2; cy = a.top - r.top + a.height / 2; hw = a.width / 2; hh = a.height / 2; } }
    for (var i = 0; i < 12; i++) {
      var x = cx + (Math.random() * 2 - 1) * hw * 2.1, y = cy + (Math.random() * 2 - 1) * hh * 1.25;
      if (Math.abs(x - cx) < hw + 14 && Math.abs(y - cy) < hh + 14) continue;                    // under the card
      if (x < 0 || x > r.width || y < r.height * 0.2 || y > r.height * 0.96) continue;           // outside the visible part of the field
      var p = screenToPlane((x / r.width) * 2 - 1, 1 - (y / r.height) * 2);
      if (p) return p;
    }
    return null;
  }
  function scheduleAmbient(first) {
    clearTimeout(ambientTimer);
    if (disposed) return;
    var wait = first ? AMBIENT_FIRST_MS : AMBIENT_MIN_MS + Math.random() * (AMBIENT_MAX_MS - AMBIENT_MIN_MS);
    ambientTimer = setTimeout(function () {
      if (disposed) return;
      if (visible && !document.hidden) { var p = ambientPoint(); if (p) addDrop(p.u, p.v, 1.5); }
      scheduleAmbient(false);
    }, wait);
  }

  /* ---------- lifecycle ---------- */
  function dispose() {
    if (disposed) return;
    disposed = true;
    stop(); clearTimeout(ambientTimer); clearTimeout(layoutTimer);
    stage.removeEventListener("pointermove", onMove);
    stage.removeEventListener("pointerdown", onDown);
    window.removeEventListener("eissa:themechange", onTheme);
    document.removeEventListener("visibilitychange", onVisibility);
    canvas.removeEventListener("webglcontextlost", onLost);
    if (ro) ro.disconnect(); if (io) io.disconnect(); if (mo) mo.disconnect();
    try {
      if (points) points.geometry.dispose();
      if (material) material.dispose();
      if (renderer) { renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss(); }   // give the GPU context back
    } catch (e) {}
    canvas.classList.remove("is-on");
    stage.classList.remove("fx-gl");
    if (colorProbe && colorProbe.parentNode) colorProbe.parentNode.removeChild(colorProbe);
    renderer = null;
  }
  function fail(e) { console.warn("[hero-3d] disabled:", e && e.message ? e.message : e); dispose(); }
  function onTheme() { if (!disposed) { readColor(); redraw(); } }
  function onVisibility() { if (document.hidden) stop(); else { redraw(); if (lastAliveUntil > secs()) kick(); } }
  function onLost(ev) { ev.preventDefault(); fail(new Error("WebGL context lost")); }
  function onLayoutSoon() { clearTimeout(layoutTimer); layoutTimer = setTimeout(function () { if (!disposed) { layout(); redraw(); } }, 80); }

  function build(three) {
    T = three;
    renderer = new T.WebGLRenderer({ canvas: canvas, alpha: true, antialias: false, powerPreference: "low-power" });
    if (renderer.debug) renderer.debug.onShaderError = function () { shaderFailed = true; };   // three only logs a bad shader (r142+); catch it
    renderer.setClearColor(0x000000, 0);
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(FOV, 1, 0.1, 100);
    camera.position.set(0, 0, CAM_Z);
    var drops = []; for (var i = 0; i < SLOTS; i++) drops.push(new T.Vector4(0, 0, -1000, 0));
    uniforms = {
      uTime: { value: 0 }, uPx: { value: 1 }, uDot: { value: DOT }, uGrow: { value: 4.0 }, uBoost: { value: 1.7 }, uCamZ: { value: CAM_Z }, uAlpha: { value: ALPHA_LIGHT },
      uColor: { value: new T.Vector3(0.78, 0.35, 0.2) }, uDrops: { value: drops },
      uFocus: { value: new T.Vector2(0, 0) }, uFocusR: { value: new T.Vector2(3, 3) }, uV: { value: new T.Vector2(-5, 9) }
    };
    material = new T.ShaderMaterial({ uniforms: uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false });
    t0 = now();
    readColor();
    layout();
  }

  function begin() {
    if (started || disposed) return;
    started = true;
    if (!allowed() || !webglOK()) return;
    loadThree().then(function (three) {
      if (disposed || !allowed()) return;                       // disposed meanwhile, or reduced motion was switched on while loading
      try {
        build(three);
        drawNow();                                              // the first frame must exist …
        if (shaderFailed) throw new Error("shader did not compile");
        stage.classList.add("fx-gl");                           // … before the static dots are hidden: if anything above throws, they stay
        canvas.classList.add("is-on");
        canvas.addEventListener("webglcontextlost", onLost);
        stage.addEventListener("pointermove", onMove, { passive: true });
        stage.addEventListener("pointerdown", onDown, { passive: true });
        window.addEventListener("eissa:themechange", onTheme);
        document.addEventListener("visibilitychange", onVisibility);
        if (window.ResizeObserver) { ro = new ResizeObserver(onLayoutSoon); ro.observe(stage); var art = stage.querySelector(".hero-art"); if (art) ro.observe(art); }
        else window.addEventListener("resize", onLayoutSoon, { passive: true });
        if (window.MutationObserver) { mo = new MutationObserver(onLayoutSoon); mo.observe(d, { attributes: true, attributeFilter: ["dir", "lang"] }); }
        if (window.IntersectionObserver) {
          io = new IntersectionObserver(function (es) {
            visible = es[es.length - 1].isIntersecting;
            if (visible) { redraw(); if (lastAliveUntil > secs()) kick(); } else stop();
          }, { threshold: 0 });
          io.observe(stage);
        }
        scheduleAmbient(true);
      } catch (e) { fail(e); }
    }).catch(function (e) { console.warn("[hero-3d] skipped:", e && e.message ? e.message : e); });
  }

  function whenReady() {
    var go = function () {
      (window.requestIdleCallback || function (f) { return setTimeout(f, 300); })(begin, { timeout: 2500 });
    };
    if (d.classList.contains("fx-intro")) {
      var once = function () { window.removeEventListener("eissa:intro-done", once); go(); };
      window.addEventListener("eissa:intro-done", once);
      setTimeout(function () { window.removeEventListener("eissa:intro-done", once); go(); }, 7000);   // the intro's class can linger if its script never ran
    } else go();
  }
  if (mqReduce) {
    var onMq = function (e) { if (e.matches) dispose(); };
    if (mqReduce.addEventListener) mqReduce.addEventListener("change", onMq); else if (mqReduce.addListener) mqReduce.addListener(onMq);
  }

  window.EissaHero = {                                  // read-only diagnostics (same idea as InkBleed.status())
    status: function () {
      var alive = 0, t = secs();
      if (uniforms) uniforms.uDrops.value.forEach(function (v) { if (t - v.z >= 0 && t - v.z < LIFE) alive++; });
      return { started: started, on: !!renderer && !disposed, disposed: disposed, running: running, visible: visible, frames: frames, drops: alive, points: cols, rows: rows,
               size: [W, H], dpr: dpr, focus: uniforms ? [uniforms.uFocus.value.x, uniforms.uFocus.value.y] : null, color: uniforms ? uniforms.uColor.value.toArray ? uniforms.uColor.value.toArray() : [uniforms.uColor.value.x, uniforms.uColor.value.y, uniforms.uColor.value.z] : null,
               alpha: uniforms ? uniforms.uAlpha.value : null };
    }
  };
  whenReady();
})();
