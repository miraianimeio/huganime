(function () {
  var KEY = "huganime-mini-v1";
  var POS_KEY = "huganime-mini-pos-v1";
  var onWatch = /^\/watch(\/|$)/.test(location.pathname);
  var root = null;
  var frame = null;
  var resumeAt = 0;
  var lastSave = 0;
  var dockObserver = null;

  function read() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }

  function write(state) {
    try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function wipe() {
    try { sessionStorage.removeItem(KEY); } catch (e) {}
  }

  function watchUrl(s) {
    var q = new URLSearchParams();
    q.set("id", s.id);
    q.set("ep", s.ep);
    if (s.time > 3) q.set("t", Math.floor(s.time));
    if (s.lang) q.set("d", s.lang);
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
    var msgs = [
      { event: "seek", time: time },
      { type: "seek", time: time },
      { command: "seek", time: time },
      { action: "seek", time: time },
      { method: "seek", value: time },
      { event: "command", func: "seekTo", args: [time, true] },
      { context: "player.js", version: "0.0.11", method: "setCurrentTime", value: time }
    ];
    msgs.forEach(function (m) {
      target.contentWindow.postMessage(m, origin);
      target.contentWindow.postMessage(JSON.stringify(m), origin);
    });
  }

  function publish(s) {
    if (!s || !s.src || !s.id) return;
    write({ id: s.id, ep: s.ep, lang: s.lang || "", title: s.title || "", poster: s.poster || "", src: s.src, time: s.time || 0, duration: s.duration || 0, at: Date.now() });
  }

  function tick(time, duration, force) {
    var s = read();
    if (!s) return;
    var now = Date.now();
    if (!force && now - lastSave < 2000) return;
    lastSave = now;
    s.time = time;
    if (duration > 0) s.duration = duration;
    s.at = now;
    write(s);
  }

  function clear() {
    wipe();
    if (root) { root.remove(); root = null; frame = null; }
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

  var ICON_OPEN = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var ICON_MORE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

  function detailsUrl(s) { return "/details?id=" + encodeURIComponent(s.id); }

  function buildFoot(s, onOpen, onClose) {
    var foot = document.createElement("div");
    foot.className = "mini_foot";
    var info = document.createElement("div");
    info.className = "mini_info";
    var name = document.createElement("strong");
    name.textContent = s.title || "Now playing";
    var sub = document.createElement("span");
    sub.textContent = "Episode " + s.ep + (s.lang ? " \u00b7 " + (s.lang === "dub" ? "Dub" : "Sub") : "");
    info.appendChild(name);
    info.appendChild(sub);
    foot.appendChild(info);

    var menu = document.createElement("div");
    menu.className = "mini_menu";
    var more = button("mini_btn--more", "More", ICON_MORE, function () { menu.classList.toggle("is-open"); });
    var list = document.createElement("div");
    list.className = "mini_menu_list";
    var link = document.createElement("a");
    link.href = detailsUrl(s);
    link.textContent = "Anime details";
    list.appendChild(link);
    menu.appendChild(more);
    menu.appendChild(list);
    document.addEventListener("click", function (e) { if (!menu.contains(e.target)) menu.classList.remove("is-open"); });
    foot.appendChild(menu);
    foot.appendChild(button("mini_btn--expand", "Back to watch page", ICON_OPEN, onOpen));
    foot.appendChild(button("mini_btn--close", "Close", ICON_CLOSE, onClose));
    return foot;
  }

  function applyPos() {
    var pos = null;
    try { pos = JSON.parse(localStorage.getItem(POS_KEY) || "null"); } catch (e) {}
    if (!pos) return;
    var w = root.offsetWidth, h = root.offsetHeight;
    var x = Math.min(Math.max(0, pos.x), innerWidth - w);
    var y = Math.min(Math.max(0, pos.y), innerHeight - h);
    root.style.left = x + "px";
    root.style.top = y + "px";
    root.style.right = "auto";
    root.style.bottom = "auto";
  }

  function drag(handle) {
    handle.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button")) return;
      var rect = root.getBoundingClientRect();
      var dx = e.clientX - rect.left, dy = e.clientY - rect.top;
      var moved = false;
      handle.setPointerCapture(e.pointerId);
      root.classList.add("is-dragging");
      function move(ev) {
        moved = true;
        var x = Math.min(Math.max(0, ev.clientX - dx), innerWidth - rect.width);
        var y = Math.min(Math.max(0, ev.clientY - dy), innerHeight - rect.height);
        root.style.left = x + "px";
        root.style.top = y + "px";
        root.style.right = "auto";
        root.style.bottom = "auto";
      }
      function up() {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        root.classList.remove("is-dragging");
        if (moved) {
          var r = root.getBoundingClientRect();
          try { localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top })); } catch (e) {}
        }
      }
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }

  function mountMini() {
    var s = read();
    if (!s || !s.src) return;
    root = document.createElement("aside");
    root.className = "mini";
    root.setAttribute("aria-label", "Mini player");

    var stage = document.createElement("div");
    stage.className = "mini_stage";
    if (s.poster) stage.style.backgroundImage = "url(" + JSON.stringify(s.poster) + ")";
    frame = document.createElement("iframe");
    frame.src = s.src;
    frame.title = (s.title || "Anime") + " - Episode " + s.ep;
    frame.setAttribute("frameborder", "0");
    frame.setAttribute("scrolling", "no");
    frame.referrerPolicy = "origin";
    frame.allow = "autoplay *; encrypted-media *; fullscreen *; picture-in-picture *";
    frame.allowFullscreen = true;
    stage.appendChild(frame);

    var foot = buildFoot(s, function () { location.href = watchUrl(read() || s); }, clear);
    root.appendChild(stage);
    root.appendChild(foot);
    document.body.appendChild(root);
    applyPos();
    drag(foot);
    resumeAt = s.time || 0;

    window.addEventListener("message", function (event) {
      if (!frame || event.source !== frame.contentWindow) return;
      var data = event.data;
      if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { return; } }
      var t = readTick(data);
      if (!t) return;
      if (resumeAt > 0) {
        if (t.time < resumeAt - 5) { seek(frame, resumeAt); t.time = resumeAt; }
        resumeAt = 0;
      }
      tick(t.time, t.duration);
    });
    window.addEventListener("pagehide", function () { lastSave = 0; });
  }

  function initDock() {
    var player = document.getElementById("player");
    var stage = document.getElementById("player-stage");
    if (!player || !stage || !("IntersectionObserver" in window)) return;

    var bar = null;

    function mountBar() {
      var s = read();
      if (!s) return;
      if (bar) bar.remove();
      bar = buildFoot(s, function () {
        player.scrollIntoView({ behavior: "smooth", block: "center" });
      }, function () {
        setDocked(false);
        window.dispatchEvent(new CustomEvent("hugmini:close"));
      });
      bar.classList.add("dock_bar");
      stage.appendChild(bar);
    }

    function hasVideo() { return !!stage.querySelector("iframe"); }

    function setDocked(on) {
      if (on && !hasVideo()) return;
      if (on === player.classList.contains("is-docked")) return;
      if (on) player.style.height = player.offsetHeight + "px";
      else player.style.height = "";
      if (on) mountBar();
      player.classList.toggle("is-docked", on);
    }

    dockObserver = new IntersectionObserver(function (entries) {
      var e = entries[0];
      var above = e.boundingClientRect.bottom < 0 || e.boundingClientRect.top > innerHeight;
      setDocked(!e.isIntersecting && above);
    }, { threshold: 0, rootMargin: "-80px 0px 0px 0px" });
    dockObserver.observe(player);

    new MutationObserver(function () { if (!hasVideo()) setDocked(false); }).observe(stage, { childList: true });
  }

  window.HugMini = { publish: publish, tick: tick, clear: clear };

  function boot() {
    if (onWatch) { wipe(); initDock(); }
    else mountMini();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
