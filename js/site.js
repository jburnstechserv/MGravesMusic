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

  // Spotify players (built from the track links in config.js)
  document.querySelectorAll("[data-spotify-embed]").forEach(function (box) {
    var url = get(box.getAttribute("data-spotify-embed"));
    var m = url && url.match(/open\.spotify\.com\/(track|album|artist|playlist)\/([A-Za-z0-9]+)/);
    if (!m) { box.remove(); return; }
    var f = document.createElement("iframe");
    f.src = "https://open.spotify.com/embed/" + m[1] + "/" + m[2] + "?utm_source=generator&theme=0";
    f.title = box.getAttribute("data-title") || "Spotify player";
    f.loading = "lazy";
    f.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
    box.appendChild(f);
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

  // Header background after scrolling
  var header = document.querySelector(".site-header");
  function onScroll() {
    if (header) header.classList.toggle("scrolled", window.scrollY > 24);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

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
