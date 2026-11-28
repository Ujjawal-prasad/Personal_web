(() => {
  "use strict";

  const root = document.documentElement;
  root.classList.add("js");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- theme toggle ---------- */
  const themeBtn = document.querySelector(".theme-btn");
  // Dark is the default; only an explicit "light" choice switches it.
  const currentTheme = () => (root.getAttribute("data-theme") === "light" ? "light" : "dark");
  const syncThemeButton = () => {
    if (!themeBtn) return;
    const isDark = currentTheme() === "dark";
    themeBtn.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
  };
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("theme", next);
      } catch (e) {
        /* storage unavailable: theme still applies for this visit */
      }
      syncThemeButton();
    });
    syncThemeButton();
  }

  /* ---------- mobile menu ---------- */
  const menuBtn = document.querySelector(".menu-btn");
  const navLinks = document.getElementById("nav-links");
  const setMenu = (open) => {
    if (!navLinks || !menuBtn) return;
    navLinks.classList.toggle("open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };
  if (menuBtn && navLinks) {
    menuBtn.addEventListener("click", () => setMenu(!navLinks.classList.contains("open")));
    navLinks.addEventListener("click", (e) => {
      if (e.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setMenu(false);
    });
  }

  /* ---------- top bar border + scroll spy ---------- */
  const topbar = document.querySelector(".topbar");
  const onScroll = () => topbar && topbar.classList.toggle("scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  const navAnchors = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
  const spySections = navAnchors
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);
  if ("IntersectionObserver" in window && spySections.length) {
    const spy = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          navAnchors.forEach((a) =>
            a.classList.toggle("active", a.getAttribute("href") === "#" + entry.target.id)
          );
        });
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    spySections.forEach((s) => spy.observe(s));
  }

  /* ---------- reveal on scroll ---------- */
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reduceMotion) {
    const io = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            obs.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -6% 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("in"));
  }
  // Anything targeted by a hash link must be visible straight away.
  const revealTarget = () => {
    const target = location.hash && document.querySelector(location.hash);
    if (!target) return;
    const block = target.closest(".reveal") || target;
    block.classList.add("in");
    block.querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
  };
  revealTarget();
  window.addEventListener("hashchange", revealTarget);

  /* ---------- morphing quadrotor ---------- */
  // Geometry from the MRAC research simulation model: arm mounts (mm, body frame,
  // x forward / y left), mount yaw at joint angle 0, rotor 160 mm from joint.
  const MOUNT = [
    [100, -100],
    [-100, 100],
    [100, 100],
    [-100, -100],
  ];
  const PSI = [315, 135, 45, 225];
  const ARM = 160;
  const CONFIGS = {
    X: { name: "reference", q: [0, 0, 0, 0], J: [11.7, 11.7, 23.4], cog: [0, 0] },
    H: { name: "H shape", q: [45, 45, -45, -45], J: [5.3, 15.4, 20.7], cog: [0, 0] },
    T: { name: "T shape", q: [-45, 0, 45, 0], J: [13.6, 8.4, 21.9], cog: [-13.2, 0] },
    O: { name: "O shape", q: [90, 90, 90, 90], J: [7.2, 7.2, 14.3], cog: [0, 0] },
    A: { name: "asymmetric", q: [30, -60, 10, 80], J: [12.0, 7.6, 19.6], cog: [22.1, 6.6] },
  };
  const ORDER = ["X", "H", "T", "O", "A"];

  const svg = document.querySelector(".morph-svg");
  if (svg) {
    const arms = svg.querySelectorAll(".arm");
    const rotors = svg.querySelectorAll(".rotor");
    const cogMark = svg.querySelector(".cog");
    const nameEl = document.getElementById("morph-name");
    const qEl = document.getElementById("morph-q");
    const jEl = document.getElementById("morph-j");
    const pills = document.querySelectorAll(".scope-pills .pill");

    let state = { q: [0, 0, 0, 0], cog: [0, 0] };
    let index = 0;
    let raf = 0;
    let timer = 0;
    let inView = true;
    let holdUntil = 0;

    const deg = (v) => (v < 0 ? "−" : "") + Math.abs(Math.round(v)) + "°";

    const draw = (q, cog) => {
      q.forEach((qi, i) => {
        const th = ((PSI[i] + qi) * Math.PI) / 180;
        const x = MOUNT[i][0] + ARM * Math.cos(th);
        const y = -(MOUNT[i][1] + ARM * Math.sin(th));
        arms[i].setAttribute("x2", x.toFixed(1));
        arms[i].setAttribute("y2", y.toFixed(1));
        rotors[i].setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      });
      cogMark.setAttribute("transform", `translate(${cog[0].toFixed(1)} ${(-cog[1]).toFixed(1)})`);
    };

    const label = (key) => {
      const c = CONFIGS[key];
      nameEl.textContent = `${key} · ${c.name}`;
      qEl.textContent = `(${c.q.map(deg).join(", ")})`;
      jEl.textContent = `diag(${c.J.map((v) => v.toFixed(1)).join(", ")}) g·m²`;
      pills.forEach((p) => p.setAttribute("aria-pressed", String(p.dataset.config === key)));
    };

    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    const go = (key) => {
      const target = CONFIGS[key];
      const from = { q: state.q.slice(), cog: state.cog.slice() };
      label(key);
      cancelAnimationFrame(raf);
      if (reduceMotion) {
        state = { q: target.q.slice(), cog: target.cog.slice() };
        draw(state.q, state.cog);
        return;
      }
      const span = Math.max(...target.q.map((v, i) => Math.abs(v - from.q[i])));
      const duration = Math.max(450, span * 13);
      const t0 = performance.now();
      const step = (now) => {
        // rAF timestamps can precede t0; clamp so the ease never extrapolates.
        const t = Math.max(0, Math.min(1, (now - t0) / duration));
        const e = ease(t);
        state.q = from.q.map((v, i) => v + (target.q[i] - v) * e);
        state.cog = from.cog.map((v, i) => v + (target.cog[i] - v) * e);
        draw(state.q, state.cog);
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    const tick = () => {
      if (inView && !document.hidden && performance.now() >= holdUntil) {
        index = (index + 1) % ORDER.length;
        go(ORDER[index]);
      }
      timer = window.setTimeout(tick, 3400);
    };

    pills.forEach((pill) => {
      pill.addEventListener("click", () => {
        index = ORDER.indexOf(pill.dataset.config);
        holdUntil = performance.now() + 9000;
        go(pill.dataset.config);
      });
    });

    draw(state.q, state.cog);
    label("X");

    if (reduceMotion) {
      if (svg.pauseAnimations) svg.pauseAnimations();
    } else {
      timer = window.setTimeout(tick, 2400);
      if ("IntersectionObserver" in window) {
        new IntersectionObserver((entries) => {
          inView = entries[0].isIntersecting;
          if (svg.pauseAnimations) {
            if (inView) svg.unpauseAnimations();
            else svg.pauseAnimations();
          }
        }).observe(svg);
      }
    }
  }

  /* ---------- deferred iframes inside <details> ---------- */
  // Chrome fetches hidden iframes eagerly, so heavy Drive players only get
  // their src once the section that holds them is opened.
  document.querySelectorAll("details").forEach((d) => {
    if (!d.querySelector("iframe[data-src]")) return;
    d.addEventListener("toggle", () => {
      if (!d.open) return;
      d.querySelectorAll("iframe[data-src]").forEach((f) => {
        f.src = f.dataset.src;
        f.removeAttribute("data-src");
      });
    });
  });

  /* ---------- lite YouTube embeds ---------- */
  document.querySelectorAll(".yt[data-yt]").forEach((el) => {
    const btn = el.querySelector(".yt-btn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const iframe = document.createElement("iframe");
      iframe.src = `https://www.youtube-nocookie.com/embed/${el.dataset.yt}?autoplay=1&rel=0`;
      iframe.title = el.dataset.title || "YouTube video";
      iframe.allow =
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      el.replaceChildren(iframe);
      iframe.focus();
    });
  });

  /* ---------- media viewer (photos, plots and videos) ---------- */
  const lightbox = document.getElementById("lightbox");
  if (lightbox && typeof lightbox.showModal === "function") {
    const stage = lightbox.querySelector(".lb-stage");
    const caption = lightbox.querySelector(".lb-cap");
    let opener = null;

    const showImage = (src, alt) => {
      const img = document.createElement("img");
      img.src = src;
      img.alt = alt || "";
      stage.replaceChildren(img);
    };
    const showVideo = (src, title) => {
      const box = document.createElement("div");
      box.className = "lb-video";
      const iframe = document.createElement("iframe");
      iframe.src = src;
      iframe.title = title || "Video";
      iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      box.appendChild(iframe);
      stage.replaceChildren(box);
    };
    const open = (text, trigger) => {
      caption.textContent = text;
      opener = trigger;
      lightbox.showModal();
    };

    document.addEventListener("click", (e) => {
      const thumb = e.target.closest(".thumb");
      if (thumb) {
        const text = thumb.dataset.caption || "";
        if (thumb.dataset.yt) {
          showVideo(`https://www.youtube-nocookie.com/embed/${thumb.dataset.yt}?autoplay=1&rel=0`, text);
        } else if (thumb.dataset.drive) {
          showVideo(`https://drive.google.com/file/d/${thumb.dataset.drive}/preview`, text);
        } else {
          showImage(thumb.dataset.img, text);
        }
        open(text, thumb);
        return;
      }
      const img = e.target.closest(".fig .fig-media img");
      if (!img) return;
      showImage(img.currentSrc || img.src, img.alt);
      const figcap = img.closest("figure").querySelector("figcaption");
      open(figcap ? figcap.textContent.replace(/\s+/g, " ").trim() : img.alt, null);
    });
    // Empty the stage first so a playing video stops the moment the viewer closes.
    const closeViewer = () => {
      stage.replaceChildren();
      lightbox.close();
    };
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox || e.target.closest(".lb-close")) closeViewer();
    });
    lightbox.addEventListener("cancel", (e) => {
      e.preventDefault();
      closeViewer();
    });
    lightbox.addEventListener("close", () => {
      // The close event is queued; if another item was opened meanwhile,
      // leave the new content alone.
      if (lightbox.open) return;
      stage.replaceChildren(); // stops any playing video
      if (opener) opener.focus();
      opener = null;
    });
  }

  /* ---------- "Hide details" button at the end of each panel ---------- */
  document.querySelectorAll("details.more").forEach((d) => {
    const body = d.querySelector(".more-body");
    const summary = d.querySelector("summary");
    if (!body || !summary) return;
    const hide = document.createElement("button");
    hide.type = "button";
    hide.className = "more-hide";
    hide.innerHTML = 'Hide details <span aria-hidden="true">&uarr;</span>';
    hide.addEventListener("click", () => {
      d.open = false;
      summary.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
      summary.focus({ preventScroll: true });
    });
    body.appendChild(hide);
  });

  /* ---------- maths ---------- */
  if (typeof window.renderMathInElement === "function") {
    window.renderMathInElement(document.body, {
      delimiters: [
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
      ],
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
      throwOnError: false,
    });
  }

  /* ---------- footer year ---------- */
  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());
})();
