/*! Eissa Card v5 — ink-bleed theme transition
 *
 * Port of "ink-bleed-theme-changer" (Codemure, MIT) adapted to this static site.
 * What changed compared with the demo:
 *   - plain JS, no GSAP, no bundler (own rAF tween, same easing: power3.out)
 *   - the live page IS the "from" image; only the TARGET theme is captured (html2canvas),
 *     and only a region around the viewport (the page is too long for a whole-document capture)
 *   - the overlay canvas is premultiplied-alpha, so untouched pixels stay transparent
 *   - tiers: ink (WebGL2 + snapshot)  ->  View Transition circle reveal  ->  CSS cross-fade
 *   - the snapshot is sanity-checked (theme + vertical alignment) before it is trusted
 *
 * Public API (window.InkBleed):
 *   toggle({ theme, apply(to), origin })  -> true when the transition was handled here
 *   prewarm()                             -> ask for a fresh snapshot (done automatically; with PREWARM = "intent" only after the
 *                                            visitor reaches for the theme button, or when this is called)
 *   status()                              -> { tier, snapshot, ... }  (for tests / debugging)
 */
(function () {
  "use strict";
  if (window.InkBleed) return;

  var root = document.documentElement;

  /* ---------------------------------------------------------------- tunables */
  var HTML2CANVAS_URL = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
  var DURATION = 1.4;          // seconds for the spread
  var FADE_OUT_MS = 150;       // overlay -> live page
  var CSS_FADE_MS = 450;       // tier 3
  var VT_MS = 650;             // tier 2
  var MAX_SCALE = 1.5;         // snapshot / canvas resolution cap (device px per CSS px)
  var MOBILE_INK = true;       // false = phones use tier 2/3 only
  var PREWARM = "load";        // "load": take the snapshot right after load/intro, so the first click is already ink (downloads html2canvas for every eligible visitor)
                               // "intent": only after the visitor reaches for the theme button (hover / focus / touch) or clicks it; nobody else downloads html2canvas.
                               //           The first switch is then usually the circle reveal and the ones after it are ink.
  var SPREAD = { growth: 0.7, cleanupFrom: 0.45, cleanupReach: 0.4, cleanupPow: 2 };
  var PARAMS = { tendril: 1, noiseScale: 1, softness: 1.4, drift: 1 };
  var RIM = { dark: [0.01, 0.008, 0.006], light: [1.0, 0.994, 0.978] };   // pigment pooled at the frontier
  var BG = { light: "#FAF7F2", dark: "#11100F" };                         // == --bg in index.html
  // Alignment/theme check: a patch of the sticky header must be light in the light theme and dark in the dark theme.
  var SANITY = { selector: ".site-header", x: 6, dy: 40, light: [0.72, 1.01], dark: [-0.01, 0.3] };
  var NOISE_SIZE = 256, NOISE_CELLS = 32;

  /* ------------------------------------------------------------------ helpers */
  var mqReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  var mqCoarse = window.matchMedia("(pointer: coarse)");
  function theme() { return root.classList.contains("dark") ? "dark" : "light"; }
  function other(t) { return t === "dark" ? "light" : "dark"; }
  function reduced() { return mqReduce.matches; }
  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function easeOut3(t) { var u = 1 - t; return 1 - u * u * u; }          // GSAP "power3.out"
  function idle(fn, timeout) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: timeout || 1500 });
    else setTimeout(fn, 1);
  }
  function conn() { return navigator.connection || {}; }
  function lowEnd() { return !!(navigator.deviceMemory && navigator.deviceMemory <= 2) || !!conn().saveData; }
  function renderScale() { return Math.min(window.devicePixelRatio || 1, MAX_SCALE); }
  function farthestCorner(p) {
    var w = root.clientWidth, h = window.innerHeight;
    return Math.max(Math.hypot(p.x, p.y), Math.hypot(w - p.x, p.y), Math.hypot(p.x, h - p.y), Math.hypot(w - p.x, h - p.y)) + 4;
  }
  function originPoint(el) {
    var r = el && el.getBoundingClientRect && el.getBoundingClientRect();
    if (!r || (!r.width && !r.height)) return { x: root.clientWidth / 2, y: window.innerHeight / 2 };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /* ------------------------------------------------------------------ shaders */
  var FULLSCREEN_VERT = "#version 300 es\n" +
    "void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));\n" +
    "  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }\n";

  // Same field as the demo (signed distance f in CSS px, f < 0 = inked); only the compositing differs:
  // output is premultiplied, "from" is the live page underneath, untouched pixels are transparent.
  var INK_FRAG = "#version 300 es\n" +
    "precision highp float;\nprecision highp int;\n" +
    "uniform sampler2D uTo; uniform sampler2D uNoise;\n" +
    "uniform vec2 uToSize; uniform vec4 uToMap;\n" +
    "uniform float uCanvasScale; uniform vec2 uRes; uniform vec2 uCenter;\n" +
    "uniform float uRadius; uniform float uCleanup; uniform float uTime; uniform float uRef;\n" +
    "uniform vec2 uSeed; uniform mat2 uSeedRot;\n" +
    "uniform float uTendril; uniform float uNoiseScale; uniform float uSoftness; uniform float uDrift;\n" +
    "uniform vec3 uRimColor;\n" +
    "out vec4 outColor;\n" +
    "const float A_LOBE = 0.22; const float A_BLOB = 0.20; const float A_SUM = A_LOBE + A_BLOB;\n" +
    "const float TENDRIL_REACH = 0.24; const float FIBRE_PX = 1.8; const float THIN_MAX_PX = 26.0;\n" +
    "const float SPECK_PX = 18.0; const float HAZE_PX = 16.0;\n" +
    "const float INV_CELLS = 1.0 / " + NOISE_CELLS.toFixed(1) + ";\n" +
    "float gnoise(vec2 p){ return textureLod(uNoise, p * INV_CELLS, 0.0).r * 2.0 - 1.0; }\n" +
    "float gnoise2(vec2 p){ return textureLod(uNoise, p * INV_CELLS, 0.0).g * 2.0 - 1.0; }\n" +
    "const mat2 OCT = mat2(0.8, 0.6, -0.6, 0.8) * 2.03;\n" +
    "float fbm3(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ s += a * gnoise(p); p = OCT * p + 17.13; a *= 0.5; } return s / 0.875; }\n" +
    "float fbm4(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * gnoise(p); p = OCT * p + 17.13; a *= 0.5; } return s / 0.9375; }\n" +
    "float fbm5(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * gnoise(p); p = OCT * p + 17.13; a *= 0.5; } return s / 0.96875; }\n" +
    "vec3 sampleDoc(vec2 devPx){\n" +
    "  vec2 texPx = devPx * uToMap.x + uToMap.yz;\n" +
    "  vec2 uv = clamp(texPx, vec2(0.5), uToSize - 0.5) / uToSize;\n" +
    "  return texture(uTo, uv).rgb; }\n" +
    "void main(){\n" +
    "  vec2 devPx = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);\n" +
    "  vec2 css = devPx / uCanvasScale;\n" +
    "  vec2 rel = css - uCenter;\n" +
    "  float d = length(rel);\n" +
    "  float R = uRadius;\n" +
    "  float cleanup = uCleanup;\n" +
    "  float inner = R * (1.0 - A_SUM) + cleanup - FIBRE_PX - THIN_MAX_PX - uSoftness * 2.0;\n" +
    "  float outer = R * (1.0 + A_SUM) * (1.0 + TENDRIL_REACH * uTendril) + cleanup + FIBRE_PX + SPECK_PX + uSoftness * 2.0;\n" +
    "  if (d < inner) { outColor = vec4(sampleDoc(devPx), 1.0); return; }\n" +
    "  if (d > outer) { outColor = vec4(0.0); return; }\n" +
    "  float t = uTime * uDrift;\n" +
    "  vec2 p = rel / uRef;\n" +
    "  vec2 dir = uSeedRot * (rel / max(d, 1e-3));\n" +
    "  float ns = uNoiseScale;\n" +
    "  vec2 q = p * (2.4 * ns) + uSeed;\n" +
    "  vec2 w = vec2(fbm3(q + vec2(0.0, 0.31 * t)), fbm3(q + vec2(5.2, 1.3) - vec2(0.27 * t, 0.0)));\n" +
    "  float blob = fbm5(q + 2.3 * w + vec2(0.12 * t, -0.08 * t));\n" +
    "  vec2 lq = dir * 0.9 + uSeed.yx * 0.37 + vec2(0.06 * t);\n" +
    "  float lobes = gnoise(lq) * 0.75 + gnoise(lq * 2.1 + 9.1) * 0.25;\n" +
    "  float reach = clamp(1.0 + A_LOBE * 1.6 * lobes + A_BLOB * 1.5 * blob, 1.0 - A_SUM, 1.0 + A_SUM);\n" +
    "  float f = d - R * reach;\n" +
    "  float gate = smoothstep(-0.35, 0.4, fbm3(dir * 1.6 + uSeed * 0.61 + 3.7));\n" +
    "  vec2 tq = dir * (2.2 * ns) + (d / uRef) * vec2(2.6, -1.9) * ns + 1.2 * w + uSeed * 1.7 + vec2(0.0, 0.18 * t);\n" +
    "  float n = fbm4(tq);\n" +
    "  float ridgePx = abs(n) * max(d, 24.0) / (4.0 * ns);\n" +
    "  float lenN = gnoise(dir * 3.1 + uSeed * 0.43 + vec2(0.1 * t)) * 0.5 + 0.5;\n" +
    "  float L = uTendril * TENDRIL_REACH * R * gate * (0.35 + 0.65 * lenN);\n" +
    "  float along = clamp(f / max(L, 1.0), 0.0, 1.0);\n" +
    "  float width = clamp(R * 0.022, 1.5, 9.0) * (1.0 - along * along) * gate;\n" +
    "  float ft = max(f - L, ridgePx - width);\n" +
    "  float k = 6.0;\n" +
    "  float hh = clamp(0.5 + 0.5 * (ft - f) / k, 0.0, 1.0);\n" +
    "  f = mix(ft, f, hh) - k * hh * (1.0 - hh);\n" +
    "  vec2 fq = css * 0.34 + uSeed * 13.0;\n" +
    "  float fibre = gnoise2(fq) * 0.65 + gnoise2(OCT * fq + 5.3) * 0.35;\n" +
    "  f += fibre * FIBRE_PX;\n" +
    "  f -= cleanup;\n" +
    "  float soft = max(uSoftness, 0.6);\n" +
    "  float inked = 1.0 - smoothstep(-soft, soft, f);\n" +
    "  float thinW = mix(3.0, THIN_MAX_PX, clamp(blob * 0.8 + 0.3, 0.0, 1.0));\n" +
    "  float density = mix(0.6, 1.0, smoothstep(0.0, thinW, -f));\n" +
    "  float cov = inked * density;\n" +
    "  float hazeW = mix(4.0, HAZE_PX, clamp(0.5 + 0.5 * blob, 0.0, 1.0));\n" +
    "  float haze = (1.0 - smoothstep(0.0, hazeW, f)) * smoothstep(-0.3, 0.6, 0.35 * fibre + w.x);\n" +
    "  cov = max(cov, haze * 0.24 * step(0.0, f));\n" +
    "  float ahead = clamp(f / SPECK_PX, 0.0, 1.0);\n" +
    "  if (f > 0.0 && ahead < 1.0) {\n" +
    "    float sn = gnoise2(css * 0.55 + uSeed * 7.0 + 41.0) * 0.5 + 0.5;\n" +
    "    float th = mix(0.80, 0.96, ahead);\n" +
    "    cov = max(cov, smoothstep(th, th + 0.04, sn) * 0.75 * (1.0 - ahead));\n" +
    "  }\n" +
    "  vec3 to = sampleDoc(devPx);\n" +
    "  float rimX = (f + soft * 1.1) / (soft * 1.4 + 1.2);\n" +
    "  float r = exp(-rimX * rimX) * inked * 0.45;\n" +
    "  // premultiplied: target colour through the mask, then pigment rim; alpha = how much of the live page is hidden\n" +
    "  vec3 C = (1.0 - r) * cov * to + r * uRimColor;\n" +
    "  float A = 1.0 - (1.0 - r) * (1.0 - cov);\n" +
    "  outColor = vec4(C, A);\n" +
    "}\n";

  /* ------------------------------------------------------------ noise texture */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function noiseChannel(rand) {
    var gx = new Float32Array(NOISE_CELLS * NOISE_CELLS), gy = new Float32Array(NOISE_CELLS * NOISE_CELLS);
    for (var i = 0; i < gx.length; i++) { var a = rand() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    var tpc = NOISE_SIZE / NOISE_CELLS, out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    function at(cx, cy) { return ((cy + NOISE_CELLS) % NOISE_CELLS) * NOISE_CELLS + ((cx + NOISE_CELLS) % NOISE_CELLS); }
    for (var y = 0; y < NOISE_SIZE; y++) {
      var py = (y + 0.5) / tpc, cy = Math.floor(py), fy = py - cy, v = fade(fy);
      for (var x = 0; x < NOISE_SIZE; x++) {
        var px = (x + 0.5) / tpc, cx = Math.floor(px), fx = px - cx, u = fade(fx);
        var i00 = at(cx, cy), i10 = at(cx + 1, cy), i01 = at(cx, cy + 1), i11 = at(cx + 1, cy + 1);
        var n00 = gx[i00] * fx + gy[i00] * fy;
        var n10 = gx[i10] * (fx - 1) + gy[i10] * fy;
        var n01 = gx[i01] * fx + gy[i01] * (fy - 1);
        var n11 = gx[i11] * (fx - 1) + gy[i11] * (fy - 1);
        var nx0 = n00 + (n10 - n00) * u, nx1 = n01 + (n11 - n01) * u;
        out[y * NOISE_SIZE + x] = nx0 + (nx1 - nx0) * v;
      }
    }
    for (var k = 0; k < out.length; k++) out[k] = Math.max(-1, Math.min(1, out[k] * 1.45));
    return out;
  }
  function createNoiseTexture(gl) {
    var rand = mulberry32(0x1b1eed);
    var ch = [noiseChannel(rand), noiseChannel(rand), noiseChannel(rand), noiseChannel(rand)];
    var data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
    for (var i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) for (var c = 0; c < 4; c++) data[i * 4 + c] = Math.round((ch[c][i] * 0.5 + 0.5) * 255);
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NOISE_SIZE, NOISE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return tex;
  }

  /* ----------------------------------------------------------------- renderer */
  var R = null;            // { canvas, gl, program, u, vao, noise, tex, texInfo, canvasScale, lost }
  var brokenGL = false;

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      var log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error("shader compile: " + log);
    }
    return s;
  }
  function buildGL(r) {
    var gl = r.gl;
    var vs = compile(gl, gl.VERTEX_SHADER, FULLSCREEN_VERT), fs = compile(gl, gl.FRAGMENT_SHADER, INK_FRAG);
    var p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("program link: " + gl.getProgramInfoLog(p));
    r.program = p; r.u = {};
    ["uTo", "uNoise", "uToSize", "uToMap", "uCanvasScale", "uRes", "uCenter", "uRadius", "uCleanup", "uTime", "uRef",
     "uSeed", "uSeedRot", "uTendril", "uNoiseScale", "uSoftness", "uDrift", "uRimColor"].forEach(function (n) { r.u[n] = gl.getUniformLocation(p, n); });
    r.vao = gl.createVertexArray();
    r.noise = createNoiseTexture(gl);
    r.tex = null; r.texInfo = null;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
  }
  function ensureRenderer() {
    if (R) return R.lost ? null : R;
    if (brokenGL) return null;
    var canvas = document.createElement("canvas");
    canvas.id = "fx-ink";
    canvas.setAttribute("aria-hidden", "true");
    canvas.setAttribute("data-html2canvas-ignore", "true");
    document.body.appendChild(canvas);
    var gl = null;
    try {
      gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "default" });
    } catch (e) { gl = null; }
    if (!gl) { canvas.remove(); brokenGL = true; return null; }
    var r = { canvas: canvas, gl: gl, canvasScale: 1, lost: false, maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
    try { buildGL(r); } catch (e) { console.warn("[ink] WebGL init failed, using fallback:", e && e.message); canvas.remove(); brokenGL = true; return null; }
    canvas.addEventListener("webglcontextlost", function (ev) { ev.preventDefault(); r.lost = true; r.texInfo = null; snap = null; finishNow(); });
    canvas.addEventListener("webglcontextrestored", function () {
      try { r.lost = false; buildGL(r); schedule(0); } catch (e) { brokenGL = true; }
    });
    R = r;
    return R;
  }
  function resizeCanvas(scale) {
    var rect = R.canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width * scale)), h = Math.max(1, Math.round(rect.height * scale));
    if (R.canvas.width !== w) R.canvas.width = w;
    if (R.canvas.height !== h) R.canvas.height = h;
    R.canvasScale = rect.width > 0 ? w / rect.width : scale;
  }
  function uploadSnapshot(s) {
    if (!R || R.lost) return;
    var gl = R.gl;
    if (!R.tex) {
      R.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, R.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, R.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, s.canvas);
    R.texInfo = { width: s.canvas.width, height: s.canvas.height };
    s.canvas.width = s.canvas.height = 0;     // free the CPU copy; the texture is what we keep
    s.canvas = null;
  }
  // Uniform block shared by drawFrame; the snapshot covers document y in [snap.top, snap.top + snap.h].
  function drawFrame(a, progress, t) {
    var gl = R.gl, u = R.u, s = snap;
    var linear = Math.min(1, t / DURATION);
    var ramp = Math.max(0, (linear - SPREAD.cleanupFrom) / (1 - SPREAD.cleanupFrom));
    var cleanup = Math.pow(ramp, SPREAD.cleanupPow) * a.maxDist * SPREAD.cleanupReach + Math.max(0, (linear - 0.97) / 0.03) * a.maxDist;
    var radius = progress * a.maxDist * SPREAD.growth;
    var ratio = s.scale / R.canvasScale;                        // texture px per device px
    var offX = Math.floor((window.pageXOffset || 0) * s.scale + 0.5);
    var offY = Math.floor((window.pageYOffset - s.top) * s.scale + 0.5);   // follows the page if the user scrolls mid-flight
    gl.viewport(0, 0, R.canvas.width, R.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(R.program);
    gl.bindVertexArray(R.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, R.noise);
    gl.uniform1i(u.uTo, 0); gl.uniform1i(u.uNoise, 1);
    gl.uniform2f(u.uToSize, R.texInfo.width, R.texInfo.height);
    gl.uniform4f(u.uToMap, ratio, offX, offY, 0);
    gl.uniform1f(u.uCanvasScale, R.canvasScale);
    gl.uniform2f(u.uRes, R.canvas.width, R.canvas.height);
    gl.uniform2f(u.uCenter, a.origin.x, a.origin.y);
    gl.uniform1f(u.uRadius, radius);
    gl.uniform1f(u.uCleanup, cleanup);
    gl.uniform1f(u.uTime, t);
    gl.uniform1f(u.uRef, Math.max(R.canvas.width, R.canvas.height) / R.canvasScale);
    gl.uniform2f(u.uSeed, a.seed.x, a.seed.y);
    var c = Math.cos(a.seed.angle), sn = Math.sin(a.seed.angle);
    gl.uniformMatrix2fv(u.uSeedRot, false, [c, sn, -sn, c]);
    gl.uniform1f(u.uTendril, PARAMS.tendril);
    gl.uniform1f(u.uNoiseScale, PARAMS.noiseScale);
    gl.uniform1f(u.uSoftness, PARAMS.softness);
    gl.uniform1f(u.uDrift, PARAMS.drift);
    gl.uniform3fv(u.uRimColor, RIM[a.to]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ------------------------------------------------------------ snapshotting */
  var snap = null;          // { theme, top, h, vw, docH, scale, gen, vh }
  var layoutGen = 0;        // bumps whenever something that changes layout/text happens
  var capturing = false, queued = false, failures = 0, h2cPromise = null, scheduleTimer = 0, lastOk = 0;
  var armed = PREWARM !== "intent";   // may we take snapshots yet? (always true in "load" mode)

  function canInk() {
    if (brokenGL || failures >= 2 || reduced() || lowEnd()) return false;
    if (!MOBILE_INK && mqCoarse.matches) return false;
    return true;
  }
  function region() {
    var vw = root.clientWidth, vh = window.innerHeight;
    var docH = Math.max(root.scrollHeight, root.clientHeight);
    var h = Math.min(docH, Math.round(vh * 2));
    var sy = Math.round(window.pageYOffset);
    var top = Math.max(0, Math.min(docH - h, Math.round(sy - vh * 0.5)));
    return { vw: vw, vh: vh, docH: docH, top: top, h: h, sy: sy };
  }
  function snapUsable(to) {
    var s = snap;
    if (!s || !R || R.lost || !R.texInfo || s.theme !== to || s.gen !== layoutGen) return false;
    var r = region();
    if (s.vw !== r.vw || Math.abs(s.docH - r.docH) > 2) return false;
    var sy = window.pageYOffset;
    return sy >= s.top - 1 && sy + r.vh <= s.top + s.h + 1;
  }
  function loadHtml2Canvas() {
    if (window.html2canvas) return Promise.resolve(window.html2canvas);
    if (h2cPromise) return h2cPromise;
    h2cPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      var to = setTimeout(function () { reject(new Error("html2canvas timeout")); }, 12000);
      s.src = HTML2CANVAS_URL; s.async = true; s.crossOrigin = "anonymous";
      s.onload = function () { clearTimeout(to); if (window.html2canvas) resolve(window.html2canvas); else reject(new Error("html2canvas missing")); };
      s.onerror = function () { clearTimeout(to); reject(new Error("html2canvas failed to load")); };
      document.head.appendChild(s);
    });
    h2cPromise.catch(function () { h2cPromise = null; });
    return h2cPromise;
  }
  function ignoreEl(el) {
    var id = el.id;
    return id === "fx-ink" || id === "fx-intro" || id === "cursor" || id === "toast" || (el.classList && (el.classList.contains("fx-hero-canvas") || el.classList.contains("custom-cursor")));
  }
  // Site adapter: make the cloned document look like the TARGET theme, as setTheme() would.
  function prepareClone(doc, to) {
    var st = doc.createElement("style");
    st.textContent = "*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}";
    doc.head.appendChild(st);
    doc.documentElement.classList.toggle("dark", to === "dark");
    doc.documentElement.classList.remove("fx-intro", "fx-ink-run", "fx-no-trans");
    try {
      var btn = doc.getElementById("theme-toggle");
      if (btn) btn.textContent = to === "dark" ? "☼" : "◐";      // same glyphs as setTheme()
      bakeHeroFilter(doc);
    } catch (e) { /* cosmetic only */ }
    try { untrackArabic(doc); } catch (e) { /* cosmetic only */ }
    try { liftInlineBoxes(doc); } catch (e) { /* cosmetic only */ }
  }
  // html2canvas 1.4.x paints every block-level box of a stacking context before any inline-level box. A pill that is an
  // inline-flex / inline-block container with its own background and block-level children (flex items are block-level) is
  // therefore painted children first and background last, and comes out EMPTY in the snapshot (the "FRONTEND DEVELOPER" badge
  // did). A positioned box is painted as a unit (own background first, then its children), and `position: relative` without
  // offsets moves nothing, so the CLONE gets it on such containers. Left alone: containers that are positioned already, have a
  // z-index, or hold a positioned descendant (that could change what the descendant is positioned against).
  var PILL = /^inline-(flex|block|grid|table)$/, INLINE_LEVEL = /^(inline|none|contents)/;
  function liftInlineBoxes(doc) {
    var win = doc.defaultView, all, i, j, el, cs, kids, block, clean, k;
    if (!win || !win.getComputedStyle || !doc.body) return;
    all = doc.body.querySelectorAll("*");
    for (i = 0; i < all.length; i++) {
      el = all[i];
      if (!el.firstElementChild) continue;
      cs = win.getComputedStyle(el);
      if (!PILL.test(cs.display) || cs.position !== "static" || cs.zIndex !== "auto") continue;
      kids = el.querySelectorAll("*"); block = false; clean = true;
      for (j = 0; j < kids.length && clean; j++) {
        k = win.getComputedStyle(kids[j]);
        if (k.position !== "static") clean = false;
        else if (!INLINE_LEVEL.test(k.display)) block = true;
      }
      if (block && clean) el.style.setProperty("position", "relative");
    }
  }
  // html2canvas 1.4.x paints text that has a non-zero letter-spacing one character at a time, which un-joins Arabic letters
  // (and the page tracks its Arabic kickers/headings). Zero the tracking on Arabic-bearing elements in the CLONE only, so the
  // snapshot keeps the joined glyphs. Measured on this page: no element or document height changes at 768-1440 px, widths of a
  // few short labels move by <= ~10 px, for the ~1.4 s the snapshot is on screen. Latin text is left exactly as it is.
  var ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
  function untrackArabic(doc) {
    var tw = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */), n, p;
    while ((n = tw.nextNode())) {
      p = n.parentElement;
      if (p && ARABIC.test(n.data) && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName)) p.style.setProperty("letter-spacing", "0", "important");
    }
  }
  // html2canvas ignores CSS `filter`; the hero portrait is grayscale on the live page, so bake that into a canvas.
  function bakeHeroFilter(doc) {
    var live = document.querySelector(".hero-portrait-img"), img = doc.querySelector(".hero-portrait-img");
    if (!live || !img || !live.complete || !live.naturalWidth) return;
    var box = live.getBoundingClientRect();
    if (!box.width || !box.height) return;
    var c = doc.createElement("canvas"), k = Math.min(2, (window.devicePixelRatio || 1));
    c.width = Math.round(box.width * k); c.height = Math.round(box.height * k);
    var x = c.getContext("2d");
    if (!("filter" in x)) return;                                             // old Safari: keep colour, harmless
    // emulate object-fit: cover; object-position: center top
    var ir = live.naturalWidth / live.naturalHeight, br = box.width / box.height, sw, sh;
    if (ir > br) { sh = live.naturalHeight; sw = sh * br; } else { sw = live.naturalWidth; sh = sw / br; }
    var sx = (live.naturalWidth - sw) / 2, sy = 0;
    x.filter = "grayscale(1) contrast(1.05) brightness(0.95)";
    x.drawImage(live, sx, sy, sw, sh, 0, 0, c.width, c.height);
    c.className = img.className; c.style.cssText = img.style.cssText;
    c.style.objectFit = "fill"; c.style.filter = "none";
    img.parentNode.replaceChild(c, img);
    var pic = c.parentNode;
    if (pic && pic.tagName === "PICTURE") { pic.parentNode.replaceChild(c, pic); }
  }
  // Sample a small patch of the snapshot where the sticky header should be; verifies theme AND vertical alignment.
  function plausible(canvas, to, r) {
    if (!canvas || !canvas.width || !canvas.height) return false;
    var scale = canvas.width / r.vw;
    if (Math.abs(canvas.height - r.h * scale) > 3) return false;
    var hdr = document.querySelector(SANITY.selector);
    if (!hdr) return true;
    var rect = hdr.getBoundingClientRect();
    var y = (rect.top + r.sy - r.top + SANITY.dy) * scale, x = SANITY.x * scale;
    if (y < 0 || y > canvas.height - 6) return true;                          // header not inside the region: cannot judge
    var probe = document.createElement("canvas"); probe.width = 6; probe.height = 6;
    var pc = probe.getContext("2d", { willReadFrequently: true });
    pc.drawImage(canvas, Math.max(0, x - 3), Math.max(0, y - 3), 6, 6, 0, 0, 6, 6);
    var d = pc.getImageData(0, 0, 6, 6).data, sum = 0, al = 0, n = 0;
    for (var i = 0; i < d.length; i += 4) { sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; al += d[i + 3] / 255; n++; }
    var lum = sum / n, rng = SANITY[to];
    return al / n > 0.9 && lum >= rng[0] && lum <= rng[1];
  }
  function captureTarget() {
    var to = other(theme()), r = region(), gen = layoutGen;
    var maxTex = (R && R.maxTex) || 4096;
    var scale = Math.min(renderScale(), maxTex / r.vw, maxTex / r.h);
    return loadHtml2Canvas().then(function (h2c) {
      return h2c(document.body, {
        scale: scale, backgroundColor: BG[to], x: 0, y: r.top, width: r.vw, height: r.h,
        windowWidth: r.vw, windowHeight: r.vh, logging: false, useCORS: true,
        ignoreElements: ignoreEl, onclone: function (doc) { prepareClone(doc, to); }
      });
    }).then(function (canvas) {
      if (to !== other(theme()) || gen !== layoutGen) return "stale";
      if (!plausible(canvas, to, r)) throw new Error("snapshot failed the sanity check");
      return { canvas: canvas, theme: to, scale: canvas.width / r.vw, top: r.top, h: r.h, vw: r.vw, docH: r.docH, vh: r.vh, gen: gen };
    });
  }
  function schedule(delay) {
    clearTimeout(scheduleTimer);
    scheduleTimer = setTimeout(run, delay);
  }
  function run() {
    if (!canInk() || !armed) return;
    if (document.hidden || active || introRunning() || root.classList.contains("fx-theme-fade")) { schedule(900); return; }
    var to = other(theme());
    if (R && snapUsable(to)) return;
    if (capturing) { queued = true; return; }
    capturing = true;
    idle(function () {
      if (!ensureRenderer()) { capturing = false; return; }
      captureTarget().then(function (s) {
        if (s === "stale") { queued = true; return; }
        uploadSnapshot(s); snap = s; failures = 0; lastOk = Date.now();
      }).catch(function (e) {
        failures++;
        console.warn("[ink] snapshot unavailable (" + failures + "/2):", e && e.message);
      }).then(function () {
        capturing = false;
        if (queued) { queued = false; schedule(400); }
      });
    }, 1500);
  }

  /* ---------------------------------------------------------- transitions */
  var active = null, fadeTimer = 0, cfTimer = 0;

  function flip(a) {
    root.classList.add("fx-no-trans");              // no CSS transitions while the live page flips under the overlay
    try { a.apply(a.to); } catch (e) { console.error(e); }
    void root.offsetHeight;                          // flush styles now
    a.flipped = true;
  }
  function startInk(to, apply, origin) {
    resizeCanvas(renderScale());
    var a = { to: to, apply: apply, origin: origin, maxDist: farthestCorner(origin),
              seed: { x: rnd(-32, 32), y: rnd(-32, 32), angle: rnd(0, Math.PI * 2) }, t0: performance.now(), flipped: false, raf: 0 };
    active = a;
    root.classList.add("fx-ink-run");
    R.canvas.style.transition = "none"; R.canvas.style.opacity = "1";
    R.canvas.classList.add("is-active");
    try { drawFrame(a, 0, 0); } catch (e) { console.warn("[ink] draw failed:", e); finishNow(); crossFade(to, apply); return; }
    a.raf = requestAnimationFrame(tick);
  }
  function tick(now) {
    var a = active;
    if (!a) return;
    var t = Math.max(0, (now - a.t0) / 1000), linear = Math.min(1, t / DURATION);
    try { drawFrame(a, easeOut3(linear), t); } catch (e) { console.warn("[ink] draw failed:", e); finishNow(); return; }
    if (linear < 1) { a.raf = requestAnimationFrame(tick); return; }
    flip(a);                                         // overlay is opaque here, so the flip is invisible
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (active !== a) return;
      R.canvas.style.transition = "opacity " + FADE_OUT_MS + "ms linear";
      R.canvas.style.opacity = "0";
      fadeTimer = setTimeout(function () { if (active === a) endInk(); }, FADE_OUT_MS + 40);
    }); });
  }
  function endInk() {
    R.canvas.classList.remove("is-active");
    R.canvas.style.transition = "none";
    root.classList.remove("fx-ink-run", "fx-no-trans");
    active = null;
    snap = null;                                     // the "other" theme changed: capture the new target next
    schedule(500);
  }
  function finishNow() {
    var a = active;
    if (!a) return;
    cancelAnimationFrame(a.raf); clearTimeout(fadeTimer);
    if (!a.flipped) flip(a);
    if (R) { R.canvas.style.transition = "none"; R.canvas.style.opacity = "0"; R.canvas.classList.remove("is-active"); }
    root.classList.remove("fx-ink-run");
    active = null; snap = null;
    requestAnimationFrame(function () { root.classList.remove("fx-no-trans"); });
    schedule(500);
  }
  function crossFade(to, apply) {
    root.classList.add("fx-theme-fade");
    try { apply(to); } catch (e) { console.error(e); }
    clearTimeout(cfTimer);
    cfTimer = setTimeout(function () { root.classList.remove("fx-theme-fade"); schedule(300); }, CSS_FADE_MS + 60);
  }
  function canVT() { return typeof document.startViewTransition === "function"; }
  function viewTransition(to, apply, origin) {
    var x = origin.x, y = origin.y, rad = farthestCorner(origin), vt;
    root.classList.add("fx-no-trans");
    function cleanup() { root.classList.remove("fx-no-trans"); schedule(300); }
    try { vt = document.startViewTransition(function () { apply(to); }); }
    catch (e) { root.classList.remove("fx-no-trans"); crossFade(to, apply); return; }
    vt.ready.then(function () {
      root.animate(
        { clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + rad + "px at " + x + "px " + y + "px)"] },
        { duration: VT_MS, easing: "cubic-bezier(.22,1,.36,1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(function () {});
    vt.finished.then(cleanup, cleanup);
  }

  /* ------------------------------------------------------------------- API */
  function toggle(opts) {
    opts = opts || {};
    var apply = opts.apply;
    if (typeof apply !== "function") return false;
    if (active) {                                    // second click while the ink is still moving: settle, then go back
      var pending = active.to;
      finishNow();
      crossFade(other(pending), apply);
      return true;
    }
    var to = other(opts.theme || theme());
    if (reduced()) { apply(to); return true; }
    var origin = originPoint(opts.origin);
    if (canInk() && R && snapUsable(to)) { startInk(to, apply, origin); return true; }
    armed = true; schedule(0);                       // make the NEXT toggle ink
    if (canVT()) { viewTransition(to, apply, origin); return true; }
    crossFade(to, apply);
    return true;
  }
  function status() {
    return { tier: active ? "ink" : (canInk() && R && snap ? "ink-ready" : (canVT() ? "view-transition" : "css")),
             webgl: !!R && !R.lost, broken: brokenGL, failures: failures, snapshot: snap ? { theme: snap.theme, top: snap.top, h: snap.h, scale: snap.scale } : null,
             capturing: capturing, running: !!active, armed: armed, prewarm: PREWARM };
  }

  /* ---------------------------------------------------- invalidation + boot */
  function bump(delay) { layoutGen++; schedule(delay); }
  var scrollTimer = 0;
  window.addEventListener("scroll", function () {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () { var to = other(theme()); if (!(R && snapUsable(to))) schedule(0); }, mqCoarse.matches ? 1200 : 600);
  }, { passive: true });
  window.addEventListener("resize", function () { bump(350); }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(function () { bump(500); }).observe(document.body);
  new MutationObserver(function () { bump(150); }).observe(root, { attributes: true, attributeFilter: ["lang", "dir"] });
  window.addEventListener("eissa:themechange", function () { schedule(400); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) schedule(300); });
  if (mqReduce.addEventListener) mqReduce.addEventListener("change", function () { schedule(0); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { bump(0); });

  function bindIntent() {
    var btn = document.getElementById("theme-toggle");
    if (!btn) return;
    ["pointerenter", "focus", "touchstart"].forEach(function (ev) { btn.addEventListener(ev, function () { armed = true; schedule(0); }, { passive: true }); });
  }
  // The intro (assets/fx/preloader.js) always ends within ~6 s. If its class is still there after that, the script never ran: ignore it.
  var INTRO_MAX_MS = 7000;
  function introRunning() { return root.classList.contains("fx-intro") && performance.now() < INTRO_MAX_MS; }
  function boot() {
    bindIntent();
    if (introRunning()) {
      window.addEventListener("eissa:intro-done", function () { schedule(300); }, { once: true });
      setTimeout(function () { schedule(0); }, Math.max(0, INTRO_MAX_MS - performance.now()) + 50);
    } else schedule(1200);
  }
  if (document.readyState === "complete") boot(); else window.addEventListener("load", boot, { once: true });

  window.InkBleed = { toggle: toggle, prewarm: function () { armed = true; schedule(0); }, status: status };
})();
