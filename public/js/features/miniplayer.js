(function () {
  if (window.HugMini) return;

  var KEY = "huganime-mini-v1";
  var POS_KEY = "huganime-mini-pos-v1";
  var host = null;
  var stage = null;
  var foot = null;
  var frame = null;
  var meta = null;
  var bound = null;
  var visible = true;
  var resumeAt = 0;
  var lastSave = 0;
  var io = null;
  var ro = null;
  var timer = 0;
  var PREFS_KEY = "huganime_player_prefs";
  var LOOKUP = { s2: 1, vs2: 1, vidplay: 1 };
  var SKIP = { s2: 1, vs2: 1, vidplay: 1 };
  var skipper = null;
  var skipperLoading = null;
  var nextToken = 0;

  var ICON_OPEN = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var ICON_MORE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

  function read() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }

  function write(s) {
    try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
  }

  function wipe() {
    try { sessionStorage.removeItem(KEY); } catch (e) {}
  }

  function navigate(url) {
    if (window.HugNav) window.HugNav.go(url); else location.href = url;
  }

  function watchUrl(m) {
    var q = new URLSearchParams();
    q.set("id", m.id);
    q.set("ep", m.ep);
    if (m.lang) q.set("d", m.lang);
    return "/watch?" + q.toString();
  }

  function readTick(data) {
    if (!data || typeof data !== "object") return null;
    var time, duration;
    if (data.event === "time") { time = data.time; duration = data.duration; }
    else if (data.type === "watching-log") { time = data.currentTime; duration = data.duration; }
    else return null;
    time = Number(time);
    duration = Number(duration);
    if (!isFinite(time) || time < 0) return null;
    return { time: time, duration: isFinite(duration) && duration > 0 ? duration : 0 };
  }

  function seek(target, time) {
    var origin;
    try { origin = new URL(target.src).origin; } catch (e) { return; }
    [
      { event: "seek", time: time },
      { type: "seek", time: time },
      { command: "seek", time: time },
      { action: "seek", time: time },
      { method: "seek", value: time },
      { event: "command", func: "seekTo", args: [time, true] },
      { context: "player.js", version: "0.0.11", method: "setCurrentTime", value: time }
    ].forEach(function (m) {
      target.contentWindow.postMessage(m, origin);
      target.contentWindow.postMessage(JSON.stringify(m), origin);
    });
  }

  function save(extra) {
    if (!meta || !frame) return;
    var s = read() || {};
    write(Object.assign({}, s, meta, { src: frame.src, time: 0, duration: 0 }, extra || {}, { at: Date.now() }));
  }

  function tick(time, duration, force) {
    var now = Date.now();
    if (!force && now - lastSave < 2000) return;
    lastSave = now;
    save({ time: time, duration: duration > 0 ? duration : undefined });
  }

  function button(cls, label, svg, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "mini_btn " + cls;
    b.setAttribute("aria-label", label);
    b.title = label;
    b.innerHTML = svg;
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
    return b;
  }

  function buildFoot() {
    foot.textContent = "";
    var info = document.createElement("div");
    info.className = "mini_info";
    var name = document.createElement("strong");
    name.textContent = meta.title || "Now playing";
    var sub = document.createElement("span");
    sub.textContent = "Episode " + meta.ep + (meta.lang ? " · " + (meta.lang === "dub" ? "Dub" : "Sub") : "");
    info.appendChild(name);
    info.appendChild(sub);
    foot.appendChild(info);

    var menu = document.createElement("div");
    menu.className = "mini_menu";
    var list = document.createElement("div");
    list.className = "mini_menu_list";
    var link = document.createElement("a");
    link.href = "/details?id=" + encodeURIComponent(meta.id);
    link.textContent = "Anime details";
    link.addEventListener("click", function () { menu.classList.remove("is-open"); });
    list.appendChild(link);
    menu.appendChild(button("mini_btn--more", "More", ICON_MORE, function () { menu.classList.toggle("is-open"); }));
    menu.appendChild(list);
    foot.appendChild(menu);
    foot.appendChild(button("mini_btn--expand", "Back to watch page", ICON_OPEN, expand));
    foot.appendChild(button("mini_btn--close", "Close", ICON_CLOSE, close));
  }

  function expand() {
    if (!meta) return;
    if (bound && bound.key === meta.key && bound.el.isConnected) {
      bound.el.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    navigate(watchUrl(meta));
  }

  function close() {
    var was = frame;
    clear();
    window.dispatchEvent(new CustomEvent("hugmini:close", { detail: { frame: was } }));
  }

  function clear() {
    wipe();
    if (frame) frame.remove();
    frame = null;
    meta = null;
    layout();
  }

  function applyPos() {
    var pos = null;
    try { pos = JSON.parse(localStorage.getItem(POS_KEY) || "null"); } catch (e) {}
    if (!pos) return;
    var x = Math.min(Math.max(0, pos.x), Math.max(0, innerWidth - host.offsetWidth));
    var y = Math.min(Math.max(0, pos.y), Math.max(0, innerHeight - host.offsetHeight));
    host.style.left = x + "px";
    host.style.top = y + "px";
    host.style.right = "auto";
    host.style.bottom = "auto";
  }

  function layout() {
    if (!host) return;
    if (!frame || !meta) { host.hidden = true; return; }
    host.hidden = false;
    var inline = !!(bound && bound.key === meta.key && bound.el.isConnected && visible);
    var wasInline = host.classList.contains("host--inline");
    host.classList.toggle("host--inline", inline);
    host.classList.toggle("host--mini", !inline);
    if (inline) {
      var r = bound.el.getBoundingClientRect();
      host.style.left = r.left + window.scrollX + "px";
      host.style.top = r.top + window.scrollY + "px";
      host.style.width = r.width + "px";
      host.style.height = r.height + "px";
      host.style.right = "auto";
      host.style.bottom = "auto";
    } else if (wasInline || !host.classList.contains("host--mini-set")) {
      host.style.left = host.style.top = host.style.width = host.style.height = host.style.right = host.style.bottom = "";
      host.classList.add("host--mini-set");
      applyPos();
    }
    if (!inline) host.classList.add("host--mini-set");
  }

  function ensureHost() {
    if (host) return;
    host = document.createElement("aside");
    host.id = "hug-host";
    host.className = "host";
    host.setAttribute("data-persist", "");
    host.setAttribute("aria-label", "Mini player");
    host.hidden = true;
    stage = document.createElement("div");
    stage.className = "host_stage";
    foot = document.createElement("div");
    foot.className = "mini_foot";
    host.appendChild(stage);
    host.appendChild(foot);
    document.body.appendChild(host);
    dragFoot();
    document.addEventListener("click", function (e) {
      var m = foot.querySelector(".mini_menu");
      if (m && !m.contains(e.target)) m.classList.remove("is-open");
    });
    new MutationObserver(function () {
      if (frame && !stage.contains(frame)) { frame = null; meta = null; wipe(); layout(); }
    }).observe(stage, { childList: true });
    window.addEventListener("resize", function () { layout(); });
    window.addEventListener("message", onMessage);
    timer = setInterval(function () { if (host.classList.contains("host--inline")) layout(); }, 400);
  }

  function prefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") || {}; } catch (e) { return {}; }
  }

  function controlsHere() {
    return !!(meta && !(bound && bound.key === meta.key));
  }

  var ani = null;

  function makeFrame(src, m) {
    var f = document.createElement("iframe");
    f.src = src;
    f.title = (m.title || "Anime") + " - Episode " + m.ep;
    f.setAttribute("frameborder", "0");
    f.setAttribute("scrolling", "no");
    f.referrerPolicy = "origin";
    f.allow = "autoplay *; encrypted-media *; fullscreen *; picture-in-picture *";
    f.allowFullscreen = true;
    f.addEventListener("load", function () { aniSetup(f); });
    return f;
  }

  function aniSetup(f, resume) {
    if (!f || !f.src || f.src.indexOf("https://ani.pm/") !== 0) return;
    import("/js/core/anipm.js").then(function (mod) {
      ani = mod;
      if (frame === f) mod.aniConfigure(f, { autoSkip: prefs().autoSkip, resume: resume || 0 });
    }).catch(function () {});
  }

  function nextEpisode() {
    var m = meta;
    if (!m || !m.total || m.ep >= m.total || m.merged || !m.server) return;
    var ep = Number(m.ep) + 1;
    var mine = ++nextToken;
    var p = prefs();
    var ctx = { server: m.server, language: m.lang, animeId: m.animeId, malId: m.malId, episode: ep, autoSkip: p.autoSkip ? 1 : 0, autoplay: 1 };
    Promise.all([import("/js/core/servers.js"), import("/js/core/server-check.js")]).then(function (mods) {
      if (LOOKUP[m.server]) {
        return mods[1].lookupEpisodeId({ animeId: m.animeId, malId: m.malId, episode: ep, titles: m.titles }).then(function (info) {
          if (!info || !info.episodeId) return "";
          ctx.episodeId = info.episodeId;
          return mods[0].buildEmbedUrl(ctx);
        });
      }
      return mods[0].buildEmbedUrl(ctx);
    }).then(function (src) {
      if (mine !== nextToken || meta !== m || !/^https:\/\//i.test(src || "")) return;
      var next = Object.assign({}, m, { ep: ep, time: 0 });
      mount(makeFrame(src, next), next);
    }).catch(function () {});
  }

  function loadSkipper() {
    if (skipper) return Promise.resolve(skipper);
    if (!skipperLoading) {
      skipperLoading = import("/js/features/autoskip.js").then(function (mod) {
        skipper = mod.createAutoSkipper({
          sendSeek: function (t) { if (frame) seek(frame, t); },
          goNext: nextEpisode,
          hasNext: function () { return !!(meta && meta.total && meta.ep < meta.total && !meta.merged); },
          notify: function () {}
        });
        return skipper;
      });
    }
    return skipperLoading;
  }

  function armSkip() {
    var m = meta;
    if (!m || !m.malId || !SKIP[m.server] || !prefs().autoSkip) { if (skipper) skipper.stop(); return; }
    loadSkipper().then(function (sk) {
      if (meta !== m) return;
      sk.start(m.server, function () {
        return fetch("/skip-times?malId=" + encodeURIComponent(m.malId) + "&episode=" + encodeURIComponent(m.ep), { signal: AbortSignal.timeout(12000) })
          .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
      });
    }).catch(function () {});
  }

  function onMessage(event) {
    if (!frame || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { return; } }
    if (ani && ani.isAniMessage(event)) {
      var a = ani.readAni(data);
      if (a.ready) ani.aniConfigure(frame, { autoSkip: prefs().autoSkip, resume: resumeAt });
      if (a.tick) {
        resumeAt = 0;
        tick(a.tick.time, a.tick.duration);
      }
      if (a.ended && controlsHere() && prefs().autoNext !== false) nextEpisode();
      return;
    }
    var t = readTick(data);
    if (t) {
      if (resumeAt > 0) {
        if (t.time < resumeAt - 5) { seek(frame, resumeAt); t.time = resumeAt; }
        resumeAt = 0;
      }
      tick(t.time, t.duration);
      if (skipper && skipper.active && controlsHere() && prefs().autoSkip) skipper.onTime(t.time, t.duration);
    }
    var ended = data && (data.event === "ended" || data.type === "ended" || data.event === "complete");
    if (ended && controlsHere() && prefs().autoNext !== false) nextEpisode();
  }

  function dragFoot() {
    foot.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button, a") || !host.classList.contains("host--mini")) return;
      var rect = host.getBoundingClientRect();
      var dx = e.clientX - rect.left;
      var dy = e.clientY - rect.top;
      var moved = false;
      foot.setPointerCapture(e.pointerId);
      host.classList.add("is-dragging");
      function move(ev) {
        moved = true;
        host.style.left = Math.min(Math.max(0, ev.clientX - dx), innerWidth - rect.width) + "px";
        host.style.top = Math.min(Math.max(0, ev.clientY - dy), innerHeight - rect.height) + "px";
        host.style.right = "auto";
        host.style.bottom = "auto";
      }
      function up() {
        foot.removeEventListener("pointermove", move);
        foot.removeEventListener("pointerup", up);
        foot.removeEventListener("pointercancel", up);
        host.classList.remove("is-dragging");
        if (moved) {
          var r = host.getBoundingClientRect();
          try { localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top })); } catch (e) {}
        }
      }
      foot.addEventListener("pointermove", move);
      foot.addEventListener("pointerup", up);
      foot.addEventListener("pointercancel", up);
    });
  }

  function observeBound() {
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    io = ro = null;
    if (!bound) return;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(function (entries) {
        var r = entries[0].boundingClientRect;
        var above = r.bottom < 0 || r.top > innerHeight;
        visible = entries[0].isIntersecting || !above;
        layout();
      }, { threshold: 0, rootMargin: "-80px 0px 0px 0px" });
      io.observe(bound.el);
    }
    if ("ResizeObserver" in window) {
      ro = new ResizeObserver(function () { layout(); });
      ro.observe(bound.el);
      ro.observe(document.documentElement);
    }
  }

  function bind(el, key) {
    ensureHost();
    bound = el ? { el: el, key: String(key) } : null;
    visible = true;
    observeBound();
    layout();
  }

  function unbind() {
    bound = null;
    observeBound();
    layout();
  }

  function claim(src, key) {
    if (frame && frame.src === src && meta && meta.key === String(key)) return frame;
    return null;
  }

  function mount(newFrame, m) {
    ensureHost();
    if (frame && frame !== newFrame) frame.remove();
    meta = {
      id: m.id, ep: m.ep, lang: m.lang || "", title: m.title || "", poster: m.poster || "",
      server: m.server || "", malId: m.malId || "", animeId: m.animeId || m.id, total: m.total || 0,
      titles: m.titles || [], merged: !!m.merged, key: String(m.id) + ":" + String(m.ep)
    };
    if (frame !== newFrame) {
      frame = newFrame;
      stage.appendChild(frame);
    }
    resumeAt = 0;
    buildFoot();
    wipe();
    save({ time: m.time || 0 });
    layout();
    armSkip();
    return frame;
  }

  function matches(key) {
    return !!(frame && meta && meta.key === String(key));
  }

  function restore() {
    var s = read();
    if (!s || !s.src) return;
    ensureHost();
    var f = makeFrame(s.src, s);
    mount(f, s);
    resumeAt = s.time || 0;
    save({ time: s.time || 0 });
  }

  window.HugMini = { bind: bind, unbind: unbind, claim: claim, mount: mount, matches: matches, clear: clear, tick: tick };

  window.addEventListener("pjax:leave", unbind);

  function boot() {
    ensureHost();
    if (/^\/watch(\/|$)/.test(location.pathname)) wipe(); else restore();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
