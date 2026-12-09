import { config } from "../config.js";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const API = (process.env.ANIKOTO_API || "https://anikotoapi.site").replace(/\/+$/, "");
const OVERRIDES_FILE = path.join(config.dataDir, "s2-series.json");
const CATALOG_FILE = path.join(config.dataDir, ".anikoto-catalog.json");
const MAX_PAGES = Number(process.env.ANIKOTO_MAX_PAGES) || 400;
const PER_PAGE = Number(process.env.ANIKOTO_PER_PAGE) || 100;
const CRAWL_GAP_MS = Number(process.env.ANIKOTO_CRAWL_GAP_MS) || 2300;
const RATE_WAIT_MS = Number(process.env.ANIKOTO_RATE_WAIT_MS) || 30000;
const CATALOG_VERSION = 2;
const CATALOG_TTL = 12 * 60 * 60 * 1000;
const EPISODES_TTL = 30 * 60 * 1000;
const UA = "Mozilla/5.0 (compatible; HugAnime/1.0)";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, timeoutMs = 12000) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status} for ${url}`);
    error.status = res.status;
    error.retryAfter = Number(res.headers.get("retry-after")) || 0;
    throw error;
  }
  return res.json();
}

function findObjectArray(value, depth = 0) {
  if (Array.isArray(value)) return value.length && typeof value[0] === "object" ? value : value.length ? null : value;
  if (!value || typeof value !== "object" || depth > 4) return null;
  for (const key of ["data", "results", "items", "episodes", "series", "anime", "list", "result"]) {
    if (key in value) {
      const found = findObjectArray(value[key], depth + 1);
      if (found) return found;
    }
  }
  for (const inner of Object.values(value)) {
    const found = findObjectArray(inner, depth + 1);
    if (found && found.length) return found;
  }
  return null;
}

const pick = (obj, keys) => {
  for (const key of keys) if (obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
  return undefined;
};

const asId = (v) => (v === undefined || v === null || v === "" ? "" : String(v).trim());

export function normalizeTitle(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .trim();
}

function titlesOf(item) {
  const out = [];
  const add = (v) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") Object.values(v).forEach(add);
  };
  for (const key of ["title", "name", "english", "title_english", "romaji", "title_romaji", "japanese", "jp_title", "native", "alt_title", "alternative_titles", "synonyms", "other_names"]) add(item[key]);
  return out.map(normalizeTitle).filter(Boolean);
}

const catalog = {
  byTitle: new Map(),
  byMal: new Map(),
  byAnilist: new Map(),
  ids: new Set(),
  pages: 0,
  series: 0,
  updatedAt: 0,
  complete: false,
  resumePage: 0,
  crawling: false,
  lastError: "",
  sampleKeys: []
};

function indexItem(item) {
  const id = asId(pick(item, ["id", "series_id", "seriesId", "anime_id", "animeId"]));
  if (!id) return "";
  catalog.ids.add(id);
  for (const title of titlesOf(item)) if (!catalog.byTitle.has(title)) catalog.byTitle.set(title, id);
  const mal = asId(pick(item, ["mal_id", "malId", "mal"]));
  const ani = asId(pick(item, ["anilist_id", "anilistId", "al_id", "ani_id", "anilist"]));
  if (mal) catalog.byMal.set(mal, id);
  if (ani) catalog.byAnilist.set(ani, id);
  return id;
}

async function saveCatalog() {
  try {
    await mkdir(path.dirname(CATALOG_FILE), { recursive: true });
    await writeFile(CATALOG_FILE, JSON.stringify({
      version: CATALOG_VERSION,
      perPage: PER_PAGE,
      complete: catalog.complete,
      resumePage: catalog.resumePage,
      updatedAt: catalog.updatedAt,
      pages: catalog.pages,
      byTitle: [...catalog.byTitle],
      byMal: [...catalog.byMal],
      byAnilist: [...catalog.byAnilist]
    }));
  } catch {  }
}

async function loadCatalogFile() {
  try {
    const saved = JSON.parse(await readFile(CATALOG_FILE, "utf8"));
    catalog.byTitle = new Map(saved.byTitle);
    catalog.byMal = new Map(saved.byMal);
    catalog.byAnilist = new Map(saved.byAnilist);
    catalog.ids = new Set([...catalog.byTitle.values(), ...catalog.byMal.values(), ...catalog.byAnilist.values()]);
    catalog.pages = saved.pages || 0;
    catalog.series = catalog.ids.size;
    const current = saved.version === CATALOG_VERSION && saved.perPage === PER_PAGE;
    catalog.complete = current && saved.complete === true;
    catalog.resumePage = current && !catalog.complete ? Number(saved.resumePage) || 0 : 0;
    catalog.updatedAt = current ? saved.updatedAt || 0 : 0;
  } catch {  }
}

async function fetchCatalogPage(page) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getJson(`${API}/recent-anime?page=${page}&per_page=${PER_PAGE}`);
    } catch (error) {
      const retryable = error.status === 429 || error.status >= 500 || !error.status;
      if (!retryable || attempt >= 4) throw error;
      catalog.lastError = String(error.message || error);
      await wait(error.status === 429 ? Math.max(error.retryAfter * 1000, RATE_WAIT_MS) : 5000 * (attempt + 1));
    }
  }
}

export async function crawlCatalog() {
  if (catalog.crawling) return;
  catalog.crawling = true;
  catalog.lastError = "";
  let page = catalog.resumePage > 0 ? catalog.resumePage : 1;
  let finished = false;
  try {
    const seen = new Set();
    let pageSize = 0;
    for (; page <= MAX_PAGES; page++) {
      const json = await fetchCatalogPage(page);
      catalog.lastError = "";
      if (json && json.ok === false) throw new Error(String(json.error || json.message || "the catalog API answered ok: false"));
      const list = findObjectArray(json) || [];
      if (!list.length && page === 1 && !seen.size && !catalog.ids.size) throw new Error("the catalog API returned no anime on page 1");
      if (!list.length) { finished = true; break; }
      if (!pageSize) pageSize = list.length;
      if (!catalog.sampleKeys.length) catalog.sampleKeys = Object.keys(list[0] || {});

      const before = seen.size;
      for (const item of list) {
        const id = indexItem(item);
        if (id) seen.add(id);
      }
      catalog.pages = page;
      catalog.series = catalog.ids.size;
      if (seen.size === before) { finished = true; break; }
      if (list.length < pageSize) { finished = true; break; }
      catalog.resumePage = page + 1;
      if (page % 10 === 0) {
        console.log(`[s-2] downloading the Anikoto list: page ${page}, ${catalog.series} anime so far`);
        await saveCatalog();
      }
      await wait(CRAWL_GAP_MS);
    }
    if (page > MAX_PAGES) finished = true;
  } catch (error) {
    catalog.lastError = String(error.message || error);
    catalog.resumePage = page;
    console.warn("[s-2] catalog crawl stopped:", catalog.lastError);
  } finally {
    if (finished) {
      catalog.complete = true;
      catalog.resumePage = 0;
      catalog.updatedAt = Date.now();
      console.log(`[s-2] Anikoto list ready: ${catalog.series} anime`);
    }
    catalog.crawling = false;
    await saveCatalog();
  }
}

export async function startCatalog() {
  await loadCatalogFile();
  const stale = !catalog.complete || Date.now() - catalog.updatedAt > CATALOG_TTL;
  if (stale) crawlCatalog();
  setInterval(() => {
    if (!catalog.complete || Date.now() - catalog.updatedAt > CATALOG_TTL) crawlCatalog();
  }, 10 * 60 * 1000).unref();
}

async function readOverrides() {
  try { return JSON.parse(await readFile(OVERRIDES_FILE, "utf8")) || {}; } catch { return {}; }
}

export async function findSeries({ animeId, malId, titles = [] }) {
  const overrides = await readOverrides();
  const manual = asId(overrides[animeId]);
  if (manual) return { seriesId: manual, matchedBy: "data/s2-series.json" };

  const byAnilist = catalog.byAnilist.get(asId(animeId));
  if (byAnilist) return { seriesId: byAnilist, matchedBy: "anilist id" };
  const byMal = malId ? catalog.byMal.get(asId(malId)) : "";
  if (byMal) return { seriesId: byMal, matchedBy: "mal id" };

  for (const title of titles) {
    const hit = catalog.byTitle.get(normalizeTitle(title));
    if (hit) return { seriesId: hit, matchedBy: `title "${title}"` };
  }
  return { seriesId: "", matchedBy: "" };
}

const episodeCache = new Map();

const truthy = (v) => v === true || v === 1 || v === "1" || v === "true" || (typeof v === "string" && /^(yes|sub|dub)$/i.test(v)) || (Number(v) > 0);
const falsy = (v) => v === false || v === 0 || v === "0" || v === "false" || v === null;

const nonEmpty = (v) => {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  if (typeof v === "number") return v > 0;
  if (typeof v === "string") return v.trim() !== "" && !/^(0|false|null|none|no)$/i.test(v.trim());
  if (Array.isArray(v)) return v.some(nonEmpty);
  if (typeof v === "object") return Object.values(v).some(nonEmpty);
  return false;
};
export function languageFlag(item, lang) {
  const found = [];
  const scan = (obj, depth) => {
    if (!obj || typeof obj !== "object" || depth > 2) return;
    for (const [key, value] of Object.entries(obj)) {
      if (key.toLowerCase().includes(lang)) found.push(nonEmpty(value));
      else if (value && typeof value === "object" && !Array.isArray(value)) scan(value, depth + 1);
    }
  };
  scan(item, 0);
  if (found.length) return found.some(Boolean);
  const listsLanguages = Object.entries(item || {}).some(([key, value]) => /embed/i.test(key) && value && typeof value === "object" && Object.keys(value).length > 0);
  return listsLanguages ? false : null;
}

export async function loadEpisodes(seriesId) {
  const hit = episodeCache.get(seriesId);
  if (hit && Date.now() - hit.at < EPISODES_TTL) return hit.value;

  const json = await getJson(`${API}/series/${encodeURIComponent(seriesId)}`);
  const list = findObjectArray(json?.data?.episodes) || findObjectArray(json?.episodes) || findObjectArray(json) || [];
  const episodes = list
    .map((item) => {
      const number = Number(pick(item, ["number", "episode", "episode_no", "episodeNo", "ep", "num", "episode_number"]));
      const embed = asId(pick(item, ["episode_embed_id", "embed_id", "embedId", "episodeEmbedId"]));
      return { number, embed, hasSub: languageFlag(item, "sub"), hasDub: languageFlag(item, "dub") };
    })
    .filter((e) => Number.isFinite(e.number) && e.embed);

  const value = { episodes, sampleKeys: Object.keys(list[0] || {}), count: list.length };
  episodeCache.set(seriesId, { at: Date.now(), value });
  return value;
}

export async function resolveEpisode({ animeId, malId, titles, episode }) {
  const { seriesId, matchedBy } = await findSeries({ animeId, malId, titles });
  if (!seriesId) {
    const note = catalog.crawling ? " (the catalog is still loading, try again in a minute)" : catalog.series ? "" : " (the catalog is empty)";
    return {
      episodeId: null, hasSub: null, hasDub: null,
      reason: "this anime was not found in the Anikoto catalog" + note,
      transient: Boolean(catalog.crawling || !catalog.complete || !catalog.series || catalog.lastError),
      lastError: catalog.lastError || "",
      progress: { series: catalog.series, pages: catalog.pages, crawling: catalog.crawling, complete: catalog.complete }
    };
  }
  try {
    const { episodes } = await loadEpisodes(seriesId);
    const match = episodes.find((e) => e.number === Number(episode));
    if (!match) return { episodeId: null, hasSub: null, hasDub: null, seriesId, matchedBy, reason: `episode ${episode} is not listed for series ${seriesId}` };
    return { episodeId: match.embed, hasSub: match.hasSub, hasDub: match.hasDub, seriesId, matchedBy };
  } catch (error) {
    return { episodeId: null, hasSub: null, hasDub: null, seriesId, matchedBy, reason: String(error.message || error), transient: true };
  }
}

export async function debugInfo({ animeId, malId, titles, episode }) {
  const result = await resolveEpisode({ animeId, malId, titles, episode: episode || 1 });
  let sample = null;
  if (result.seriesId) {
    try {
      const { sampleKeys, count, episodes } = await loadEpisodes(result.seriesId);
      sample = {
        episodeFieldNames: sampleKeys, episodesInResponse: count, episodeNumbers: episodes.map((e) => e.number).slice(0, 60),
        languages: episodes.slice(0, 5).map((e) => ({ episode: e.number, hasSub: e.hasSub, hasDub: e.hasDub }))
      };
    } catch {  }
  }
  const asked = (titles || []).find(Boolean) || "";
  const words = [...new Set(normalizeTitle(asked).split(" "))].filter((w) => w.length > 2);
  const closestTitles = words.length
    ? [...catalog.byTitle]
        .map(([title, id]) => ({ title, seriesId: id, score: words.filter((w) => title.includes(w)).length }))
        .filter((c) => c.score >= Math.min(2, words.length))
        .sort((x, y) => y.score - x.score || x.title.length - y.title.length)
        .slice(0, 12)
        .map(({ title, seriesId }) => ({ title, seriesId }))
    : [];
  return {
    result,
    catalog: { api: API, series: catalog.series, pagesCrawled: catalog.pages, complete: catalog.complete, resumePage: catalog.resumePage, crawling: catalog.crawling, updatedAt: catalog.updatedAt ? new Date(catalog.updatedAt).toISOString() : null, lastError: catalog.lastError, catalogFieldNames: catalog.sampleKeys },
    sample,
    closestTitles,
    howToFix: "If the anime is missing or mismatched, add  \"<anilistId>\": <anikotoSeriesId>  to data/s2-series.json (the series id is the number in  " + API + "/series/<id>)."
  };
}

export function catalogStatus() {
  return { complete: catalog.complete, crawling: catalog.crawling, series: catalog.series, lastError: catalog.lastError };
}
