(function () {
  var L = window.SITE_LINKS || {};

  function get(path) {
    return path.split(".").reduce(function (o, k) { return o ? o[k] : ""; }, L) || "";
  }

  // Fill every [data-link="instagram"], [data-link="mrSweet.apple"], etc.
  document.querySelectorAll("[data-link]").forEach(function (a) {
    var url = get(a.getAttribute("data-link"));
    if (url) {
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener";
    } else {
      a.href = "#";
      a.classList.add("is-pending");
      a.setAttribute("aria-disabled", "true");
      a.title = "Link coming soon";
      a.addEventListener("click", function (e) { e.preventDefault(); });
    }
  });

  // ---------- Song previews with 1-second fade in / fade out ----------
  // Uses the 30-second Apple Music preview for each single (from the Apple
  // links in config.js), played in our own player so the volume can be faded.
  var FADE = 1000; // ms
  var players = [];

  function fmt(t) {
    t = Math.max(0, Math.floor(t || 0));
    return Math.floor(t / 60) + ":" + ("0" + (t % 60)).slice(-2);
  }

  function lookupPreview(appleUrl) {
    return new Promise(function (resolve, reject) {
      var m = appleUrl && appleUrl.match(/\/(\d+)(?:\?|$)/);
      if (!m) { reject(); return; }
      var cb = "mgPreview" + Math.random().toString(36).slice(2);
      var sc = document.createElement("script");
      var timer = setTimeout(function () { cleanup(); reject(); }, 8000);
      function cleanup() { clearTimeout(timer); delete window[cb]; sc.remove(); }
      window[cb] = function (data) {
        cleanup();
        var song = (data.results || []).filter(function (r) { return r.previewUrl; })[0];
        song ? resolve(song.previewUrl) : reject();
      };
      sc.onerror = function () { cleanup(); reject(); };
      sc.src = "https://itunes.apple.com/lookup?id=" + m[1] + "&entity=song&callback=" + cb;
      document.head.appendChild(sc);
    });
  }

  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null;

  function Preview(box) {
    var self = this;
    var btn = box.querySelector(".pv-btn");
    var bar = box.querySelector(".pv-bar");
    var fill = bar.querySelector("i");
    var time = box.querySelector(".pv-time");
    var audio = null, gain = null, urlP = null, fadingOut = false, rafVol = null;

    function setUI(state) { box.setAttribute("data-state", state); btn.setAttribute("aria-label", (state === "playing" ? "Pause" : "Play") + " preview"); }

    // Fade helper: Web Audio gain when available (works on iPhone too),
    // otherwise ramp the element volume.
    function fadeTo(target, ms) {
      if (gain) {
        var now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(target, now + ms / 1000);
      } else if (audio) {
        cancelAnimationFrame(rafVol);
        var from = audio.volume, t0 = performance.now();
        (function step(t) {
          var k = Math.min(1, (t - t0) / ms);
          audio.volume = from + (target - from) * k;
          if (k < 1) rafVol = requestAnimationFrame(step);
        })(t0);
      }
    }

    function build(url, useWebAudio) {
      var a = new Audio();
      a.preload = "auto";
      if (useWebAudio) a.crossOrigin = "anonymous";
      a.src = url;
      a.addEventListener("timeupdate", function () {
        var d = a.duration || 30;
        fill.style.width = (a.currentTime / d * 100) + "%";
        time.textContent = fmt(a.currentTime) + " / " + fmt(d);
        bar.setAttribute("aria-valuenow", Math.floor(a.currentTime));
        // start the fade-out one second before the clip ends
        if (!fadingOut && d - a.currentTime <= FADE / 1000 && !a.paused) {
          fadingOut = true;
          fadeTo(0, Math.max(50, (d - a.currentTime) * 1000));
        }
      });
      a.addEventListener("ended", function () {
        fadingOut = false; a.currentTime = 0; fill.style.width = "0%"; setUI("idle");
      });
      return a;
    }

    function ensureAudio() {
      if (audio) return Promise.resolve();
      if (!urlP) urlP = lookupPreview(get(box.getAttribute("data-preview")));
      return urlP.then(function (url) {
        if (AC) {
          try {
            ctx = ctx || new AC();
            var a = build(url, true);
            return new Promise(function (res) {
              var done = false;
              a.addEventListener("canplay", function () {
                if (done) return; done = true;
                gain = ctx.createGain(); gain.gain.value = 0;
                ctx.createMediaElementSource(a).connect(gain).connect(ctx.destination);
                audio = a; res();
              }, { once: true });
              a.addEventListener("error", function () {
                if (done) return; done = true;
                audio = build(url, false); audio.volume = 0; res(); // fallback without Web Audio
              }, { once: true });
              a.load();
            });
          } catch (e) { /* fall through */ }
        }
        audio = build(url, false); audio.volume = 0;
      });
    }

    self.play = function () {
      players.forEach(function (p) { if (p !== self) p.pause(); });
      setUI("loading");
      ensureAudio().then(function () {
        if (ctx && ctx.state === "suspended") ctx.resume();
        fadingOut = false;
        if (gain) gain.gain.setValueAtTime(0, ctx.currentTime); else audio.volume = 0;
        var pr = audio.play();
        setUI("playing");
        fadeTo(1, FADE);
        if (pr && pr.catch) pr.catch(function () { setUI("idle"); });
      }).catch(function () {
        setUI("error");
        box.querySelector(".pv-label").textContent = "Preview unavailable. Use the buttons above to listen.";
      });
    };

    self.pause = function () {
      if (!audio || audio.paused || box.getAttribute("data-state") !== "playing") return;
      setUI("idle");
      fadeTo(0, FADE);
      var a = audio;
      setTimeout(function () { if (box.getAttribute("data-state") !== "playing") a.pause(); }, FADE);
    };

    btn.addEventListener("click", function () {
      box.getAttribute("data-state") === "playing" ? self.pause() : self.play();
    });

    function seekTo(frac) {
      if (!audio || !audio.duration) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration - 1.2, frac * audio.duration));
      fadingOut = false;
      if (box.getAttribute("data-state") === "playing") fadeTo(1, 250);
    }
    bar.addEventListener("click", function (e) {
      var r = bar.getBoundingClientRect();
      seekTo((e.clientX - r.left) / r.width);
    });
    bar.addEventListener("keydown", function (e) {
      if (!audio || !audio.duration) return;
      if (e.key === "ArrowRight") seekTo((audio.currentTime + 5) / audio.duration);
      if (e.key === "ArrowLeft") seekTo((audio.currentTime - 5) / audio.duration);
    });

    setUI("idle");
    players.push(self);
  }

  document.querySelectorAll("[data-preview]").forEach(function (box) {
    if (!get(box.getAttribute("data-preview"))) { box.remove(); return; }
    new Preview(box);
  });

  // Mobile menu
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.querySelector(".site-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = document.body.classList.toggle("menu-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    nav.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () { document.body.classList.remove("menu-open"); });
    });
  }

  // Header: solid bar once you scroll, slides away while scrolling down,
  // comes back as soon as you scroll up.
  var header = document.querySelector(".site-header");
  var lastY = window.scrollY, ticking = false;
  function onScroll() {
    var y = window.scrollY;
    if (header) {
      header.classList.toggle("scrolled", y > 24);
      if (!document.body.classList.contains("menu-open")) {
        if (y > lastY + 6 && y > 240) header.classList.add("tucked");
        else if (y < lastY - 6 || y < 240) header.classList.remove("tucked");
      }
    }
    lastY = y; ticking = false;
  }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
  onScroll();
  // focus inside the header (keyboard users) always shows it
  if (header) header.addEventListener("focusin", function () { header.classList.remove("tucked"); });

  // ---------- Pull to refresh (phones & tablets) ----------
  // Drag down from the top of the page about halfway down the screen and let
  // go: the Mr. Sweet record spins and the page reloads.
  (function () {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    var ptr = document.createElement("div");
    ptr.className = "ptr";
    ptr.setAttribute("aria-hidden", "true");
    ptr.innerHTML = '<div class="ptr-ring"><div class="ptr-disc"></div></div>';
    document.body.appendChild(ptr);
    var ring = ptr.querySelector(".ptr-ring");
    var startY = null, startX = 0, pull = 0, armed = false, busy = false, vibrated = false;

    function threshold() { return window.innerHeight * 0.45; }
    function render() {
      var t = threshold();
      var p = Math.min(1, pull / t);
      var y = Math.min(pull * 0.42, t * 0.42) ; // follows the finger, with resistance
      ptr.style.transform = "translate(-50%," + (y - 70) + "px) scale(" + (0.6 + 0.4 * p) + ")";
      ptr.style.opacity = Math.min(1, p * 2.2);
      ring.style.setProperty("--p", (p * 360).toFixed(1) + "deg");
      ring.style.setProperty("--spin", (pull * 1.1).toFixed(1) + "deg");
      ptr.classList.toggle("ready", p >= 1);
      if (p >= 1 && !vibrated && navigator.vibrate) { navigator.vibrate(12); vibrated = true; }
      if (p < 1) vibrated = false;
    }
    function reset() {
      ptr.classList.add("settle");
      pull = 0; render();
      setTimeout(function () { ptr.classList.remove("settle"); }, 350);
    }

    document.addEventListener("touchstart", function (e) {
      if (busy || e.touches.length !== 1) return;
      if (window.scrollY > 0 || document.body.classList.contains("menu-open")) return;
      if (e.target.closest("input, textarea, select, .pv-bar, [data-carousel]")) return;
      startY = e.touches[0].clientY; startX = e.touches[0].clientX; armed = false;
    }, { passive: true });

    document.addEventListener("touchmove", function (e) {
      if (startY === null || busy) return;
      var dy = e.touches[0].clientY - startY, dx = e.touches[0].clientX - startX;
      if (!armed) {
        if (dy > 8 && Math.abs(dy) > Math.abs(dx) && window.scrollY <= 0) armed = true;
        else if (dy < -4 || Math.abs(dx) > 12) { startY = null; return; }
        else return;
      }
      if (dy <= 0) { pull = 0; render(); return; }
      e.preventDefault(); // stop the browser's own bounce / refresh
      pull = dy; render();
    }, { passive: false });

    function end() {
      if (startY === null) return;
      startY = null;
      if (!armed) return;
      armed = false;
      if (pull >= threshold()) {
        busy = true;
        ptr.classList.add("settle", "refreshing");
        ptr.style.transform = "translate(-50%, 34px) scale(1)";
        ptr.style.opacity = 1;
        document.body.classList.add("is-refreshing");
        setTimeout(function () { location.reload(); }, 750);
      } else {
        reset();
      }
    }
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", function () { startY = null; armed = false; reset(); });
  })();

  // Home carousel
  var car = document.querySelector("[data-carousel]");
  if (car) {
    var slides = car.querySelectorAll(".slide");
    var dots = document.querySelectorAll("[data-carousel-dots] button");
    var bg = document.querySelectorAll(".hero-bg .bg");
    var i = 0, timer;
    function show(n) {
      i = (n + slides.length) % slides.length;
      slides.forEach(function (s, k) { s.classList.toggle("active", k === i); });
      bg.forEach(function (s, k) { s.classList.toggle("active", k === i); });
      dots.forEach(function (d, k) { d.setAttribute("aria-current", k === i ? "true" : "false"); });
    }
    function start() { stop(); timer = setInterval(function () { show(i + 1); }, 4500); }
    function stop() { if (timer) clearInterval(timer); }
    dots.forEach(function (d, k) { d.addEventListener("click", function () { show(k); start(); }); });
    var prev = document.querySelector("[data-carousel-prev]");
    var next = document.querySelector("[data-carousel-next]");
    if (prev) prev.addEventListener("click", function () { show(i - 1); start(); });
    if (next) next.addEventListener("click", function () { show(i + 1); start(); });
    // swipe
    var x0 = null;
    car.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    car.addEventListener("touchend", function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40) { show(dx < 0 ? i + 1 : i - 1); start(); }
      x0 = null;
    });
    show(0);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) start();
  }

  // Forms (front-end only for now — not connected to email yet)
  document.querySelectorAll("form[data-demo-form]").forEach(function (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var done = form.querySelector(".form-done");
      form.classList.add("sent");
      if (done) { done.hidden = false; done.focus(); }
      form.reset();
    });
  });

  // Reveal on scroll
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll(".reveal").forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll(".reveal").forEach(function (el) { el.classList.add("in"); });
  }

  var y = document.querySelector("[data-year]");
  if (y) y.textContent = new Date().getFullYear();
})();
