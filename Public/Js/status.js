// Status page: reads /status-data (see status.js on the server) and draws the headline, the four cards and one row per service (Website, the four servers, AI Service).
// Everything shown comes from real checks; nothing here is made up or filled in when the server has no data.
(() => {
  "use strict";

  const ENDPOINT = "/status-data";
  const POLL_MS = 30000;        // when everything is settled
  const QUICK_MS = 3000;        // while the first checks are running
  const RETRY_MS = 10000;       // after a failed request

  const $ = (id) => document.getElementById(id);
  const list = $("st-list");
  const tip = $("st-tip");
  if (!list || !tip) return;

  const WORD = { up: "Operational", degraded: "Degraded", down: "Down", unknown: "Checking\u2026" };

  let data = null;        // last good answer from the server
  let failed = false;     // the last request failed
  let skew = 0;           // server clock minus this browser's clock
  let lastSig = "";
  let pollTimer = 0;
  const opened = new Set();   // ids of the servers whose details are open (kept across refreshes)

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const fmtMs = (ms) => (ms == null ? "" : ms < 1000 ? ms + "ms" : (ms / 1000).toFixed(1) + "s");

  function ago(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 10) return "just now";
    if (s < 60) return s + "s ago";
    const m = Math.floor(s / 60);
    return m < 60 ? m + "m ago" : Math.floor(m / 60) + "h ago";
  }

  function every(ms) {
    if (ms < 60000) return Math.round(ms / 1000) + " seconds";
    const m = Math.round(ms / 60000);
    return m === 1 ? "minute" : m + " minutes";
  }

  /* ---------------------------------------------------------------- headline */

  function renderHero() {
    const eyebrow = $("st-eyebrow");
    const dot = $("st-eyebrow-dot");
    const title = $("st-title");
    const lead = $("st-lead");
    const set = (state, e, t, l) => {
      dot.dataset.state = state;
      eyebrow.textContent = e;
      title.textContent = t;
      lead.textContent = l;
    };

    // the server can't be reached: never keep announcing an old "everything's running"
    if (failed) {
      return set("down", "Status", "Can't reach the server.", data
        ? "The results below are the last ones received and may be out of date. It will try again in a few seconds."
        : "This page couldn't load the checks. It will try again in a few seconds.");
    }
    if (!data) return;

    // wait for the first full round of checks, so the headline never reports on half the results
    if (!data.lastRunAt) return set("unknown", "Status", "Checking\u2026", "Running the first checks. This takes a few seconds.");

    if (data.offline) {
      return set("down", "Outage", "Can't reach outside services.", "None of the outside services answered. The HugAnime server is up, so this is most likely a connection problem on the server's side.");
    }

    const issues = data.issues || [];
    if (!issues.length) {
      return set("up", "All systems", "Everything's running.", "The website, the streaming servers and the AI Service all passed their latest check.");
    }

    const down = issues.filter((i) => i.state === "down");
    const text = issues.slice(0, 3).map((i) => i.text);
    if (issues.length > 3) text.push(`${issues.length - 3} more ${issues.length - 3 === 1 ? "issue" : "issues"}.`);
    const leadText = text.join(" ");

    if (down.length && data.servers.every((s) => s.state === "down")) return set("down", "Outage", "No server is working.", leadText);
    if (down.length) return set("down", "Partial outage", "Some things are down.", leadText);
    set("degraded", "Degraded", "Running with issues.", leadText);
  }

  /* ---------------------------------------------------------------- cards */

  function setCard(id, state, value, word) {
    const card = $(id);
    if (!card) return;
    card.dataset.state = state;
    card.querySelector(".st_card-value").textContent = value;
    card.querySelector(".st_card-state").textContent = word;
  }

  function groupCard(id, items) {
    const known = data && data.lastRunAt && items ? items.filter((s) => s.state !== "unknown") : [];
    if (!known.length) return setCard(id, "unknown", "\u2013", failed && !data ? "No data" : "Checking\u2026");

    const up = known.filter((s) => s.state === "up").length;
    const down = known.filter((s) => s.state === "down").length;
    const slow = known.filter((s) => s.state === "degraded").length;
    const value = `${up}/${items.length}`;
    if (down === known.length) return setCard(id, "down", value, "Down");
    if (down) return setCard(id, "down", value, "Partial outage");
    if (slow) return setCard(id, "degraded", value, "Degraded");
    setCard(id, "up", value, "Operational");
  }

  function renderCards() {
    groupCard("st-card-website", data && data.website);
    groupCard("st-card-streaming", data && data.servers);
    groupCard("st-card-ai", data && data.ai);
    // the page itself was just served by the HugAnime server, so if the request for the checks worked it is up
    if (failed) setCard("st-card-server", "down", "Offline", "Unreachable");
    else if (data) setCard("st-card-server", "up", "Live", "Operational");
  }

  /* ---------------------------------------------------------------- "checked 40s ago" */

  function elapsed() {
    return data && data.lastRunAt ? Date.now() + skew - data.lastRunAt : 0;
  }

  function renderLive() {
    const dot = $("st-live-dot");
    const text = $("st-live-text");
    if (failed) {
      dot.dataset.state = "down";
      text.textContent = "Can't reach the server";
      return;
    }
    if (!data || data.checking || !data.lastRunAt) {
      dot.dataset.state = "checking";
      text.textContent = "Checking now\u2026";
      return;
    }
    // far past the usual interval: the checks have stopped, so don't claim everything is fresh
    const stale = elapsed() > data.intervalMs * 3 + 30000;
    dot.dataset.state = stale ? "degraded" : "up";
    text.textContent = (stale ? "Last check " : "Checked ") + ago(elapsed());
  }

  // "last checked" inside the open details
  function renderAgo() {
    if (!data || !data.lastRunAt) return;
    for (const node of list.querySelectorAll("[data-ago]")) node.textContent = ago(elapsed());
  }

  /* ---------------------------------------------------------------- rows */

  function barState(h) {
    if (!h) return "none";
    if (h.down / h.n >= 0.05) return "down";                 // a real outage
    if (h.down > 0 || h.slow / h.n >= 0.05) return "degraded"; // a few failed checks, or slow a lot of the time
    return "up";
  }

  const pct = (h) => Math.floor(((h.n - h.down) / h.n) * 1000) / 10;   // rounded down so it is never overstated

  function dayLabel(key) {
    try {
      return new Date(key + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    } catch {
      return key;
    }
  }

  function uptimeOf(server) {
    let n = 0;
    let down = 0;
    let days = 0;
    for (const h of server.history) {
      if (!h) continue;
      n += h.n;
      down += h.down;
      days++;
    }
    return { n, down, days, text: n ? `${Math.floor(((n - down) / n) * 1000) / 10}%` : "No history yet" };
  }

  function barsFor(server, days) {
    const wrap = el("span", "st_bars");
    wrap.setAttribute("role", "img");
    server.history.forEach((h, i) => {
      const bar = el("span", "st_bar");
      bar.dataset.state = barState(h);
      bar.dataset.title = dayLabel(days[i]);
      bar.dataset.sub = h
        ? [`${pct(h)}% uptime`, `${h.n} ${h.n === 1 ? "check" : "checks"}`, h.down ? `${h.down} failed` : "", h.slow ? `${h.slow} slow` : ""].filter(Boolean).join(" \u00b7 ")
        : "No checks this day";
      wrap.append(bar);
    });
    const up = uptimeOf(server);
    wrap.setAttribute("aria-label", up.n ? `${server.name}: ${up.text} uptime over the ${up.days} ${up.days === 1 ? "day" : "days"} recorded` : `${server.name}: no history yet`);
    return wrap;
  }

  function meta(state, ms, note) {
    if (state === "up") return fmtMs(ms);
    if (state === "degraded") return [note, fmtMs(ms)].filter(Boolean).join(" \u00b7 ");
    if (state === "down") return note;
    return "";
  }

  function fact(label, value, wide) {
    const box = el("div", wide ? "st_fact st_fact--wide" : "st_fact");
    box.append(el("dt", "", label), el("dd", "", value));
    return box;
  }

  function detailFor(server) {
    const box = el("div", "st_detail");
    box.id = `st-detail-${server.id}`;
    box.hidden = !opened.has(server.id);

    const isServer = server.kind === "server";
    if (server.description) {
      box.append(el("p", "st_about-title", "What it does"), el("p", "st_about", server.description));
    }

    const facts = el("dl", "st_facts");
    facts.append(fact("Status", `${WORD[server.state] || WORD.unknown}${server.state !== "up" && server.note ? " \u00b7 " + server.note : ""}`));
    facts.append(fact(isServer ? "Ping" : "Average response", server.ms != null ? fmtMs(server.ms) : "\u2013"));
    facts.append(fact("Uptime, 30 days", uptimeOf(server).text));
    const checked = fact("Last checked", data.lastRunAt ? ago(elapsed()) : "\u2013");
    checked.querySelector("dd").dataset.ago = "";
    facts.append(checked);
    if (server.codeName) facts.append(fact("Also called", server.codeName));
    facts.append(fact(isServer ? "Player address" : "What is checked", server.address, true));
    box.append(facts);

    if (server.issue && (server.state === "down" || server.state === "degraded")) {
      const issue = el("p", "st_issue", server.issue);
      issue.dataset.state = server.state;
      box.append(issue);
    }

    box.append(el("p", "st_deps-title", isServer ? "Depends on" : "Parts checked"));
    for (const part of server.components) {
      const row = el("div", "st_dep");
      row.dataset.state = part.state;
      const dot = el("span", "st_dep-dot");
      dot.dataset.state = part.state;
      const label = part.required ? part.name : `${part.name} (optional)`;
      const state = el("span", "st_dep-state", [WORD[part.state] || WORD.unknown, part.state === "down" ? part.note : fmtMs(part.ms)].filter(Boolean).join(" \u00b7 "));
      state.dataset.state = part.state;
      row.append(dot, el("span", "st_dep-name", label), el("span", "st_dep-detail", part.detail), state);
      box.append(row);
    }
    return box;
  }

  function rowFor(server) {
    const item = el("li", "st_item");

    const button = el("button", "st_row");
    button.type = "button";
    button.dataset.id = server.id;
    button.setAttribute("aria-expanded", String(opened.has(server.id)));
    button.setAttribute("aria-controls", `st-detail-${server.id}`);

    const info = el("span", "st_row-info");
    info.append(el("span", "st_row-name", server.name), el("span", "st_row-detail", server.provider));

    const state = el("span", "st_row-state");
    const word = el("span", "st_row-word", WORD[server.state] || WORD.unknown);
    word.dataset.state = server.state;
    state.append(word, el("span", "st_row-meta", meta(server.state, server.ms, server.note)));

    button.append(info, barsFor(server, data.days), state, el("span", "st_chev"));
    item.append(button, detailFor(server));
    return item;
  }

  // every row of the Services list; an older server without `services` still shows its servers
  const rows = () => data.services || data.servers;

  function renderList() {
    const sig = JSON.stringify([data.days, rows()]);
    if (sig === lastSig) return;
    lastSig = sig;
    hideTip();

    // a refresh rebuilds the rows, so keep the keyboard focus where it was
    const focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest(".st_row") : null;
    const focusId = focused ? focused.dataset.id : "";

    list.replaceChildren(...rows().map(rowFor));

    if (focusId) {
      const again = Array.from(list.querySelectorAll(".st_row")).find((b) => b.dataset.id === focusId);
      if (again) again.focus({ preventScroll: true });
    }

    const note = $("st-note");
    if (note) note.textContent = `Select a service for more details. Checks run from the HugAnime server about every ${every(data.intervalMs)}. Each bar is one day (UTC), newest on the right.`;
  }

  list.addEventListener("click", (e) => {
    const button = e.target.closest ? e.target.closest(".st_row") : null;
    if (!button) return;
    const id = button.dataset.id;
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    const detail = $(`st-detail-${id}`);
    if (detail) detail.hidden = !open;
    if (open) opened.add(id);
    else opened.delete(id);
    renderAgo();
  });

  /* ---------------------------------------------------------------- tooltip for a bar */

  function showTip(bar) {
    tip.replaceChildren(el("strong", "", bar.dataset.title || ""), el("span", "", bar.dataset.sub || ""));
    tip.hidden = false;
    const r = bar.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const top = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function hideTip() {
    tip.hidden = true;
  }

  list.addEventListener("pointerover", (e) => {
    const bar = e.target.closest ? e.target.closest(".st_bar") : null;
    if (bar) showTip(bar);
  });
  list.addEventListener("pointerout", hideTip);
  document.addEventListener("scroll", hideTip, { passive: true });
  document.addEventListener("pointerdown", (e) => { if (!(e.target.closest && e.target.closest(".st_bar"))) hideTip(); });

  /* ---------------------------------------------------------------- loading */

  function render() {
    renderHero();
    renderCards();
    renderLive();
    if (data) {
      renderList();
      renderAgo();
    }
  }

  function schedule() {
    clearTimeout(pollTimer);
    const settling = !data || data.checking || !data.lastRunAt;
    pollTimer = setTimeout(load, failed ? RETRY_MS : settling ? QUICK_MS : POLL_MS);
  }

  async function load() {
    clearTimeout(pollTimer);
    try {
      const res = await fetch(ENDPOINT, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (!Array.isArray(json && json.servers) || !Array.isArray(json.days)) throw new Error("Unexpected answer");
      data = json;
      skew = json.now - Date.now();
      failed = false;
    } catch (error) {
      console.warn("Status: could not load the checks:", error);
      failed = true;
    }
    render();
    if (!document.hidden) schedule();
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) load();   // coming back to the tab: refresh right away
  });

  setInterval(() => { if (!document.hidden) { renderLive(); renderAgo(); } }, 10000);

  load();
})();
