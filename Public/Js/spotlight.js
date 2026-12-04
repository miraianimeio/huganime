(() => {
  "use strict";

  const API = "https://graphql.anilist.co";
  const MAX_SLIDES = 15;
  const SLIDE_MS = 10000;             // every slide stays this long before sliding to the next (a trailer counts from when it starts playing)
  const SWIPE_PX = 50;
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Trailers start by themselves as soon as their slide is showing, on phones too (no hover needed). They are muted,
  // which is what browsers require for autoplay. Not used with reduced motion, or when the visitor asked their
  // browser to save data / is on a very slow connection.
  const connection = navigator.connection || {};
  const SAVE_DATA = Boolean(connection.saveData) || /(^|-)2g$/.test(connection.effectiveType || "");
  const AUTOPLAY_TRAILERS = !REDUCED && !SAVE_DATA;
  const TRAILER_DELAY_MS = 600;       // a short pause after a slide appears, so quick swiping doesn't start a video each time
  const PLAYING_WAIT_MS = 2500;       // how long to wait for the player to report that it is playing
  const TRAILER_GIVE_UP_MS = 9000;    // a trailer that still isn't playing by then is dropped and the banner stays

  const section = document.getElementById("spotlight");
  if (!section) return;

  // The page <head> already sent this request (window.__spotlightData) so the hero shows sooner.
  // This copy is only the fallback (retry / 429); keep both in sync.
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
    prev: '<path fill-rule="evenodd" d="M11.354 1.646a.5.5 0 0 1 0 .708L5.707 8l5.647 5.646a.5.5 0 0 1-.708.708l-6-6a.5.5 0 0 1 0-.708l6-6a.5.5 0 0 1 .708 0"/>',
    next: '<path fill-rule="evenodd" d="M4.646 1.646a.5.5 0 0 1 .708 0l6 6a.5.5 0 0 1 0 .708l-6 6a.5.5 0 0 1-.708-.708L10.293 8 4.646 2.354a.5.5 0 0 1 0-.708"/>',
  };
  const icon = (name) => `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${ICONS[name]}</svg>`;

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

  // MAX_SLIDES anime, in trending order. Wide banners look best, and the trailer is the point of the spotlight, so
  // when enough anime have both, only those are used; otherwise banners first, then covers, until the list is full.
  function pickSlides(json) {
    const media = json?.data?.Page?.media || [];
    const withBanner = media.filter((m) => m.bannerImage);
    const withTrailer = withBanner.filter(hasTrailer);
    let list = withTrailer.length >= MAX_SLIDES ? withTrailer : withBanner;
    if (list.length < MAX_SLIDES) list = list.concat(media.filter((m) => !list.includes(m)));
    return list.slice(0, MAX_SLIDES);
  }

  async function fetchSlides() {
    // 1) the request that was already started in <head>
    if (window.__spotlightData) {
      try {
        const early = pickSlides(await window.__spotlightData);
        if (early.length) return early;
      } catch { /* fall through to a normal request */ }
      window.__spotlightData = null;
    }
    // 2) normal request (with a retry when AniList says "slow down")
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
    if (/^https?:\/\//i.test(image)) bg.dataset.image = image;   // applied by loadBg() when the slide is (nearly) due
    slide.appendChild(bg);

    const content = el("div", "spotlight_content");
    content.appendChild(el("p", "spotlight_rank", `#${index + 1} Spotlight`));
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

    const watch = el("a", "spotlight_btn");
    // Spotlight goes straight to the watch page (same tab), episode 1. No details modal here.
    watch.href = `/watch?id=${encodeURIComponent(a.id)}&ep=1`;
    watch.innerHTML = icon("play");
    watch.append("Watch now");
    content.appendChild(watch);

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

    section.replaceChildren(track, nav);
    section.classList.add("is-ready");
    section.setAttribute("aria-roledescription", "carousel");

    let current = 0;
    let shownAt = 0;                            // when the current slide started its SLIDE_MS (a trailer restarts it when it begins to play)
    let held = false;                           // keyboard focus is on a control inside the spotlight: don't slide away from under it
    let inView = true;                          // is the spotlight on screen? (updated by the observer below)
    let pageLoaded = document.readyState === "complete";

    // a banner is only downloaded when its slide is showing or next in line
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
      loadBg(slides[current]);
      loadBg(slides[(current + 1) % slides.length]);
      scheduleTrailer();
    }

    // One steady tick decides when to slide on, so nothing can leave the carousel stuck. It only moves while the spotlight
    // is on screen, the tab is open and no control has keyboard focus, and every slide gets its full SLIDE_MS.
    setInterval(() => {
      if (REDUCED || slides.length < 2) return;
      const now = performance.now();
      if (document.hidden || !inView || held) {
        shownAt = now;                       // paused: the slide starts a fresh SLIDE_MS when it can move again
        return;
      }
      if (now - shownAt >= SLIDE_MS) show(current + 1);
    }, 400);

    // ---- trailer: when a slide is showing, its trailer plays by itself (muted, looping), one at a time ----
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
      setTimeout(() => box.remove(), 350);   // let the fade-out finish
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

      // fade the video in only once it is really playing, so the banner never flashes black or shows a loading screen
      const reveal = () => {
        if (trailerBox !== box) return;
        clearTimeout(trailerGuard);
        trailerGuard = 0;
        box.classList.add("is-playing");
        slide.classList.add("has-trailer");
        shownAt = performance.now();         // the slide stays SLIDE_MS from the moment the video shows
      };
      // the video can't play here (private, embedding switched off, autoplay blocked): drop it and keep the banner
      const giveUp = () => {
        if (trailerBox !== box) return;
        stopTrailer();
      };

      if (trailerSite === "youtube") {
        // YouTube's player reports its state to the page (enablejsapi), which tells "playing" apart from "error"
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
          } catch { /* the page still works without state messages */ }
          trailerGuard = setTimeout(() => {
            if (trailerBox !== box) return;
            // no messages at all: just show it. Messages but not playing yet: give it a little longer, then drop it
            if (!apiAlive) reveal();
            else trailerGuard = setTimeout(giveUp, TRAILER_GIVE_UP_MS - PLAYING_WAIT_MS);
          }, PLAYING_WAIT_MS);
        });
      } else {
        frame.addEventListener("load", () => {
          if (trailerBox !== box) return;
          trailerGuard = setTimeout(reveal, 900);   // small buffer so the embed's own loading screen is not visible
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

    // not while the tab is hidden or the spotlight is scrolled out of sight: no hidden video, no wasted data
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopTrailer();
      else scheduleTrailer();
    });
    if (!pageLoaded) {
      window.addEventListener("load", () => { pageLoaded = true; scheduleTrailer(); }, { once: true });   // never compete with the page's own loading
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1].isIntersecting;
        if (inView) scheduleTrailer();
        else stopTrailer();
      }, { threshold: 0.35 }).observe(section);
    }

    const go = (i) => show(i);
    prev.addEventListener("click", () => go(current - 1));
    next.addEventListener("click", () => go(current + 1));

    // Only keyboard focus on a control holds the slide in place. A mouse resting on the spotlight does not, and neither does
    // the focus a click or tap leaves on an arrow (or a video that takes focus), otherwise the carousel would stop for good.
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