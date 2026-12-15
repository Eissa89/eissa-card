/* world.js — "The Red Stillness" scroll-world page.

   Wires the vendored scroll-world engine (scrub-engine.js, left untouched) to this site:
   Arabic / English copy, the site's language setting, the dark cinematic theme (world.css)
   and a way back to the portfolio.

   VIDEO: each scene plays a scroll-scrubbed clip (assets/vid/), with the first frame of the
   clip as its poster. Phones get the middle strip of the same frames (the -m files). The clips
   are rendered by tools/world-clips/ and can be swapped for other footage with the same file
   names; the slots are in section 1 below. A scene without a clip falls back to a still that
   slowly pushes in and dissolves into the next.

   The chapter copy is copied from the main page's own rs.* strings (index.html). If you
   reword them there, update COPY here too (section 2).
*/
(function () {
  "use strict";

  /* ======================================================================
     1. VIDEO SLOTS — the clips the page plays; edit here to swap in other footage
     ----------------------------------------------------------------------
     Scenes, in order: intro, s1 … s6 (the six chapters of the case study).
     Paths are relative to this /world/ folder. A scene left out stays a still;
     with everything empty the page is stills-only and downloads no video.

       CLIPS            one scroll-scrubbed clip per scene (desktop encode)
       CLIPS_MOBILE     optional lighter phone encode per scene (720 x 1284, short GOP)
       STILLS_MOBILE    optional portrait poster per scene for phones
       CONNECTORS       optional fly-through clips BETWEEN scenes — 6 slots:
                        intro→s1, s1→s2, s2→s3, s3→s4, s4→s5, s5→s6
                        (null / missing = the two scenes simply dissolve)
       CONNECTORS_MOBILE  lighter phone versions, same slots
     ====================================================================== */
  var CLIPS = {
    intro: "assets/vid/intro.mp4",
    s1: "assets/vid/s1.mp4",
    s2: "assets/vid/s2.mp4",
    s3: "assets/vid/s3.mp4",
    s4: "assets/vid/s4.mp4",
    s5: "assets/vid/s5.mp4",
    s6: "assets/vid/s6.mp4"
  };
  // Phones: the middle strip of the same frames, so the subject stays centred and no second
  // set of clips had to be made.
  var CLIPS_MOBILE = {
    intro: "assets/vid/intro-m.mp4",
    s1: "assets/vid/s1-m.mp4",
    s2: "assets/vid/s2-m.mp4",
    s3: "assets/vid/s3-m.mp4",
    s4: "assets/vid/s4-m.mp4",
    s5: "assets/vid/s5-m.mp4",
    s6: "assets/vid/s6-m.mp4"
  };
  var STILLS_MOBILE = {
    intro: "assets/scene-0-m.webp",
    s1: "assets/scene-1-m.webp",
    s2: "assets/scene-2-m.webp",
    s3: "assets/scene-3-m.webp",
    s4: "assets/scene-4-m.webp",
    s5: "assets/scene-5-m.webp",
    s6: "assets/scene-6-m.webp"
  };
  var CONNECTORS = [];
  var CONNECTORS_MOBILE = [];

  // Arabic puts the text on the right, so the art is flipped to keep the subject on the opposite
  // side. Turn off if the footage you swap in already has the subject where you want it.
  var MIRROR_IN_RTL = true;

  /* The scenes: art + accent + pacing. `scroll` = viewport-heights of scrolling for that scene
     (default 1.3); `linger` 0..1 makes the camera settle mid-scene where the text peaks. */
  var SCENES = [
    { id: "intro", still: "assets/scene-0.webp", accent: "#E26D43", scroll: 1.0 },
    { id: "s1", still: "assets/scene-1.webp", accent: "#E26D43" },
    { id: "s2", still: "assets/scene-2.webp", accent: "#C8A261" },
    { id: "s3", still: "assets/scene-3.webp", accent: "#E26D43" },
    { id: "s4", still: "assets/scene-4.webp", accent: "#E26D43", scroll: 1.7, linger: 0.45 },
    { id: "s5", still: "assets/scene-5.webp", accent: "#C8A261" },
    { id: "s6", still: "assets/scene-6.webp", accent: "#E26D43", scroll: 1.2 }
  ];

  var TAGS = ["HTML", "CSS", "JavaScript", "PWA", "Performance", "Testing"];
  var GITHUB = "https://github.com/Eissa89/THE-RED-STILLNESS";
  var BACK_TO_SITE = "../";
  var BACK_TO_CASE_STUDY = "../#red-stillness";
  var Y_KEY = "eissa_world_y";   // scroll position carried across a language switch

  /* ======================================================================
     2. COPY — generated from the main page's rs.* strings
     ====================================================================== */
  var COPY = {
    "ar": {
      "intro": {
        "label": "المقدمة",
        "eyebrow": "دراسة حالة رئيسية — ٠١",
        "title": "الهدوء القرمزي",
        "body": "تناقض الهدوء القرمزي: الحرب والدم والتضحية مقابل الحرية والعدل. واجهة انضباط ذاتي تحتوي على 33 استراتيجية مبوبة، حفظ التقدم محلياً، ودعم أوفلاين كـ PWA.",
        "tagline": "Dangerous Calm Before A Storm"
      },
      "chapters": [
        {
          "label": "الفكرة",
          "eyebrow": "الفكرة",
          "title": "الفكرة والجو البصري",
          "body": "صناعة جو درامي يعبر عن الهدوء القاتل الذي يسبق العاصفة، بتباين بصري بين الحرب والحرية."
        },
        {
          "label": "الاتجاه الأول",
          "eyebrow": "الاتجاه الأول",
          "title": "المسار البصري الثقيل",
          "body": "بدء تنفيذ اتجاه بصري مكثف وتأثيرات سينمائية ثقيلة لبناء الشعور بالغموض والخوف."
        },
        {
          "label": "ما الذي فشل",
          "eyebrow": "ما الذي فشل",
          "title": "أين كانت الفجوة؟",
          "body": "التصميم الثقيل استهلك وقتاً طويلاً، زاد تكلفة الأداء، ولم يصل للمستوى المطلوب المرجو منه."
        },
        {
          "label": "القرار",
          "eyebrow": "القرار",
          "title": "القرار الحاسم",
          "body": "التخلي الكامل عن الجو البصري المعقد لصالح التبسيط، السرعة، وزيادة جودة المحتوى."
        },
        {
          "label": "ما تم الإبقاء عليه",
          "eyebrow": "ما تم الإبقاء عليه",
          "title": "ما تم الاحتفاظ به",
          "body": "واجهة انسيابية سريعة، 33 استراتيجية مبوبة، حفظ تقدم أوفلاين وتصميم متجاوب تماماً."
        },
        {
          "label": "النتيجة",
          "eyebrow": "النتيجة",
          "title": "النتيجة النهائية",
          "body": "تجربة مستخدم أسرع، استجابة عالية بدون احتكاك، وتطبيق PWA متماسك يضع الفكرة والمحتوى أولاً."
        }
      ]
    },
    "en": {
      "intro": {
        "label": "Intro",
        "eyebrow": "FLAGSHIP CASE STUDY — 01",
        "title": "THE RED STILLNESS",
        "body": "The crimson contrast: war, blood, and sacrifice vs. freedom and justice. A self-discipline interface featuring 33 categorized strategies, LocalStorage persistence, and PWA offline capability.",
        "tagline": "Dangerous Calm Before A Storm"
      },
      "chapters": [
        {
          "label": "The Idea",
          "eyebrow": "The Idea",
          "title": "Idea & Visual Concept",
          "body": "Creating a dramatic atmosphere communicating the dangerous calm before a storm, contrasting war with freedom."
        },
        {
          "label": "The Direction",
          "eyebrow": "The Direction",
          "title": "Heavy Visual Direction",
          "body": "Initiating an intensive visual direction with cinematic effects to evoke mystery and tension."
        },
        {
          "label": "What Failed",
          "eyebrow": "What Failed",
          "title": "Where Was The Gap?",
          "body": "The heavy styling demanded excessive build time, added performance overhead, and failed to hit the intended target level."
        },
        {
          "label": "The Decision",
          "eyebrow": "The Decision",
          "title": "The Pivotal Decision",
          "body": "Completely abandoning the heavy visual direction in favor of radical simplification, speed, and richer content."
        },
        {
          "label": "What Remained",
          "eyebrow": "What Remained",
          "title": "What Earned Its Place",
          "body": "Streamlined interface, 33 categorized strategies, offline LocalStorage state, and full responsive accessibility."
        },
        {
          "label": "The Result",
          "eyebrow": "The Result",
          "title": "The Outcome",
          "body": "Faster user performance, friction-free interaction, and a reliable PWA putting content and user purpose first."
        }
      ]
    }
  };

  var UI = {
    ar: {
      title: "الهدوء القرمزي — EISSA / STUDIO",
      brand: "EISSA / STUDIO",
      back: "العودة للموقع",
      hint: "مرّر للأسفل",
      caseStudy: "العودة إلى دراسة الحالة",
      routeLabel: "مشاهد القصة",
      switchLabel: "Switch to English"
    },
    en: {
      title: "The Red Stillness — EISSA / STUDIO",
      brand: "EISSA / STUDIO",
      back: "Back to site",
      hint: "scroll to enter",
      caseStudy: "Back to the case study",
      routeLabel: "Story scenes",
      switchLabel: "التبديل إلى العربية"
    }
  };

  /* ====================================================================== */

  function lean() {
    // Save-Data or a 2g link: keep the stills, skip every video download.
    var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || "")));
  }

  function digits(lang) {
    var nf = null;
    try {
      nf = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en", { minimumIntegerDigits: 2, useGrouping: false });
    } catch (e) { /* plain digits below */ }
    return function (n) { return nf ? nf.format(n) : (n < 10 ? "0" : "") + n; };
  }

  function showFallback() {
    var fb = document.getElementById("world-fallback");
    if (fb) fb.hidden = false;
    document.documentElement.classList.add("world-failed");
  }

  // The vendored engine's own stylesheet needs @layer and color-mix() (Chrome 111+, Safari 16.2+, Firefox 113+). Everything else
  // it and world.css use (dvh, individual transform properties) is older than color-mix, so this one test covers all of it.
  // On anything older the page would render half-styled: go straight to the plain fallback and download no video.
  function engineSupported() {
    try { return !!(window.CSS && CSS.supports && CSS.supports("background", "color-mix(in srgb, red 50%, blue)")); }
    catch (e) { return true; }   // cannot tell: let the engine try
  }

  function switchLang(next) {
    var stored = false;
    try { localStorage.setItem("site_lang", next); stored = localStorage.getItem("site_lang") === next; } catch (e) { /* private mode */ }
    try { sessionStorage.setItem(Y_KEY, String(Math.round(window.pageYOffset))); } catch (e) { /* ignore */ }
    var u = new URL(location.href);
    if (stored) u.searchParams.delete("lang"); else u.searchParams.set("lang", next);   // no storage: carry it in the URL
    location.replace(u.href);
  }

  function restoreScroll() {
    var raw = null;
    try { raw = sessionStorage.getItem(Y_KEY); sessionStorage.removeItem(Y_KEY); } catch (e) { /* ignore */ }
    var y = raw == null ? NaN : parseInt(raw, 10);
    if (isFinite(y) && y > 0) window.scrollTo(0, y);
  }

  function langButton(lang, U) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "world-lang";
    b.lang = lang === "ar" ? "en" : "ar";
    b.textContent = lang === "ar" ? "EN" : "ع";
    b.setAttribute("aria-label", U.switchLabel);
    b.addEventListener("click", function () { switchLang(lang === "ar" ? "en" : "ar"); });
    return b;
  }

  function decorate(host, lang, U, T, mirrored) {
    host.classList.add("world");
    if (mirrored) host.classList.add("world-mirror");

    // Counters: the title card shows the tagline, chapters show "01 / 06" ("٠١ من ٠٦" in Arabic, where a
    // slash between two numbers would be reordered by the bidi algorithm).
    var fmt = digits(lang), nums = host.querySelectorAll(".sw-copy__num"), chapters = nums.length - 1, i;
    var of = lang === "ar" ? " من " : " / ";
    for (i = 0; i < nums.length; i++) nums[i].textContent = i === 0 ? T.intro.tagline : fmt(i) + of + fmt(chapters);

    // Links that leave the site open in a new tab.
    var links = host.querySelectorAll('a[href^="http"]');
    for (i = 0; i < links.length; i++) { links[i].target = "_blank"; links[i].rel = "noopener noreferrer"; }

    // Decorative layers are not content.
    var deco = host.querySelectorAll(".sw-sky, .sw-stage, .sw-scrollbar, .sw-hint");
    for (i = 0; i < deco.length; i++) deco[i].setAttribute("aria-hidden", "true");

    // Scene navigation: name it and keep aria-current in step with the engine's is-active class.
    var route = host.querySelector(".sw-route"), nav = host.querySelector(".sw-nav");
    if (route) { route.setAttribute("role", "navigation"); route.setAttribute("aria-label", U.routeLabel); }
    if (nav) nav.setAttribute("aria-label", U.routeLabel);
    var items = host.querySelectorAll(".sw-route__dot, .sw-nav__item");
    function syncCurrent() {
      for (var k = 0; k < items.length; k++) {
        if (items[k].classList.contains("is-active")) items[k].setAttribute("aria-current", "step");
        else items[k].removeAttribute("aria-current");
      }
    }
    if (window.MutationObserver) {
      var mo = new MutationObserver(syncCurrent);
      if (route) mo.observe(route, { attributes: true, attributeFilter: ["class"], subtree: true });
      if (nav) mo.observe(nav, { attributes: true, attributeFilter: ["class"], subtree: true });
    }
    syncCurrent();

    // Top-right actions: back to the site + language switch.
    var top = host.querySelector(".sw-topbar"), cta = host.querySelector(".sw-topcta");
    if (top && cta) {
      var wrap = document.createElement("div");
      wrap.className = "world-actions";
      top.insertBefore(wrap, cta);
      wrap.appendChild(cta);
      wrap.appendChild(langButton(lang, U));
    }
  }

  function boot() {
    var root = document.documentElement;
    var lang = root.lang === "en" ? "en" : "ar";
    var T = COPY[lang], U = UI[lang];
    var host = document.getElementById("world");
    document.title = U.title;

    if (!host || typeof window.mountScrollWorld !== "function") {
      console.warn("[world] scroll-world engine is missing; showing the fallback");
      showFallback();
      return;
    }
    if (!engineSupported()) {
      console.info("[world] this browser is too old for the scroll-world engine; showing the fallback");
      showFallback();
      return;
    }

    var saver = lean();
    var last = SCENES.length - 1;
    var sections = SCENES.map(function (sc, i) {
      var c = i === 0 ? T.intro : T.chapters[i - 1];
      var s = { id: sc.id, label: c.label, still: sc.still, accent: sc.accent, eyebrow: c.eyebrow, title: c.title, body: c.body };
      if (STILLS_MOBILE[sc.id]) s.stillMobile = STILLS_MOBILE[sc.id];
      if (!saver && CLIPS[sc.id]) s.clip = CLIPS[sc.id];
      if (!saver && CLIPS_MOBILE[sc.id]) s.clipMobile = CLIPS_MOBILE[sc.id];
      if (sc.scroll) s.scroll = sc.scroll;
      if (sc.linger) s.linger = sc.linger;
      if (i === 0) s.tags = TAGS;
      if (i === last) {
        s.cta = {
          primary: { label: U.caseStudy, href: BACK_TO_CASE_STUDY },
          secondary: { label: "GitHub ↗", href: GITHUB }
        };
      }
      return s;
    });

    var mirrored = lang === "ar" && MIRROR_IN_RTL;
    try {
      window.mountScrollWorld(host, {
        brand: { name: U.brand, href: BACK_TO_SITE },
        cta: { label: U.back, href: BACK_TO_SITE },
        hint: U.hint,
        nav: true,
        atmosphere: false,   // the dark theme paints its own backdrop
        diveScroll: 1.3,
        connScroll: 0.9,
        crossfade: 0.08,
        sections: sections,
        connectors: saver ? [] : CONNECTORS,
        connectorsMobile: saver ? [] : CONNECTORS_MOBILE
      });
      decorate(host, lang, U, T, mirrored);
    } catch (e) {
      console.warn("[world] could not start:", e && e.message ? e.message : e);
      host.textContent = "";
      showFallback();
      return;
    }

    restoreScroll();

    window.EissaWorld = {
      status: function () {
        var clips = 0, k;
        for (k = 0; k < SCENES.length; k++) if (!saver && CLIPS[SCENES[k].id]) clips++;
        var conns = 0;
        for (k = 0; k < CONNECTORS.length; k++) if (!saver && CONNECTORS[k]) conns++;
        return { lang: lang, scenes: SCENES.length, clips: clips, connectors: conns, saver: saver, mirrored: mirrored };
      }
    };
  }

  boot();
})();
