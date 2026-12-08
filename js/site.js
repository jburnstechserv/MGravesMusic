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
      a.remove(); // no link yet: hide it until one is added in config.js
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

  // "Now playing" pill: appears at the bottom while a preview plays and its
  // player has been scrolled out of view.
  var NP = (function () {
    var el = document.querySelector(".np");
    var cur = null, curBox = null, visible = true, raf = null, io = null;
    if (!el) return { attach: function () {}, detach: function () {} };
    var title = el.querySelector(".np-title"), fill = el.querySelector(".np-bar i");
    el.querySelector(".np-btn").addEventListener("click", function () { if (cur) cur.pause(); });
    el.querySelector(".np-info").addEventListener("click", function (e) {
      e.preventDefault();
      if (curBox) curBox.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    function update() {
      el.classList.toggle("show", !!cur && !visible);
      if (cur) { fill.style.width = (cur.progress() * 100) + "%"; raf = requestAnimationFrame(update); }
    }
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(function (en) { visible = en[0].isIntersecting; });
    }
    return {
      attach: function (p, box) {
        cur = p; curBox = box; el.hidden = false;
        title.textContent = box.getAttribute("data-title") || "Preview";
        if (io) { io.disconnect(); io.observe(box); } else visible = false;
        cancelAnimationFrame(raf); update();
      },
      detach: function (p) {
        if (cur !== p) return;
        cur = null; curBox = null; cancelAnimationFrame(raf);
        el.classList.remove("show");
      }
    };
  })();

  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null;

  function Preview(box) {
    var self = this;
    var btn = box.querySelector(".pv-btn");
    var bar = box.querySelector(".pv-bar");
    var fill = bar.querySelector("i");
    var time = box.querySelector(".pv-time");
    var audio = null, gain = null, urlP = null, fadingOut = false, rafVol = null;

    function setUI(state) {
      box.setAttribute("data-state", state);
      btn.setAttribute("aria-label", (state === "playing" ? "Pause" : "Play") + " preview");
      if (state === "playing") NP.attach(self, box); else NP.detach(self);
    }
    self.progress = function () { return audio && audio.duration ? audio.currentTime / audio.duration : 0; };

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

  // Home carousel: photos slide on their own; swipe (or drag with a mouse)
  // to go to the next / previous photo, then it carries on rotating.
  var car = document.querySelector("[data-carousel]");
  if (car) {
    var track = car.querySelector(".track");
    var real = Array.prototype.slice.call(track.children);
    var n = real.length;
    var bg = document.querySelectorAll(".hero-bg .bg");
    // copies at both ends make the loop seamless
    var firstClone = real[0].cloneNode(true), lastClone = real[n - 1].cloneNode(true);
    [firstClone, lastClone].forEach(function (c) {
      c.setAttribute("aria-hidden", "true");
      c.querySelectorAll("img").forEach(function (im) { im.alt = ""; });
    });
    track.appendChild(firstClone);
    track.insertBefore(lastClone, real[0]);
    var all = track.children;
    var pos = 1, timer = null, animating = false, safety = null;
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var DUR = 700;

    function mark() {
      var r = (pos - 1 + n) % n;
      for (var k = 0; k < all.length; k++) all[k].classList.toggle("active", k === pos);
      bg.forEach(function (s, k) { s.classList.toggle("active", k === r); });
    }
    function place(offsetPx, animate) {
      track.style.transition = animate ? "transform " + DUR + "ms cubic-bezier(.65,0,.25,1)" : "none";
      track.style.transform = "translate3d(calc(" + (-pos * 100) + "% + " + (offsetPx || 0) + "px),0,0)";
    }
    function settle() {
      animating = false; clearTimeout(safety);
      if (pos === 0) { pos = n; place(0, false); mark(); }
      else if (pos === n + 1) { pos = 1; place(0, false); mark(); }
    }
    function go(to) {
      if (animating) return;
      animating = true;
      pos = to; mark(); place(0, true);
      clearTimeout(safety); safety = setTimeout(settle, DUR + 120); // in case transitionend is missed
    }
    track.addEventListener("transitionend", function (e) { if (e.target === track && animating) settle(); });
    function next() { go(pos + 1); }
    function prev() { go(pos - 1); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    function start() { stop(); if (!reduce) timer = setInterval(next, 4500); }

    // drag / swipe
    var startX = null, startY = 0, dx = 0, dragging = false, t0 = 0, pid = null, moved = false;
    car.addEventListener("pointerdown", function (e) {
      if (animating || (e.pointerType === "mouse" && e.button !== 0)) return;
      startX = e.clientX; startY = e.clientY; dx = 0; dragging = false; moved = false; t0 = Date.now(); pid = e.pointerId;
      stop();
    });
    car.addEventListener("pointermove", function (e) {
      if (startX === null || e.pointerId !== pid) return;
      var mx = e.clientX - startX, my = e.clientY - startY;
      if (!dragging) {
        if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
          dragging = true; moved = true; car.classList.add("dragging");
          try { car.setPointerCapture(pid); } catch (err) {}
        } else if (Math.abs(my) > 10) { startX = null; start(); return; }
        else return;
      }
      dx = mx; place(dx, false);
    });
    function release() {
      if (startX === null) return;
      var w = car.offsetWidth, fast = Math.abs(dx) > 30 && Date.now() - t0 < 300;
      startX = null; car.classList.remove("dragging");
      if (dragging && (Math.abs(dx) > w * 0.2 || fast)) { dx < 0 ? next() : prev(); }
      else if (dragging) { place(0, true); }
      dragging = false; dx = 0;
      start();
    }
    car.addEventListener("pointerup", release);
    car.addEventListener("pointercancel", release);
    car.addEventListener("click", function (e) { if (moved) { e.preventDefault(); moved = false; } }, true);
    car.addEventListener("dragstart", function (e) { e.preventDefault(); });
    car.tabIndex = 0;
    car.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") { next(); start(); }
      if (e.key === "ArrowLeft") { prev(); start(); }
    });
    document.addEventListener("visibilitychange", function () { document.hidden ? stop() : start(); });

    mark(); place(0, false); start();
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

  // Cover art tilts toward the mouse (computers only)
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.querySelectorAll("[data-tilt]").forEach(function (el) {
      var raf2 = null;
      el.addEventListener("mousemove", function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width, yy = (e.clientY - r.top) / r.height;
        cancelAnimationFrame(raf2);
        raf2 = requestAnimationFrame(function () {
          el.style.setProperty("--rx", ((0.5 - yy) * 10).toFixed(2) + "deg");
          el.style.setProperty("--ry", ((x - 0.5) * 12).toFixed(2) + "deg");
          el.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
          el.style.setProperty("--my", (yy * 100).toFixed(1) + "%");
          el.classList.add("tilting");
        });
      });
      el.addEventListener("mouseleave", function () {
        cancelAnimationFrame(raf2);
        el.classList.remove("tilting");
        el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg");
      });
    });
  }

  // Photos fade in as they finish loading instead of popping in
  document.querySelectorAll("main img").forEach(function (img) {
    if (img.complete && img.naturalWidth) return;
    img.classList.add("img-wait");
    function done() { img.classList.add("img-in"); }
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
  });

  // Share button: phone share sheet when available, otherwise copy the link
  var toast = document.querySelector(".toast"), toastT;
  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg; toast.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(function () { toast.classList.remove("show"); }, 2200);
  }
  document.querySelectorAll(".share-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      var url = location.href.split("#")[0];
      var data = { title: document.title, text: "Check out Michael G", url: url };
      if (navigator.share) {
        navigator.share(data).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () { showToast("Link copied"); },
          function () { showToast(url); });
      } else {
        showToast(url);
      }
    });
  });

  var y = document.querySelector("[data-year]");
  if (y) y.textContent = new Date().getFullYear();
})();
