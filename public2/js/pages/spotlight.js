(() => {
  "use strict";

  const API = "https://graphql.anilist.co";
  const MAX_SLIDES = 15;
  const SLIDE_MS = 10000;
  const SWIPE_PX = 50;
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const connection = navigator.connection || {};
  const SAVE_DATA = Boolean(connection.saveData) || /(^|-)2g$/.test(connection.effectiveType || "");
  const MOBILE_OR_TOUCH = window.matchMedia("(max-width: 900px), (pointer: coarse)").matches;
  const AUTOPLAY_TRAILERS = !REDUCED && !SAVE_DATA && !MOBILE_OR_TOUCH;
  const TRAILER_DELAY_MS = 600;
  const PLAYING_WAIT_MS = 2500;
  const TRAILER_GIVE_UP_MS = 9000;

  const section = document.getElementById("spotlight");
  if (!section) return;

  const QUERY = window.__spotlightQuery || `
    query {
      Page(page: 1, perPage: 40) {
        media(type: ANIME, isAdult: false, status: RELEASING, sort: TRENDING_DESC) {
          id
          siteUrl
          title { romaji english }
          bannerImage
          coverImage { extraLarge large }
          description(asHtml: false)
          format
          status
          episodes
          averageScore
          startDate { year month day }
          endDate { year month day }
          nextAiringEpisode { episode }
          trailer { id site }
        }
      }
    }`;

  const FORMATS = { TV: "TV", TV_SHORT: "TV Short", MOVIE: "Movie", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Music" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const ICONS = {
    format: '<path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0M6.79 5.093A.5.5 0 0 0 6 5.5v5a.5.5 0 0 0 .79.407l3.5-2.5a.5.5 0 0 0 0-.814z"/>',
    calendar: '<path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5M16 14V5H0v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1"/>',
    star: '<path d="M3.612 15.443c-.386.198-.824-.149-.746-.592l.83-4.73L.173 6.765c-.329-.314-.158-.888.283-.95l4.898-.696L7.538.792c.197-.39.73-.39.927 0l2.184 4.327 4.898.696c.441.062.612.636.282.95l-3.522 3.356.83 4.73c.078.443-.36.79-.746.592L8 13.187l-4.389 2.256z"/>',
    film: '<path d="M0 1a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1zm4 0v6h8V1zm8 8H4v6h8zM1 1v2h2V1zm2 3H1v2h2zM1 7v2h2V7zm2 3H1v2h2zm-2 3v2h2v-2zM15 1h-2v2h2zm-2 3v2h2V4zm2 3h-2v2h2zm-2 3v2h2v-2zm2 3h-2v2h2z"/>',
    play: '<path d="m11.596 8.697-6.363 3.692c-.54.313-1.233-.066-1.233-.697V4.308c0-.63.692-1.01 1.233-.696l6.363 3.692a.802.802 0 0 1 0 1.393"/>',
    fire: '<path d="M8 16c3.314 0 6-2 6-5.5 0-1.5-.5-4-2.5-6 .25 1.5-1.25 2-1.25 2C11 4 9 .5 6 0c.357 2 .5 4-2 6-1.25 1-2 2.729-2 4.5C2 14 4.686 16 8 16m0-1c-1.657 0-3-1-3-2.75 0-.75.25-2 1.25-3C6.125 10 7 10.5 7 10.5c-.375-1.25.5-3.25 2-3.5-.179 1-.25 2 1 3 .625.5 1 1.364 1 2.25C11 14 9.657 15 8 15"/>',
    info: '<path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16"/><path d="m8.93 6.588-2.29.287-.082.38.45.083c.294.07.352.176.288.469l-.738 3.468c-.194.897.105 1.319.808 1.319.545 0 1.178-.252 1.465-.598l.088-.416c-.2.176-.492.246-.686.246-.275 0-.375-.193-.304-.533zM9 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0"/>',
    prev: '<path fill-rule="evenodd" d="M11.354 1.646a.5.5 0 0 1 0 .708L5.707 8l5.647 5.646a.5.5 0 0 1-.708.708l-6-6a.5.5 0 0 1 0-.708l6-6a.5.5 0 0 1 .708 0"/>',
    next: '<path fill-rule="evenodd" d="M4.646 1.646a.5.5 0 0 1 .708 0l6 6a.5.5 0 0 1 0 .708l-6 6a.5.5 0 0 1-.708-.708L10.293 8 4.646 2.354a.5.5 0 0 1 0-.708"/>',
  };
  const icon = (name) => `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${ICONS[name]}</svg>`;

  const LOGO_KEY = "huganime-logos-v1";
  const LOGO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const LOGO_WAIT_MS = 3000;
  const LOGO_HOST = /^https:\/\/image\.tmdb\.org\//;

  function readLogoCache() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LOGO_KEY) || "{}");
      const fresh = {};
      for (const [id, entry] of Object.entries(saved)) if (Array.isArray(entry) && Date.now() - entry[1] < LOGO_TTL_MS) fresh[id] = entry;
      return fresh;
    } catch {
      return {};
    }
  }
  function writeLogoCache(cache) {
    try { window.localStorage.setItem(LOGO_KEY, JSON.stringify(cache)); } catch {  }
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function cleanText(html) {
    if (!html) return "";
    const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, " "), "text/html");
    return doc.body.textContent.replace(/\s+/g, " ").trim();
  }

  function formatDate(d) {
    if (!d?.year) return "?";
    const parts = [d.month ? MONTHS[d.month - 1] : "", d.day ? d.day + "," : "", d.year];
    return parts.filter(Boolean).join(" ");
  }

  function episodesText(a) {
    const total = a.episodes || "?";
    if (a.status === "RELEASING") {
      const next = a.nextAiringEpisode?.episode;
      return (next ? next - 1 : "?") + " / " + total + " eps";
    }
    return total + " eps";
  }

  const hasTrailer = (m) => Boolean(
    m.trailer?.id && /^[\w-]{3,40}$/.test(m.trailer.id) && (m.trailer.site === "youtube" || m.trailer.site === "dailymotion")
  );

  function pickSlides(json) {
    const media = json?.data?.Page?.media || [];
    const withBanner = media.filter((m) => m.bannerImage);
    const withTrailer = withBanner.filter(hasTrailer);
    let list = withTrailer.length >= MAX_SLIDES ? withTrailer : withBanner;
    if (list.length < MAX_SLIDES) list = list.concat(media.filter((m) => !list.includes(m)));
    return list.slice(0, MAX_SLIDES);
  }

  async function fetchSlides() {
    if (window.__spotlightData) {
      try {
        const early = pickSlides(await window.__spotlightData);
        if (early.length) return early;
      } catch {  }
      window.__spotlightData = null;
    }
    for (let i = 0; i < 2; i++) {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: QUERY }),
      });
      if (res.status === 429) {
        await wait(Math.min(Number(res.headers.get("Retry-After")) || 2, 5) * 1000);
        continue;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (json.errors?.length) throw new Error(json.errors[0].message);
      return pickSlides(json);
    }
    throw new Error("Rate limited");
  }

  function metaItem(iconName, text) {
    const li = el("li", "spotlight_meta-item");
    li.innerHTML = icon(iconName);
    li.append(el("span", "", text));
    return li;
  }

  function buildSlide(a, index, total) {
    const title = window.HugTitle.pick(a.title);
    const hasBanner = Boolean(a.bannerImage);
    const image = a.bannerImage || a.coverImage?.extraLarge || a.coverImage?.large || "";

    const slide = el("div", "spotlight_slide");
    if (hasTrailer(a)) {
      slide.dataset.trailerSite = a.trailer.site;
      slide.dataset.trailerId = a.trailer.id;
    }
    slide.setAttribute("role", "group");
    slide.setAttribute("aria-roledescription", "slide");
    slide.setAttribute("aria-label", `${index + 1} of ${total}`);

    const bg = el("div", "spotlight_bg" + (hasBanner ? "" : " spotlight_bg--cover"));
    if (/^https?:\/\//i.test(image)) bg.dataset.image = image;
    slide.appendChild(bg);

    slide.dataset.animeId = a.id;
    slide.classList.add("logo-pending");

    const content = el("div", "spotlight_content");
    const rank = el("p", "spotlight_rank");
    rank.append(el("i", "spotlight_rank-bar"));
    rank.insertAdjacentHTML("beforeend", icon("fire"));
    rank.append(el("span", "", `#${index + 1} Spotlight`));
    content.appendChild(rank);
    const logoWrap = el("div", "spotlight_logo-wrap");
    logoWrap.hidden = true;
    content.appendChild(logoWrap);
    content.appendChild(el("h2", "spotlight_title", title));

    const meta = el("ul", "spotlight_meta");
    if (FORMATS[a.format]) meta.appendChild(metaItem("format", FORMATS[a.format]));
    const end = a.status === "RELEASING" || !a.endDate?.year ? "?" : formatDate(a.endDate);
    meta.appendChild(metaItem("calendar", `${formatDate(a.startDate)} to ${end}`));
    if (a.averageScore) meta.appendChild(metaItem("star", (a.averageScore / 10).toFixed(1)));
    meta.appendChild(metaItem("film", episodesText(a)));
    content.appendChild(meta);

    const desc = cleanText(a.description);
    if (desc) content.appendChild(el("p", "spotlight_desc", desc));

    const actions = el("div", "spotlight_actions");
    const watch = el("a", "spotlight_btn");
    watch.href = `/watch?id=${encodeURIComponent(a.id)}&ep=1`;
    watch.append(el("span", "spotlight_btn-inner"));
    watch.firstChild.innerHTML = icon("play");
    watch.firstChild.append("Watch now");

    const details = el("a", "spotlight_btn spotlight_btn--ghost");
    details.href = `/details?id=${encodeURIComponent(a.id)}`;
    details.append(el("span", "spotlight_btn-inner"));
    details.firstChild.innerHTML = icon("info");
    details.firstChild.append("Details");
    actions.append(watch, details);
    content.appendChild(actions);

    slide.appendChild(content);
    return slide;
  }

  function start(items) {
    const track = el("div", "spotlight_track");
    const slides = items.map((a, i) => buildSlide(a, i, items.length));
    track.append(...slides);

    const nav = el("div", "spotlight_nav");
    const prev = el("button", "spotlight_arrow");
    prev.type = "button";
    prev.setAttribute("aria-label", "Previous slide");
    prev.innerHTML = icon("prev");
    const next = el("button", "spotlight_arrow");
    next.type = "button";
    next.setAttribute("aria-label", "Next slide");
    next.innerHTML = icon("next");
    nav.append(prev, next);

    const dots = el("div", "spotlight_dots");
    const dotButtons = slides.map((_, i) => {
      const dot = el("button", "spotlight_dot");
      dot.type = "button";
      dot.setAttribute("aria-label", `Go to slide ${i + 1}`);
      dots.appendChild(dot);
      return dot;
    });

    section.replaceChildren(track, dots, nav);
    section.classList.add("is-ready");
    section.setAttribute("aria-roledescription", "carousel");

    let current = 0;
    let shownAt = 0;
    let held = false;
    let inView = true;
    let pageLoaded = document.readyState === "complete";

    function loadBg(slide) {
      const bg = slide.querySelector(".spotlight_bg");
      if (bg && bg.dataset.image && !bg.style.backgroundImage) bg.style.backgroundImage = "url(" + JSON.stringify(bg.dataset.image) + ")";
    }

    function show(i) {
      stopTrailer();
      shownAt = performance.now();
      current = (i + slides.length) % slides.length;
      slides.forEach((s, n) => {
        const on = n === current;
        s.classList.toggle("is-active", on);
        s.toggleAttribute("inert", !on);
        s.setAttribute("aria-hidden", String(!on));
      });
      dotButtons.forEach((d, n) => {
        d.classList.toggle("is-active", n === current);
        if (n === current) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current");
      });
      loadBg(slides[current]);
      loadBg(slides[(current + 1) % slides.length]);
      scheduleTrailer();
    }

    setInterval(() => {
      if (REDUCED || slides.length < 2) return;
      const now = performance.now();
      if (document.hidden || !inView || held) {
        shownAt = now;
        return;
      }
      if (now - shownAt >= SLIDE_MS) show(current + 1);
    }, 400);

    let trailerTimer = 0;
    let trailerGuard = 0;
    let trailerBox = null;
    let trailerListener = null;

    function trailerUrl(site, id) {
      if (site === "youtube") {
        return "https://www.youtube-nocookie.com/embed/" + id +
          "?autoplay=1&mute=1&controls=0&loop=1&playlist=" + id +
          "&modestbranding=1&rel=0&playsinline=1&disablekb=1&iv_load_policy=3&fs=0" +
          "&enablejsapi=1&origin=" + encodeURIComponent(location.origin);
      }
      return "https://www.dailymotion.com/embed/video/" + id +
        "?autoplay=1&mute=1&controls=0&queue-enable=false&ui-logo=0&sharing-enable=false";
    }

    function stopTrailer() {
      clearTimeout(trailerTimer);
      trailerTimer = 0;
      clearTimeout(trailerGuard);
      trailerGuard = 0;
      if (trailerListener) {
        window.removeEventListener("message", trailerListener);
        trailerListener = null;
      }
      if (!trailerBox) return;
      const box = trailerBox;
      trailerBox = null;
      box.classList.remove("is-playing");
      box.closest(".spotlight_slide")?.classList.remove("has-trailer");
      setTimeout(() => box.remove(), 350);
    }

    function startTrailer() {
      trailerTimer = 0;
      if (!AUTOPLAY_TRAILERS || trailerBox || document.hidden || !inView || !pageLoaded) return;
      const slide = slides[current];
      const { trailerSite, trailerId } = slide.dataset;
      if (!trailerId) return;

      const box = el("div", "spotlight_trailer");
      box.setAttribute("aria-hidden", "true");
      const frame = document.createElement("iframe");
      frame.src = trailerUrl(trailerSite, trailerId);
      frame.title = "Trailer preview";
      frame.tabIndex = -1;
      frame.allow = "autoplay; encrypted-media";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.loading = "eager";

      const reveal = () => {
        if (trailerBox !== box) return;
        clearTimeout(trailerGuard);
        trailerGuard = 0;
        box.classList.add("is-playing");
        slide.classList.add("has-trailer");
        shownAt = performance.now();
      };
      const giveUp = () => {
        if (trailerBox !== box) return;
        stopTrailer();
      };

      if (trailerSite === "youtube") {
        let apiAlive = false;
        trailerListener = (e) => {
          if (e.source !== frame.contentWindow) return;
          let msg = e.data;
          if (typeof msg === "string") {
            try { msg = JSON.parse(msg); } catch { return; }
          }
          if (!msg || typeof msg !== "object") return;
          apiAlive = true;
          if (msg.event === "onError") return giveUp();
          const state = msg.event === "onStateChange" ? msg.info : msg.event === "infoDelivery" ? msg.info?.playerState : undefined;
          if (state === 1) reveal();
        };
        window.addEventListener("message", trailerListener);
        frame.addEventListener("load", () => {
          if (trailerBox !== box) return;
          try {
            frame.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "https://www.youtube-nocookie.com");
          } catch {  }
          trailerGuard = setTimeout(() => {
            if (trailerBox !== box) return;
            if (!apiAlive) reveal();
            else trailerGuard = setTimeout(giveUp, TRAILER_GIVE_UP_MS - PLAYING_WAIT_MS);
          }, PLAYING_WAIT_MS);
        });
      } else {
        frame.addEventListener("load", () => {
          if (trailerBox !== box) return;
          trailerGuard = setTimeout(reveal, 900);
        });
      }

      box.appendChild(frame);
      slide.querySelector(".spotlight_bg")?.after(box);
      trailerBox = box;
    }

    function scheduleTrailer() {
      clearTimeout(trailerTimer);
      trailerTimer = 0;
      if (!AUTOPLAY_TRAILERS) return;
      trailerTimer = setTimeout(startTrailer, TRAILER_DELAY_MS);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopTrailer();
      else scheduleTrailer();
    });
    if (!pageLoaded) {
      window.addEventListener("load", () => { pageLoaded = true; scheduleTrailer(); }, { once: true });
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1].isIntersecting;
        if (inView) scheduleTrailer();
        else stopTrailer();
      }, { threshold: 0.35 }).observe(section);
    }

    const go = (i) => show(i);
    dotButtons.forEach((d, i) => d.addEventListener("click", () => go(i)));
    prev.addEventListener("click", () => go(current - 1));
    next.addEventListener("click", () => go(current + 1));

    section.addEventListener("focusin", (e) => {
      try { held = Boolean(e.target.matches && e.target.matches(":focus-visible")); } catch { held = false; }
    });
    section.addEventListener("focusout", () => { held = false; });

    let startX = null;
    section.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") startX = e.clientX; });
    section.addEventListener("pointerup", (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > SWIPE_PX) go(current + (dx < 0 ? 1 : -1));
    });
    section.addEventListener("pointercancel", () => { startX = null; });

    show(0);
    loadLogos(items, slides);
  }

  function showLogo(slide, url, title) {
    const wrap = slide.querySelector(".spotlight_logo-wrap");
    if (!wrap || !LOGO_HOST.test(url)) {
      slide.classList.remove("logo-pending");
      return;
    }
    const img = new Image();
    img.className = "spotlight_logo";
    img.alt = title;
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      wrap.replaceChildren(img);
      wrap.hidden = false;
      slide.classList.add("has-logo");
      slide.classList.remove("logo-pending");
    };
    img.onerror = () => slide.classList.remove("logo-pending");
    img.src = url;
  }

  async function loadLogos(items, slides) {
    const cache = readLogoCache();
    const missing = [];
    items.forEach((a, i) => {
      const hit = cache[a.id];
      if (hit) {
        if (hit[0]) showLogo(slides[i], hit[0], window.HugTitle.pick(a.title));
        else slides[i].classList.remove("logo-pending");
      } else {
        missing.push(a);
      }
    });
    if (!missing.length) return;

    const bySlide = new Map(items.map((a, i) => [String(a.id), slides[i]]));
    const settle = () => bySlide.forEach((slide, id) => { if (!cache[id]) slide.classList.remove("logo-pending"); });
    const timer = setTimeout(settle, LOGO_WAIT_MS);
    try {
      const res = await fetch("/anime-logos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: missing.map((a) => ({
            id: a.id,
            format: a.format,
            titles: [a.title?.english, a.title?.romaji].filter(Boolean),
          })),
        }),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (!json.enabled) return;
      for (const a of missing) {
        const url = json.logos?.[a.id] || "";
        cache[a.id] = [url, Date.now()];
        const slide = bySlide.get(String(a.id));
        if (url) showLogo(slide, url, window.HugTitle.pick(a.title));
        else slide.classList.remove("logo-pending");
      }
      writeLogoCache(cache);
    } catch {  } finally {
      clearTimeout(timer);
      settle();
    }
  }

  fetchSlides()
    .then((items) => {
      if (!items.length) throw new Error("No spotlight items");
      start(items);
    })
    .catch((err) => {
      console.error("Could not load the spotlight:", err);
      section.hidden = true;
    });
})();