import { catalog } from "../core/api-client.js";
import { persistentCache } from "../core/storage.js";
import { friendlyError, reportUiError } from "../core/errors.js";
import { lookupEpisodeId } from "../core/server-check.js";
import { buildEmbedUrl } from "../core/servers.js";
import { MERGED_SEASONS } from "../features/merged-seasons.js";

const $ = (id) => document.getElementById(id);
const LIST_KEY = "huganime-list";
const LANG_KEY = "huganime-lang";
const LOGO_KEY = "huganime-logos-v1";
const LOGO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGO_HOST = /^https:\/\/image\.tmdb\.org\//;
const ANIZIP = "https://api.ani.zip/mappings";
const JIKAN = "https://api.jikan.moe/v4";
const RANGE_SIZE = 50;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATUS = { RELEASING: "Airing", FINISHED: "Finished", NOT_YET_RELEASED: "Not yet aired", CANCELLED: "Cancelled", HIATUS: "On hiatus" };
const SEASONS = { WINTER: "Winter", SPRING: "Spring", SUMMER: "Summer", FALL: "Fall" };
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const connection = navigator.connection || {};
const SAVE_DATA = Boolean(connection.saveData) || /(^|-)2g$/.test(connection.effectiveType || "");

const ICON_STAR = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3.612 15.443c-.386.198-.824-.149-.746-.592l.83-4.73L.173 6.765c-.329-.314-.158-.888.283-.95l4.898-.696L7.538.792c.197-.39.73-.39.927 0l2.184 4.327 4.898.696c.441.062.612.636.282.95l-3.522 3.356.83 4.73c.078.443-.36.79-.746.592L8 13.187l-4.389 2.256z"/></svg>';
const ICON_MIC = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z"/><path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5z"/></svg>';
const ICON_CC = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2 2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm3.027 4.002c-.83 0-1.319.642-1.319 1.753v.743c0 1.107.48 1.727 1.319 1.727.69 0 1.138-.435 1.186-1.05H7.36v.114c-.057 1.147-1.028 1.938-2.342 1.938-1.613 0-2.518-1.028-2.518-2.729v-.747C2.5 6.051 3.414 5 5.018 5c1.318 0 2.29.813 2.342 2.002H6.213c-.048-.615-.496-1.05-1.186-1.05Zm6.5 0c-.83 0-1.319.642-1.319 1.753v.743c0 1.107.48 1.727 1.319 1.727.69 0 1.138-.435 1.186-1.05H13.86v.114c-.057 1.147-1.028 1.938-2.342 1.938-1.613 0-2.518-1.028-2.518-2.729v-.747c0-1.7.914-2.751 2.518-2.751 1.318 0 2.29.813 2.342 2.002h-1.147c-.048-.615-.497-1.05-1.186-1.05Z"/></svg>';

const state = {
  id: 0,
  anime: null,
  total: 0,
  details: new Map(),
  flags: new Map(),
  dub: 0,
  sortDesc: false,
  compact: false,
  hideFiller: false,
  find: "",
  range: -1,
  rangesFor: -1,
  tab: "episodes"
};

const els = {
  root: $("dt"),
  bg: $("dt-bg"),
  video: $("dt-video"),
  back: $("dt-back"),
  poster: $("dt-poster"),
  info: $("dt-info"),
  side: $("dt-side"),
  slot: $("dt-details-slot"),
  logo: $("dt-logo"),
  title: $("dt-title"),
  chips: $("dt-chips"),
  descBox: $("dt-desc-box"),
  desc: $("dt-desc"),
  more: $("dt-more"),
  watch: $("dt-watch"),
  watchText: $("dt-watch-text"),
  list: $("dt-list"),
  share: $("dt-share"),
  al: $("dt-al"),
  mal: $("dt-mal"),
  sound: $("dt-sound"),
  tabs: $("dt-tabs"),
  countEpisodes: $("dt-count-episodes"),
  countRelated: $("dt-count-related"),
  find: $("dt-find"),
  sort: $("dt-sort"),
  view: $("dt-view"),
  filler: $("dt-filler"),
  fillerCount: $("dt-filler-count"),
  legend: $("dt-legend"),
  ranges: $("dt-ranges"),
  eps: $("dt-eps"),
  empty: $("dt-empty"),
  related: $("dt-related"),
  relatedEmpty: $("dt-related-empty"),
  similar: $("dt-similar"),
  similarEmpty: $("dt-similar-empty"),
  error: $("dt-error")
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function safeUrl(url) {
  return /^https?:\/\//i.test(url || "") ? url : "";
}

function slugify(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function formatDate(d) {
  if (!d?.year) return "?";
  return [d.month ? MONTHS[d.month - 1] : "", d.day ? d.day + "," : "", d.year].filter(Boolean).join(" ");
}

function formatAired(value) {
  const time = Date.parse(value);
  if (!time) return "";
  const d = new Date(time);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function pretty(value) {
  const text = String(value || "").replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function countryName(code) {
  if (!code) return "";
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code; } catch { return code; }
}

function readList() {
  try { return JSON.parse(localStorage.getItem(LIST_KEY) || "[]"); } catch { return []; }
}

const inList = (id) => readList().some((x) => String(x.id) === String(id));

function toggleList(item) {
  try {
    const list = readList();
    const existing = list.find((x) => String(x.id) === String(item.id));
    const rest = list.filter((x) => String(x.id) !== String(item.id));
    if (!existing) rest.unshift({ ...item, completed: false, completedAt: null });
    localStorage.setItem(LIST_KEY, JSON.stringify(rest));
  } catch {  }
}

function watchHref(episode) {
  const a = state.anime;
  const slug = slugify(a?.displayTitle || "");
  return slug ? `/watch/${slug}/ep-${episode}?id=${state.id}` : `/watch?id=${state.id}&ep=${episode}`;
}

function resumeEpisode() {
  try {
    const history = JSON.parse(localStorage.getItem("watchHistory") || "[]");
    const hit = history.find((x) => String(x.id) === String(state.id));
    const ep = Number(hit?.episode || hit?.ep);
    return ep > 0 ? ep : 0;
  } catch {
    return 0;
  }
}

function paintBackground() {
  const a = state.anime;
  const banner = safeUrl(a.banner);
  const image = banner || safeUrl(a.cover);
  if (!image) return;
  els.bg.style.backgroundImage = `url(${JSON.stringify(image)})`;
  els.bg.classList.toggle("dt_bg--cover", !banner);
}

function paintHead() {
  const a = state.anime;
  document.title = `${a.displayTitle} | HugAnime`;
  els.title.textContent = a.displayTitle;

  const cover = safeUrl(a.cover);
  if (cover) {
    els.poster.src = cover;
    els.poster.alt = a.displayTitle;
    els.poster.hidden = false;
  }

  els.chips.replaceChildren();
  const chip = (html, text) => {
    const li = el("li");
    if (html) li.innerHTML = html;
    if (text) li.append(text);
    els.chips.append(li);
  };
  if (a.score) chip(ICON_STAR, a.score.toFixed(1));
  if (a.year) chip("", String(a.year));
  const eps = a.episodes || a.availableEpisodes;
  if (eps) chip("", `${eps} Episodes`);
  if (a.format) chip("", a.format);
  for (const genre of a.genres.slice(0, 3)) chip("", genre);

  els.desc.textContent = a.description || "No description yet.";
  requestAnimationFrame(() => {
    els.more.hidden = els.desc.scrollHeight <= els.desc.clientHeight + 2 && !els.descBox.classList.contains("is-open");
  });

  els.al.href = safeUrl(a.url) || `https://anilist.co/anime/${a.id}`;
  els.al.hidden = false;
  if (a.malId) {
    els.mal.href = `https://myanimelist.net/anime/${a.malId}`;
    els.mal.hidden = false;
  }

  const resume = resumeEpisode();
  els.watch.href = watchHref(resume || 1);
  els.watchText.textContent = resume > 1 ? `Continue EP ${resume}` : "Watch now";

  paintListButton();
}

function paintListButton() {
  const saved = inList(state.id);
  els.list.setAttribute("aria-pressed", String(saved));
  els.list.setAttribute("aria-label", saved ? "In my list" : "Add to list");
  els.list.title = saved ? "In my list" : "Add to list";
  els.list.querySelector("i").className = saved ? "fa-solid fa-check" : "fa-solid fa-plus";
}

function infoRow(label, valueNode) {
  if (!valueNode) return;
  const row = el("div");
  row.append(el("dt", "", label));
  const dd = el("dd");
  if (typeof valueNode === "string") dd.textContent = valueNode;
  else dd.append(valueNode);
  row.append(dd);
  els.info.append(row);
}

function linkText(text, href) {
  const a = el("a", "dt_link", text);
  a.href = href;
  return a;
}

function paintInfo() {
  const a = state.anime;
  els.info.replaceChildren();
  infoRow("Format", a.format);
  infoRow("Episodes", a.episodes ? String(a.episodes) : a.availableEpisodes ? String(a.availableEpisodes) : "");
  infoRow("Duration", a.duration ? `${a.duration} min per episode` : "");
  const start = formatDate(a.startDate);
  const end = a.status === "RELEASING" || !a.endDate?.year ? "?" : formatDate(a.endDate);
  infoRow("Aired", a.startDate?.year ? `${start} – ${end}` : "");
  infoRow("Score", a.score ? `${a.score.toFixed(1)} / 10` : "");
  infoRow("Studio", a.studios.join(", "));
  if (a.season) infoRow("Season", linkText(SEASONS[a.season] || pretty(a.season), `/all-anime-index?season=${encodeURIComponent(a.season)}`));
  infoRow("Status", STATUS[a.status] || pretty(a.status));
  infoRow("Source", pretty(a.source));
  infoRow("Country", countryName(a.country));

  if (a.tags.length || a.genres.length) {
    const box = el("div", "dt_tagbox");
    const names = [...new Set([...a.genres, ...a.tags])];
    const shown = names.slice(0, 12);
    const tagNode = (name) => (a.genres.includes(name) ? linkText(name, `/all-anime-index?genre=${encodeURIComponent(name)}`) : el("span", "", name));
    for (const name of shown) box.append(tagNode(name));
    if (names.length > shown.length) {
      const more = el("button", "dt_tag-more", `+${names.length - shown.length} more`);
      more.type = "button";
      more.addEventListener("click", () => {
        more.remove();
        for (const name of names.slice(shown.length)) box.append(tagNode(name));
      });
      box.append(more);
    }
    infoRow("Tags", box);
  }

  if (a.title?.native) infoRow("Native", a.title.native);
  const alt = [...new Set([a.title?.romaji, a.title?.english, ...a.synonyms].filter((t) => t && t !== a.displayTitle && t !== a.title?.native))].slice(0, 6);
  if (alt.length) {
    const box = el("div", "dt_alt");
    for (const name of alt) box.append(el("span", "", name));
    infoRow("Also known as", box);
  }
}

async function paintLogo() {
  const a = state.anime;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(LOGO_KEY) || "{}") || {}; } catch { cache = {}; }
  const key = String(a.id);
  const hit = cache[key];
  const fresh = Array.isArray(hit) && Date.now() - hit[1] < LOGO_TTL_MS;
  let url = fresh ? hit[0] : "";
  if (!fresh) {
    try {
      const res = await fetch("/anime-logos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ id: a.id, format: a.format, titles: [a.title?.english, a.title?.romaji].filter(Boolean) }] })
      });
      if (!res.ok) return;
      const json = await res.json();
      if (!json.enabled) return;
      url = json.logos?.[key] || "";
      cache[key] = [url, Date.now()];
      try { localStorage.setItem(LOGO_KEY, JSON.stringify(cache)); } catch {  }
    } catch {
      return;
    }
  }
  if (!LOGO_HOST.test(url)) return;
  const img = el("img", "dt_logo");
  img.alt = a.displayTitle;
  img.decoding = "async";
  img.addEventListener("load", () => {
    els.logo.replaceChildren(img);
    els.logo.hidden = false;
    els.root.classList.add("has-logo");
  });
  img.src = url;
}

function languageOrder() {
  let lang = "dub";
  try { lang = localStorage.getItem(LANG_KEY) === "sub" ? "sub" : "dub"; } catch {  }
  return lang;
}

function firstPart() {
  const parts = MERGED_SEASONS[state.id]?.parts;
  const part = parts?.[0];
  return part ? { animeId: part.id, malId: part.malId } : { animeId: state.id, malId: state.anime.malId || "" };
}

function trailerUrl(trailer) {
  if (!trailer?.id || !/^[\w-]{3,40}$/.test(trailer.id)) return "";
  if (trailer.site === "youtube") {
    return "https://www.youtube-nocookie.com/embed/" + trailer.id +
      "?autoplay=1&mute=1&controls=0&loop=1&playlist=" + trailer.id +
      "&modestbranding=1&rel=0&playsinline=1&disablekb=1&iv_load_policy=3&fs=0";
  }
  if (trailer.site === "dailymotion") {
    return "https://www.dailymotion.com/embed/video/" + trailer.id +
      "?autoplay=1&mute=1&controls=0&queue-enable=false&ui-logo=0&sharing-enable=false";
  }
  return "";
}

async function episodeOneSource() {
  const a = state.anime;
  const part = firstPart();
  const titles = [a.title?.english, a.title?.romaji, a.title?.native, ...a.synonyms];
  const info = await lookupEpisodeId({ animeId: part.animeId, malId: part.malId, episode: 1, titles }).catch(() => null);
  if (!info?.episodeId) return "";
  let language = languageOrder();
  if (language === "dub" && info.hasDub === false) language = "sub";
  if (language === "sub" && info.hasSub === false && info.hasDub) language = "dub";
  return buildEmbedUrl({ server: "vs2", language, episodeId: info.episodeId, autoSkip: 0, autoplay: 0 });
}

let frame = null;
let frameSrc = "";

function mountFrame(src, title) {
  frameSrc = src;
  frame = document.createElement("iframe");
  frame.title = title;
  frame.tabIndex = -1;
  frame.setAttribute("scrolling", "no");
  frame.setAttribute("frameborder", "0");
  frame.referrerPolicy = "origin";
  frame.allow = "autoplay *; encrypted-media *; fullscreen *; picture-in-picture *";
  frame.addEventListener("load", () => els.video.classList.add("is-playing"));
  frame.src = src;
  els.video.replaceChildren(frame);
  els.sound.hidden = false;
}

function unmountFrame() {
  if (!frame) return;
  frame.src = "about:blank";
  frame.remove();
  frame = null;
  els.video.classList.remove("is-playing");
}

async function startBanner() {
  if (REDUCED || SAVE_DATA) return;
  const a = state.anime;
  let src = "";
  let title = `${a.displayTitle} - Episode 1`;
  try { src = await episodeOneSource(); } catch {  }
  if (!src) {
    src = trailerUrl(a.trailer);
    title = `${a.displayTitle} - Trailer`;
  }
  if (!src) return;
  mountFrame(src, title);

  const hero = $("dt-hero");
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !frame) mountFrame(frameSrc, title);
    else if (!entry.isIntersecting && frame) unmountFrame();
  }, { rootMargin: "80px" }).observe(hero);
}

async function loadAnizip(part, offset) {
  const key = `anizip_${part.animeId}`;
  let episodes = null;
  const cached = persistentCache.get(key);
  if (cached?.data && Date.now() - cached.savedAt < 3 * 3600 * 1000) episodes = cached.data;
  if (!episodes) {
    try {
      const res = await fetch(`${ANIZIP}?anilist_id=${encodeURIComponent(part.animeId)}`, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("ani.zip HTTP " + res.status);
      const json = await res.json();
      episodes = {};
      for (const [k, e] of Object.entries(json.episodes || {})) {
        if (!/^\d+$/.test(k)) continue;
        episodes[k] = {
          title: e.title?.en || e.title?.["x-jat"] || "",
          synopsis: String(e.overview || e.summary || "").replace(/\s+/g, " ").trim(),
          thumb: e.image || "",
          aired: e.airDateUtc || e.airDate || e.airdate || ""
        };
      }
      persistentCache.set(key, episodes);
    } catch (error) {
      console.warn("Could not load ani.zip episode details:", error);
      return 0;
    }
  }
  let count = 0;
  for (const [k, d] of Object.entries(episodes)) {
    const n = Number(k) + offset;
    const cur = state.details.get(n) || {};
    state.details.set(n, {
      title: cur.title || d.title || "",
      synopsis: cur.synopsis || d.synopsis || "",
      thumb: cur.thumb || d.thumb || "",
      aired: cur.aired || d.aired || ""
    });
    count += 1;
  }
  return count;
}

function loadStreamingEpisodes() {
  for (const e of state.anime.streamingEpisodes) {
    const m = /^Episode\s+(\d+)\s*[-–:]\s*(.*)$/i.exec(e.title || "");
    if (!m) continue;
    const n = Number(m[1]);
    const cur = state.details.get(n) || {};
    state.details.set(n, { title: cur.title || m[2], synopsis: cur.synopsis || "", thumb: cur.thumb || e.thumbnail || "", aired: cur.aired || "" });
  }
}

async function loadFlags() {
  const malId = state.anime.malId;
  if (!malId || MERGED_SEASONS[state.id]) return;
  const key = `jikan_flags_${malId}`;
  const cached = persistentCache.get(key);
  if (cached?.data) {
    for (const [n, f] of Object.entries(cached.data)) state.flags.set(Number(n), f);
    paintEpisodes();
    if (Date.now() - cached.savedAt < 6 * 3600 * 1000) return;
  }
  const collected = {};
  try {
    for (let page = 1; page <= 12; page++) {
      const res = await fetch(`${JIKAN}/anime/${malId}/episodes?page=${page}`, { headers: { Accept: "application/json" } });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500)); page -= 1; continue; }
      if (!res.ok) throw new Error("Jikan HTTP " + res.status);
      const json = await res.json();
      for (const ep of json.data || []) {
        const n = Number(ep.mal_id);
        if (!n) continue;
        if (ep.filler) collected[n] = "filler";
        else if (ep.recap) collected[n] = "recap";
      }
      if (!json.pagination?.has_next_page) break;
      await new Promise((r) => setTimeout(r, 450));
    }
    persistentCache.set(key, collected);
    state.flags.clear();
    for (const [n, f] of Object.entries(collected)) state.flags.set(Number(n), f);
    paintEpisodes();
  } catch (error) {
    console.warn("Could not load filler info:", error);
  }
}

async function loadDubCount(attempt = 0) {
  const a = state.anime;
  try {
    const res = await fetch("/dub-counts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ id: String(a.id), malId: a.malId ? String(a.malId) : "", titles: [a.title?.english, a.title?.romaji].filter(Boolean) }] })
    });
    if (!res.ok) return;
    const answer = (await res.json()).counts?.[String(a.id)];
    if (answer?.state === "ready") {
      state.dub = Number(answer.dub) || 0;
      paintEpisodes();
    } else if (answer?.state === "pending" && attempt < 8) {
      setTimeout(() => loadDubCount(attempt + 1), 6000);
    }
  } catch {  }
}

function computeTotal() {
  const a = state.anime;
  const parts = MERGED_SEASONS[state.id]?.parts;
  if (parts) return parts.reduce((sum, p) => sum + p.episodes, 0);
  let total = a.availableEpisodes || a.episodes || 0;
  const known = Math.max(0, ...state.details.keys());
  if (!total || (a.status !== "RELEASING" && known > total)) total = Math.max(total, known);
  if (a.status === "RELEASING" && a.availableEpisodes === null) total = Math.max(total, known);
  return total;
}

function visibleNumbers() {
  const all = [];
  for (let n = 1; n <= state.total; n++) all.push(n);
  const q = state.find.trim().toLowerCase();
  let list = all.filter((n) => {
    if (state.hideFiller && state.flags.get(n) === "filler") return false;
    if (!q) return true;
    const d = state.details.get(n);
    return String(n) === q || `episode ${n}`.includes(q) || (d?.title || "").toLowerCase().includes(q);
  });
  if (!q && state.total > RANGE_SIZE && state.range >= 0) {
    const from = state.range * RANGE_SIZE + 1;
    const to = from + RANGE_SIZE - 1;
    list = list.filter((n) => n >= from && n <= to);
  }
  if (state.sortDesc) list.reverse();
  return list;
}

function paintRanges() {
  els.ranges.replaceChildren();
  if (state.total <= RANGE_SIZE) return;
  const make = (label, value) => {
    const b = el("button", "dt_range" + (state.range === value ? " is-active" : ""), label);
    b.type = "button";
    b.addEventListener("click", () => {
      state.range = value;
      paintRanges();
      paintEpisodes();
    });
    els.ranges.append(b);
  };
  make("All", -1);
  for (let i = 0; i * RANGE_SIZE < state.total; i++) {
    make(`${i * RANGE_SIZE + 1}–${Math.min((i + 1) * RANGE_SIZE, state.total)}`, i);
  }
}

function episodeCard(n) {
  const a = state.anime;
  const d = state.details.get(n) || {};
  const flag = state.flags.get(n) || "canon";
  const link = el("a", `dt_ep${flag === "filler" ? " is-filler" : flag === "recap" ? " is-recap" : ""}`);
  link.href = watchHref(n);
  link.setAttribute("role", "listitem");

  const thumb = el("div", "dt_thumb");
  const picture = safeUrl(d.thumb) || safeUrl(a.banner) || safeUrl(a.cover);
  if (picture) {
    const img = el("img");
    img.src = picture;
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    thumb.append(img);
  }
  const num = el("span", "dt_badge dt_badge--num");
  const dot = el("i", `dt_dot dt_dot--${flag}`);
  num.append(dot, `Episode ${n}`);
  thumb.append(num);

  const lang = el("span", "dt_badge dt_badge--lang");
  if (state.dub >= n) {
    lang.innerHTML = ICON_MIC;
    lang.append("DUB");
  } else {
    lang.innerHTML = ICON_CC;
    lang.append("SUB");
  }
  thumb.append(lang);
  if (a.duration) thumb.append(el("span", "dt_badge dt_badge--time", `${a.duration}m`));

  const body = el("div", "dt_ep-body");
  body.append(el("span", "dt_ep-num", String(n)));
  body.append(el("h3", "dt_ep-title", d.title || `Episode ${n}`));
  if (d.synopsis) body.append(el("p", "dt_ep-desc", d.synopsis));
  const aired = formatAired(d.aired);
  if (aired) body.append(el("span", "dt_ep-date", aired));

  link.append(thumb, body);
  return link;
}

let paintQueued = 0;

function paintEpisodes() {
  cancelAnimationFrame(paintQueued);
  paintQueued = requestAnimationFrame(() => {
    state.total = computeTotal();
    els.countEpisodes.textContent = state.total ? String(state.total) : "";
    const fillers = [...state.flags.values()].filter((f) => f === "filler").length;
    els.filler.hidden = !fillers;
    els.legend.hidden = !state.flags.size;
    els.fillerCount.textContent = fillers ? String(fillers) : "";

    const list = visibleNumbers();
    const fragment = document.createDocumentFragment();
    for (const n of list) fragment.append(episodeCard(n));
    els.eps.replaceChildren(fragment);
    els.eps.classList.toggle("is-compact", state.compact);
    els.empty.hidden = list.length > 0;
    if (state.rangesFor !== state.total) {
      state.rangesFor = state.total;
      paintRanges();
    }
  });
}

function cardFor(item) {
  const card = el("div", "anime-card");
  card.setAttribute("role", "listitem");
  card.dataset.animeId = item.id;
  card.dataset.animeTitle = item.title;
  card.dataset.animeCover = item.cover || "";
  card.dataset.animeFormat = item.format || "";
  card.dataset.animeEpisodes = item.episodes || "";
  card.dataset.animeMal = "";
  card.dataset.animeTitles = JSON.stringify([item.title]);

  const link = el("a", "anime-card_link");
  link.href = `/details/${slugify(item.title)}?id=${item.id}`;
  link.tabIndex = 0;

  const poster = el("div", "anime-card_poster");
  const img = el("img");
  img.alt = item.title;
  img.loading = "lazy";
  img.decoding = "async";
  if (safeUrl(item.cover)) img.src = item.cover;
  poster.append(img);

  if (item.format) poster.append(el("div", "badge-top", item.format));
  if (item.episodes) {
    const bottom = el("div", "badge-bottom");
    const pill = el("span", "pill pill--sub");
    pill.innerHTML = ICON_CC;
    pill.append(String(item.episodes));
    pill.title = item.episodes + " episodes";
    bottom.append(pill);
    poster.append(bottom);
  }

  const title = el("h3", "anime-card_title");
  title.append(el("span", "anime-card_name", item.title));
  link.append(poster, title);
  card.append(link);
  return card;
}

function paintCards() {
  const a = state.anime;
  els.related.replaceChildren(...a.related.map(cardFor));
  els.relatedEmpty.hidden = a.related.length > 0;
  els.countRelated.textContent = a.related.length ? String(a.related.length) : "";
  els.similar.replaceChildren(...a.recommendations.map(cardFor));
  els.similarEmpty.hidden = a.recommendations.length > 0;
}

function setTab(name) {
  state.tab = name;
  for (const tab of els.tabs.querySelectorAll(".dt_tab")) {
    const on = tab.dataset.tab === name;
    tab.classList.toggle("is-active", on);
    tab.setAttribute("aria-selected", String(on));
  }
  for (const key of ["episodes", "related", "details", "similar"]) $(`dt-panel-${key}`).hidden = key !== name;
}

const MOBILE = window.matchMedia("(max-width: 860px)");

function placeInfo() {
  if (MOBILE.matches) {
    els.slot.append(els.info);
  } else {
    els.side.append(els.info);
    if (state.tab === "details") setTab("episodes");
  }
}

function bind() {
  placeInfo();
  MOBILE.addEventListener("change", placeInfo);

  els.tabs.addEventListener("click", (event) => {
    const tab = event.target.closest(".dt_tab");
    if (tab) setTab(tab.dataset.tab);
  });

  els.more.addEventListener("click", () => {
    const open = els.descBox.classList.toggle("is-open");
    els.more.textContent = open ? "Less" : "More";
    els.more.setAttribute("aria-expanded", String(open));
  });

  els.list.addEventListener("click", () => {
    const a = state.anime;
    toggleList({
      id: Number(a.id),
      title: a.displayTitle,
      titles: window.HugTitle?.pairFor?.(a.displayTitle) || { english: a.title?.english || a.title?.romaji || a.displayTitle, romaji: a.title?.romaji || a.title?.english || a.displayTitle },
      cover: a.coverMedium || a.cover,
      format: a.format,
      episodes: a.episodes || null
    });
    paintListButton();
  });

  els.share.addEventListener("click", async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: state.anime?.displayTitle || "HugAnime", url });
      else await navigator.clipboard.writeText(url);
      els.share.title = "Link copied";
    } catch {  }
  });

  els.sound.addEventListener("click", () => {
    const live = els.root.classList.toggle("is-live");
    els.sound.setAttribute("aria-pressed", String(live));
    els.sound.querySelector("i").className = live ? "fa-solid fa-hand-pointer" : "fa-solid fa-volume-high";
    els.sound.title = live ? "Back to banner" : "Banner player controls";
    els.sound.setAttribute("aria-label", els.sound.title);
  });

  els.find.addEventListener("input", () => {
    state.find = els.find.value;
    paintEpisodes();
  });

  els.sort.addEventListener("click", () => {
    state.sortDesc = !state.sortDesc;
    els.sort.querySelector("span").textContent = state.sortDesc ? "Newest" : "Oldest";
    els.sort.querySelector("i").className = state.sortDesc ? "fa-solid fa-arrow-up-9-1" : "fa-solid fa-arrow-down-1-9";
    paintEpisodes();
  });

  els.view.addEventListener("click", () => {
    state.compact = !state.compact;
    els.view.setAttribute("aria-pressed", String(state.compact));
    paintEpisodes();
  });

  els.filler.addEventListener("click", () => {
    state.hideFiller = !state.hideFiller;
    els.filler.setAttribute("aria-pressed", String(state.hideFiller));
    paintEpisodes();
  });

  els.back.addEventListener("click", (event) => {
    if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) {
      event.preventDefault();
      history.back();
    }
  });
}

function showError(message) {
  els.title.textContent = "";
  els.error.textContent = message;
  els.error.hidden = false;
}

async function init() {
  const params = new URLSearchParams(location.search);
  const pathId = /^\/details\/(\d+)\/?$/.exec(location.pathname);
  state.id = Number(params.get("id")) || Number(pathId?.[1]) || 0;
  bind();
  els.eps.replaceChildren(...Array.from({ length: 4 }, () => el("div", "dt_skeleton")));

  if (!state.id) {
    showError("No anime selected. Open one from the home page.");
    els.eps.replaceChildren();
    return;
  }

  try {
    state.anime = await catalog.anime(state.id);
  } catch (error) {
    reportUiError("details", error);
    showError(friendlyError(error, "load this anime"));
    els.eps.replaceChildren();
    return;
  }

  const slug = slugify(state.anime.displayTitle);
  if (slug) history.replaceState(null, "", `/details/${slug}?id=${state.id}${location.hash}`);

  paintBackground();
  paintHead();
  paintInfo();
  paintCards();
  paintLogo();
  startBanner();

  loadStreamingEpisodes();
  paintEpisodes();

  const parts = MERGED_SEASONS[state.id]?.parts || [{ id: state.id, malId: state.anime.malId, episodes: 0 }];
  let offset = 0;
  for (const part of parts) {
    await loadAnizip({ animeId: part.id, malId: part.malId }, offset);
    offset += part.episodes;
    paintEpisodes();
  }
  loadFlags();
  loadDubCount();
}

init();
