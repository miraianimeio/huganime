// status.js: the checks behind the Status page (/status).
//
// What the page shows, and what each part really checks (every STATUS_INTERVAL_MS, default 2 minutes):
//   Servers   the four players on the watch page (VidStream-1, VidStream-2, Vidplay, HD-1). A server is up when the
//             host it plays from answers and, for the ones that need it, the Anikoto episode lookup answers too.
//             The ping shown is the host's response time.
//   Website   the site's own pages (asked from this server, like a visitor would) plus AniList, which every page
//             uses for its anime data and pictures.
//   AI Service the home-page assistant: its script, its styles and its voice clips. (It has no live AI model behind it,
//             it plays prepared answers, so "working" means those files are really being served.)
//
// Every row on the page (Website, the four servers, AI Service) also gets a short description, an average response time
// and its own 30-day history, all built from the same checks.
//
//   up        answered correctly and not slowly
//   degraded  answered, but slower than SLOW_MS, or a voice clip is missing
//   down      timeout, network error, a 5xx, or an answer that is not what we asked for
//   unknown   not checked yet
//
// A 429 ("too many requests") counts as up: the service is alive and answering. The browser talks to AniList from the
// visitor's own connection, so our server being throttled says nothing about it.
//
// History is kept per server and per day (UTC) as counts in data/.status-history.json, so it survives restarts and
// stays tiny. Days when the server was off simply have no bar.
import "./env.js";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER_PROFILES } from "./Public/Js/servers.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HISTORY_FILE = path.join(ROOT, "data", ".status-history.json");

const INTERVAL_MS = Math.max(30_000, Number(process.env.STATUS_INTERVAL_MS) || 120_000);
const TIMEOUT_MS = 10_000;
const SLOW_MS = 5_000;
const SHOW_DAYS = 30;     // bars on the page
const KEEP_DAYS = 60;     // days kept on disk
const DAY_MS = 86_400_000;
const UA = "Mozilla/5.0 (compatible; HugAnime-Status/1.0)";

const LOCAL = `http://127.0.0.1:${Number(process.env.PORT) || 3000}`;   // this same server, asked like a visitor would
const ANIKOTO_API = (process.env.ANIKOTO_API || "https://anikotoapi.site").replace(/\/+$/, "");
const ANISKIP_API = (process.env.ANISKIP_API || "https://api.aniskip.com").replace(/\/+$/, "");

/* ------------------------------------------------------------------ one request */

async function ping(url, { method = "GET", headers = {}, body, read = false } = {}) {
  const started = performance.now();
  const res = await fetch(url, {
    method,
    headers: { "User-Agent": UA, ...headers },
    body,
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  let text = "";
  if (read) text = await res.text();
  else await res.body?.cancel().catch(() => {});
  return { status: res.status, ms: Math.round(performance.now() - started), text };
}

const httpNote = (r) => `HTTP ${r.status}`;
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const failNote = (error) => (error?.name === "TimeoutError" ? "Timed out" : "Unreachable");

// the cover image the AniList check saw most recently; the image check asks the CDN for exactly that file
let lastCover = "";

/* ------------------------------------------------------------------ the checks (outside services and the site's pages) */
// probe(): resolves { status, ms, ok, note? }   ok = the answer is what we expect
// impact: the sentence shown when it is down

const PAGES = [["home", "Home"], ["all-anime-index", "All Anime"], ["watch", "Watch"], ["schedule", "Schedule"], ["recent", "Recent"], ["my-list", "My List"]];

const CHECKS = [
  ...PAGES.map(([slug, label]) => ({
    id: `page-${slug}`, group: "website", name: `${label} page`,
    impact: `The ${label} page isn't loading.`,
    async probe() {
      const r = await ping(`${LOCAL}/${slug}`, { headers: { Accept: "text/html" }, read: true });
      if (r.status !== 200) return { ...r, ok: false, note: httpNote(r) };
      return /<title/i.test(r.text) ? { ...r, ok: true } : { ...r, ok: false, note: "Bad page" };
    }
  })),
  {
    id: "anilist-api", group: "website", name: "AniList data",
    impact: "AniList is down, so search, browsing and anime pages can't load.",
    async probe() {
      const r = await ping("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: "query{Media(id:1,type:ANIME){id coverImage{medium}}}" }),
        read: true
      });
      if (r.status === 429) return { ...r, ok: true };
      if (r.status !== 200) return { ...r, ok: false, note: httpNote(r) };
      const media = parse(r.text)?.data?.Media;
      if (!media?.id) return { ...r, ok: false, note: "Bad response" };
      if (/^https:\/\//.test(media.coverImage?.medium || "")) lastCover = media.coverImage.medium;
      return { ...r, ok: true };
    }
  },
  {
    id: "anilist-images", group: "website", name: "AniList images",
    impact: "AniList's image host is down, so covers and banners won't show.",
    async probe() {
      if (lastCover) {
        const r = await ping(lastCover, { headers: { Range: "bytes=0-0" } });
        return { ...r, ok: [200, 206, 429].includes(r.status), note: httpNote(r) };
      }
      // no cover address yet (the AniList check has not succeeded): at least check that the image host answers
      const r = await ping("https://s4.anilist.co/");
      return { ...r, ok: r.status < 500, note: httpNote(r) };
    }
  },
  {
    id: "anikoto", group: "outside", name: "Anikoto API",
    async probe() {
      const r = await ping(`${ANIKOTO_API}/recent-anime?page=1&per_page=1`, { headers: { Accept: "application/json" }, read: true });
      if (r.status === 429) return { ...r, ok: true };
      if (r.status !== 200) return { ...r, ok: false, note: httpNote(r) };
      return parse(r.text) ? { ...r, ok: true } : { ...r, ok: false, note: "Bad response" };
    }
  },
  {
    id: "megaplay", group: "outside", name: "MegaPlay",
    async probe() {
      // the player pages need an episode id, so we only check that the host answers (any answer below 500 means it is up)
      const r = await ping("https://megaplay.buzz/");
      return { ...r, ok: r.status < 500, note: httpNote(r) };
    }
  },
  {
    id: "vidtube", group: "outside", name: "VidTube",
    async probe() {
      const r = await ping("https://vidtube.site/");
      return { ...r, ok: r.status < 500, note: httpNote(r) };
    }
  },
  {
    id: "aniskip", group: "outside", name: "AniSkip",
    async probe() {
      // 404 = nobody has submitted times for that episode, which still proves the service is answering
      const r = await ping(`${ANISKIP_API}/v2/skip-times/1/1?types[]=op&episodeLength=0`, { headers: { Accept: "application/json" } });
      return { ...r, ok: [200, 404, 429].includes(r.status), note: httpNote(r) };
    }
  }
];

// if every one of these fails with a network error, the cause is almost surely the server's own connection
const OUTSIDE_IDS = ["anilist-api", "anilist-images", "anikoto", "megaplay", "vidtube", "aniskip"];

async function check(def) {
  try {
    const r = await def.probe();
    if (!r.ok) return { state: "down", ms: r.ms, note: r.note || "Failed" };
    if (r.ms > SLOW_MS) return { state: "degraded", ms: r.ms, note: "Slow" };
    return { state: "up", ms: r.ms, note: "" };
  } catch (error) {
    return { state: "down", ms: null, note: failNote(error) };
  }
}

/* ------------------------------------------------------------------ the servers on the watch page */
// name = what the watch page calls it (SERVER_LIST in Public/Js/watch.js, keep them in step); id = key in servers.js

const SERVERS = [
  { id: "s2", name: "VidStream-1", provider: "MegaPlay", hostCheck: "megaplay",
    description: "The default video player on the watch page. Streams each episode from MegaPlay in sub or dub, with Auto Skip for openings and endings. Needs the Anikoto episode lookup to find the episode." },
  { id: "vs2", name: "VidStream-2", provider: "MegaPlay", hostCheck: "megaplay",
    description: "A second MegaPlay player with a different interface. Use it when VidStream-1 is slow or an episode won't start. Sub and dub, Auto Skip, and the same episode lookup." },
  { id: "vidplay", name: "Vidplay", provider: "VidTube", hostCheck: "vidtube",
    description: "A player hosted by VidTube, so it keeps working when MegaPlay has a problem. Sub and dub, Auto Skip, and the same episode lookup." },
  { id: "dghg", name: "HD-1", provider: "MegaPlay", hostCheck: "megaplay",
    description: "A MegaPlay player that finds the episode by its AniList id, so it doesn't need the episode lookup. Sub and dub, with Auto Skip." }
];

const phrase = (note) =>
  note === "Unreachable" ? "can't be reached"
    : note === "Timed out" ? "timed out"
      : note === "Bad response" ? "sent a bad answer"
        : /^HTTP/.test(note || "") ? `returned ${note}`
          : String(note || "failed").toLowerCase();

const fmtMs = (ms) => (ms == null ? "" : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

function serverView(def) {
  const profile = SERVER_PROFILES[def.id];
  const host = new URL(profile.host).host;
  const at = (id) => latest.get(id) || { state: "unknown", ms: null, note: "" };

  const parts = [{ name: def.provider, detail: host, ...at(def.hostCheck), required: true, kind: "host" }];
  if (profile.lookup) parts.push({ name: "Episode lookup", detail: "Anikoto API", ...at("anikoto"), required: true, kind: "lookup" });
  parts.push({ name: "Auto Skip data", detail: "AniSkip", ...at("aniskip"), required: false, kind: "skip" });

  const needed = parts.filter((p) => p.required);
  const hostPart = needed[0];
  const lookupPart = needed.find((p) => p.kind === "lookup");

  let state = "up";
  let issue = "";
  let note = "";
  if (needed.some((p) => p.state === "unknown")) state = "unknown";
  else if (hostPart.state === "down") {
    state = "down";
    note = hostPart.note;
    issue = `${def.name} is down: ${host} ${phrase(hostPart.note)}.`;
  } else if (lookupPart?.state === "down") {
    state = "down";
    note = "Lookup down";
    issue = `${def.name} can't find episodes: the Anikoto episode lookup ${phrase(lookupPart.note)}.`;
  } else if (needed.some((p) => p.state === "degraded")) {
    state = "degraded";
    note = "Slow";
    issue = `${def.name} is responding slowly${hostPart.ms ? ` (${fmtMs(hostPart.ms)})` : ""}.`;
  }

  const route = profile.route === "episode-id" ? "{episode id}" : "{id}/{episode}";
  return {
    id: def.id,
    kind: "server",
    name: def.name,
    provider: def.provider,
    description: def.description,
    codeName: profile.label !== def.name ? profile.label : "",
    address: `${host}${profile.path}/${route}/{sub|dub}`,
    state,
    ms: hostPart.ms,
    note,
    issue,
    components: parts.map(({ name, detail, state: s, ms, note: n, required }) => ({ name, detail, state: s, ms, note: n, required }))
  };
}

/* ------------------------------------------------------------------ the AI assistant */
// The home-page assistant (Public/Js/ai-assistant.js) plays prepared answers. It "works" when its script and styles are
// served and every voice clip it names exists. A missing clip is not fatal (the caption types out silently), so it is
// "degraded", not "down".

let aiItems = [];

async function localGet(url, options = {}) {
  try {
    const r = await ping(url, options);
    return { ...r, ok: r.status === 200 || r.status === 206, note: httpNote(r) };
  } catch (error) {
    return { status: 0, ms: null, ok: false, note: failNote(error), text: "" };
  }
}

function aiItem(name, detail, r, issue) {
  const base = { name, detail, required: true };
  if (!r.ok) return { ...base, state: "down", ms: r.ms, note: r.note, issue };
  return r.ms > SLOW_MS ? { ...base, state: "degraded", ms: r.ms, note: "Slow", issue: `${name} is responding slowly.` } : { ...base, state: "up", ms: r.ms, note: "", issue: "" };
}

async function runAi() {
  const items = [];
  const script = await localGet(`${LOCAL}/Js/ai-assistant.js`, { read: true });
  items.push(aiItem("Assistant script", "/Js/ai-assistant.js", script, "The AI assistant's script isn't loading, so the assistant won't open."));
  items.push(aiItem("Assistant styles", "/Css/ai-assistant.css", await localGet(`${LOCAL}/Css/ai-assistant.css`), "The AI assistant's styles aren't loading, so it will look broken."));

  if (script.ok) {
    const clips = [...new Set([...script.text.matchAll(/\bsrc:\s*"([^"]+\.mp3)"/g)].map((m) => m[1]))];
    if (clips.length) {
      const results = await Promise.all(clips.map((file) => localGet(`${LOCAL}/Assets/Voice/${encodeURIComponent(file)}`, { method: "HEAD" })));
      const missing = clips.filter((_, i) => !results[i].ok);
      items.push({
        name: "Voice clips",
        detail: "/Assets/Voice",
        required: false,
        ms: null,
        state: missing.length ? "degraded" : "up",
        note: `${clips.length - missing.length} of ${clips.length} found`,
        issue: missing.length
          ? `${missing.length === 1 ? "A voice clip is" : `${missing.length} voice clips are`} missing (${missing.join(", ")}), so ${missing.length === 1 ? "that answer is" : "those answers are"} text only.`
          : ""
      });
    }
  }
  aiItems = items;
}

/* ------------------------------------------------------------------ Website and AI Service rows */
// One row each, built from their parts. Down only when every part is down; one failing part is "degraded" (partial).

const WEBSITE_DESCRIPTION = "The HugAnime pages themselves (Home, All Anime, Watch, Schedule, Recent, My List) plus AniList, which supplies the anime data and the cover pictures. If a page or AniList fails, browsing and search are affected.";
const AI_DESCRIPTION = "The assistant on the home page. Pick a question and it types out the answer while a recorded voice clip plays. It plays prepared answers, there is no live AI model behind it, so it is up when its script, styles and voice clips are being served.";

function groupView(id, name, provider, description, parts, address) {
  const known = parts.filter((p) => p.state !== "unknown");
  const downs = parts.filter((p) => p.state === "down");
  const slow = parts.filter((p) => p.state === "degraded");
  const required = parts.filter((p) => p.required !== false);

  let state = "up";
  let note = "";
  let issue = "";
  if (!known.length || required.some((p) => p.state === "unknown")) state = "unknown";
  else if (downs.length === parts.length) { state = "down"; note = "All down"; }
  else if (downs.length) { state = "degraded"; note = `${downs.length} of ${parts.length} down`; }
  else if (slow.length) { state = "degraded"; note = slow[0].note || "Slow"; }

  if (state === "down" || state === "degraded") {
    const bad = [...downs, ...slow].filter((p) => p.issue);
    issue = bad.length ? bad.map((p) => p.issue).join(" ") : `${name} has problems.`;
  }

  const timed = parts.map((p) => p.ms).filter((ms) => ms != null);
  const ms = timed.length ? Math.round(timed.reduce((a, b) => a + b, 0) / timed.length) : null;
  return {
    id, kind: "group", name, provider, description, address, state, ms, note, issue,
    components: parts.map(({ name: n, detail, state: s, ms: m, note: t, required: r }) => ({ name: n, detail, state: s, ms: m, note: t, required: r !== false }))
  };
}

function websiteView() {
  const parts = CHECKS.filter((c) => c.group === "website").map((c) => {
    const r = latest.get(c.id) || { state: "unknown", ms: null, note: "" };
    const issue = r.state === "down" ? c.impact : r.state === "degraded" ? `${c.name} is responding slowly.` : "";
    const detail = c.id.startsWith("page-") ? `/${c.id.slice(5)}` : c.id === "anilist-api" ? "graphql.anilist.co" : "AniList CDN";
    return { name: c.name, detail, ...r, issue, required: true };
  });
  return groupView("website", "Website", "HugAnime pages and AniList", WEBSITE_DESCRIPTION, parts, "huganime pages, asked from this server like a visitor would");
}

function aiView() {
  return groupView("ai", "AI Service", "Home-page assistant", AI_DESCRIPTION, aiItems, "/Js/ai-assistant.js, /Css/ai-assistant.css, /Assets/Voice/*.mp3");
}

/* ------------------------------------------------------------------ memory + history on disk */

const latest = new Map();          // check id -> { state, ms, note, at }
const history = {};                // service id -> { "YYYY-MM-DD": { n, down, slow } }
const TRACKED = [...SERVERS.map((s) => s.id), "website", "ai"];
let checking = false;
let lastRunAt = 0;
let timer = null;

const dayKey = (time) => new Date(time).toISOString().slice(0, 10);

async function loadHistory() {
  try {
    const saved = JSON.parse(await readFile(HISTORY_FILE, "utf8"));
    for (const id of TRACKED) {
      const days = saved?.days?.[id];
      if (!days || typeof days !== "object") continue;
      history[id] = {};
      for (const [key, v] of Object.entries(days)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(v?.n) && v.n > 0) {
          history[id][key] = { n: v.n, down: Number(v.down) || 0, slow: Number(v.slow) || 0 };
        }
      }
    }
  } catch { /* first run, or an unreadable file: start fresh */ }
}

async function saveHistory() {
  const oldest = dayKey(Date.now() - KEEP_DAYS * DAY_MS);
  for (const days of Object.values(history)) for (const key of Object.keys(days)) if (key < oldest) delete days[key];
  try {
    await mkdir(path.dirname(HISTORY_FILE), { recursive: true });
    await writeFile(HISTORY_FILE, JSON.stringify({ version: 2, days: history }));
  } catch { /* saving is optional */ }
}

function record(id, state) {
  const key = dayKey(Date.now());
  const day = ((history[id] ||= {})[key] ||= { n: 0, down: 0, slow: 0 });
  day.n++;
  if (state === "down") day.down++;
  if (state === "degraded") day.slow++;
}

/* ------------------------------------------------------------------ the loop */

async function runCycle() {
  if (checking) return;
  checking = true;
  try {
    const run = async (def) => latest.set(def.id, { ...(await check(def)), at: Date.now() });
    const byId = (id) => CHECKS.find((c) => c.id === id);
    // the image check needs the cover address that the AniList check just found
    const api = run(byId("anilist-api"));
    await Promise.all([
      ...CHECKS.map((c) => (c.id === "anilist-api" ? api : c.id === "anilist-images" ? api.then(() => run(c)) : run(c))),
      runAi()
    ]);
    for (const server of SERVERS) {
      const view = serverView(server);
      if (view.state !== "unknown") record(server.id, view.state);
    }
    for (const view of [websiteView(), aiView()]) if (view.state !== "unknown") record(view.id, view.state);
    lastRunAt = Date.now();
    await saveHistory();
  } catch (error) {
    console.warn("[status] check failed:", error?.message || error);
  } finally {
    checking = false;
    timer = setTimeout(runCycle, INTERVAL_MS);
    timer.unref?.();
  }
}

export async function startStatus() {
  await loadHistory();
  runCycle();
}

/* ------------------------------------------------------------------ what the page gets */

export function statusSnapshot() {
  const now = Date.now();
  const days = Array.from({ length: SHOW_DAYS }, (_, i) => dayKey(now - (SHOW_DAYS - 1 - i) * DAY_MS));

  const withHistory = (view) => ({ ...view, history: days.map((key) => history[view.id]?.[key] || null) });
  const servers = SERVERS.map((s) => withHistory(serverView(s)));
  const website = CHECKS.filter((c) => c.group === "website").map((c) => {
    const r = latest.get(c.id) || { state: "unknown", ms: null, note: "" };
    const issue = r.state === "down" ? c.impact : r.state === "degraded" ? `${c.name} is responding slowly.` : "";
    return { name: c.name, state: r.state, ms: r.ms, note: r.note, issue };
  });
  const ai = aiItems.length ? aiItems : [];

  const outside = OUTSIDE_IDS.map((id) => latest.get(id));
  const offline = outside.every((r) => r && r.state === "down" && (r.note === "Unreachable" || r.note === "Timed out"));

  const services = [withHistory(websiteView()), ...servers, withHistory(aiView())];

  const issues = [...servers, ...website, ...ai]
    .filter((item) => item.issue && (item.state === "down" || item.state === "degraded"))
    .sort((a, b) => (a.state === b.state ? 0 : a.state === "down" ? -1 : 1))
    .map((item) => ({ state: item.state, text: item.issue }));

  return {
    now,
    intervalMs: INTERVAL_MS,
    checking,
    lastRunAt: lastRunAt || null,
    uptimeSec: Math.round(process.uptime()),
    days,
    offline,
    servers,
    website,
    ai,
    services,
    issues
  };
}
