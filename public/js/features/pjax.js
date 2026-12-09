(function () {
  if (window.HugNav) return;

  var INTERNAL = /^\/(home|watch|details|anime|my-list|recent|popular|completed|updated|schedule|guides|status|contact|all-anime-index)(\/[^.]*)?\/?$/;
  var KEEP_HEAD = /huganime-(theme|custom-theme|local-login)/;
  var KEEP_LINK = /(custom-theme|miniplayer)\.css/;
  var SELF = /\/js\/features\/(pjax|miniplayer)\.js/;

  var nativeAdd = EventTarget.prototype.addEventListener;
  var nativeInterval = window.setInterval;
  var tracked = [];
  var intervals = [];
  var epoch = 0;
  var token = 0;
  var currentPath = location.pathname;

  function callerIsPersistent() {
    var lines = String(new Error().stack || "").split("\n");
    for (var i = 0; i < lines.length; i++) {
      if (!/https?:\/\//.test(lines[i])) continue;
      if (/\/js\/features\/pjax\.js/.test(lines[i])) continue;
      return SELF.test(lines[i]);
    }
    return true;
  }

  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if ((this === window || this === document) && !callerIsPersistent()) tracked.push([this, type, fn, opts]);
    return nativeAdd.call(this, type, fn, opts);
  };

  window.setInterval = function () {
    var id = nativeInterval.apply(window, arguments);
    if (!callerIsPersistent()) intervals.push(id);
    return id;
  };

  function cleanup() {
    tracked.forEach(function (t) { t[0].removeEventListener(t[1], t[2], t[3]); });
    tracked = [];
    intervals.forEach(function (id) { clearInterval(id); });
    intervals = [];
  }

  function eligible(url) {
    return url.origin === location.origin && INTERNAL.test(url.pathname);
  }

  function hard(url) {
    location.assign(url);
  }

  function stamp() {
    var state = Object.assign({}, history.state || {}, { sy: window.scrollY });
    try { history.replaceState(state, ""); } catch (e) {}
  }

  function waitSheet(link) {
    return new Promise(function (resolve) {
      if (link.sheet) return resolve();
      link.addEventListener("load", resolve, { once: true });
      link.addEventListener("error", resolve, { once: true });
      setTimeout(resolve, 4000);
    });
  }

  function swapHead(doc) {
    document.title = doc.title;
    var desc = doc.querySelector('meta[name="description"]');
    var cur = document.querySelector('meta[name="description"]');
    if (desc && cur) cur.setAttribute("content", desc.getAttribute("content") || "");

    var wanted = [].slice.call(doc.head.querySelectorAll('link[rel="stylesheet"]'));
    var have = [].slice.call(document.head.querySelectorAll('link[rel="stylesheet"]'));
    var haveHref = have.map(function (l) { return l.getAttribute("href"); });
    var wantHref = wanted.map(function (l) { return l.getAttribute("href"); });
    var waits = [];

    wanted.forEach(function (l, i) {
      if (haveHref.indexOf(l.getAttribute("href")) !== -1) return;
      var n = document.createElement("link");
      n.rel = "stylesheet";
      n.href = l.getAttribute("href");
      var anchor = null;
      for (var j = i + 1; j < wanted.length && !anchor; j++) {
        anchor = document.head.querySelector('link[rel="stylesheet"][href="' + wanted[j].getAttribute("href") + '"]');
      }
      if (anchor) document.head.insertBefore(n, anchor); else document.head.appendChild(n);
      waits.push(waitSheet(n));
    });

    var oldStyles = [].slice.call(document.head.querySelectorAll("style[data-pj]"));
    doc.head.querySelectorAll("style").forEach(function (s) {
      var n = document.createElement("style");
      n.textContent = s.textContent;
      n.setAttribute("data-pj", "");
      document.head.appendChild(n);
    });

    return Promise.all(waits).then(function () {
      have.forEach(function (l) {
        var href = l.getAttribute("href");
        if (wantHref.indexOf(href) === -1 && !KEEP_LINK.test(href || "")) l.remove();
      });
      oldStyles.forEach(function (s) { s.remove(); });
    });
  }

  function runScript(node) {
    return new Promise(function (resolve) {
      var src = node.getAttribute("src");
      if (src && SELF.test(src)) return resolve();
      var el = document.createElement("script");
      if (src) {
        var abs = new URL(src, location.href).href;
        if (node.type === "module") {
          import(abs + (abs.indexOf("?") === -1 ? "?" : "&") + "pj=" + epoch).then(resolve, function (e) { console.error(e); resolve(); });
          return;
        }
        el.onload = el.onerror = function () { el.remove(); resolve(); };
        el.src = abs;
        document.body.appendChild(el);
        return;
      }
      if (node.type === "module") {
        var blob = new Blob([node.textContent], { type: "text/javascript" });
        var u = URL.createObjectURL(blob);
        import(u).then(function () { URL.revokeObjectURL(u); resolve(); }, function (e) { console.error(e); resolve(); });
        return;
      }
      el.textContent = node.textContent;
      try { document.body.appendChild(el); } catch (e) { console.error(e); }
      el.remove();
      resolve();
    });
  }

  function runAll(nodes) {
    return nodes.reduce(function (p, n) { return p.then(function () { return runScript(n); }); }, Promise.resolve());
  }

  function swap(doc, finalUrl, push, savedY) {
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pjax:leave"));
    stamp();
    cleanup();
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.style.paddingRight = "";
    epoch++;

    var headScripts = [].slice.call(doc.head.querySelectorAll("script:not([src])")).filter(function (s) { return !KEEP_HEAD.test(s.textContent); });
    var bodyScripts = [].slice.call(doc.body.querySelectorAll("script"));
    var scripts = headScripts.concat(bodyScripts);

    return swapHead(doc).then(function () {
      if (push) history.pushState({ sy: 0 }, "", finalUrl);
      currentPath = new URL(finalUrl, location.href).pathname;

      document.body.className = doc.body.className;
      [].slice.call(document.body.children).forEach(function (c) {
        if (!c.hasAttribute("data-persist")) c.remove();
      });
      var frag = document.createDocumentFragment();
      [].slice.call(doc.body.childNodes).forEach(function (n) {
        var c = document.importNode(n, true);
        if (c.querySelectorAll) c.querySelectorAll("script").forEach(function (s) { s.remove(); });
        if (c.nodeName === "SCRIPT") return;
        frag.appendChild(c);
      });
      document.body.insertBefore(frag, document.body.firstChild);

      window.scrollTo(0, push ? 0 : savedY || 0);
      return runAll(scripts);
    }).then(function () {
      document.dispatchEvent(new Event("DOMContentLoaded"));
      window.dispatchEvent(new Event("load"));
      window.dispatchEvent(new Event("pjax:ready"));
      if (!push) window.scrollTo(0, savedY || 0);
      var hash = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (push && hash) hash.scrollIntoView();
    });
  }

  function bar(on) {
    var el = document.getElementById("pj-bar");
    if (!el && on) {
      el = document.createElement("div");
      el.id = "pj-bar";
      el.setAttribute("data-persist", "");
      document.body.appendChild(el);
    }
    if (!el) return;
    if (on) { el.className = "is-on"; return; }
    el.className = "is-done";
    setTimeout(function () { el.className = ""; }, 300);
  }

  function load(href, push, savedY) {
    var url = new URL(href, location.href);
    if (!eligible(url)) return hard(url.href);
    var mine = ++token;
    bar(true);
    fetch(url.href, { credentials: "same-origin", headers: { "X-Requested-With": "pjax" } }).then(function (res) {
      if (mine !== token) return null;
      var type = res.headers.get("content-type") || "";
      if (!res.ok || type.indexOf("text/html") === -1) { hard(url.href); return null; }
      return res.text().then(function (text) { return { text: text, url: res.url }; });
    }).then(function (got) {
      if (!got || mine !== token) return;
      var doc = new DOMParser().parseFromString(got.text, "text/html");
      if (!doc.querySelector('script[src$="/js/features/pjax.js"]')) { hard(url.href); return; }
      var final = new URL(got.url);
      if (!eligible(final)) { hard(final.href); return; }
      return swap(doc, final.pathname + final.search + final.hash, push, savedY).then(function () { bar(false); });
    }).catch(function (e) {
      console.error(e);
      bar(false);
      hard(url.href);
    });
  }

  window.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    var url = new URL(a.href, location.href);
    if (!eligible(url)) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    e.preventDefault();
    if (url.href === location.href) return;
    load(url.href, true);
  });

  window.addEventListener("popstate", function (e) {
    if (location.pathname === currentPath) return;
    load(location.href, false, e.state && e.state.sy);
  });

  try { history.scrollRestoration = "manual"; } catch (e) {}

  window.HugNav = {
    go: function (href) {
      var url = new URL(href, location.href);
      if (eligible(url)) load(url.href, true); else hard(url.href);
    }
  };
})();
