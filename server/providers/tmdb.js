import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";

const KEY = (process.env.TMDB_API_KEY || "").trim();
const API = (process.env.TMDB_API_URL || "https://api.themoviedb.org/3").replace(/\/+$/, "");
const IMAGE_BASE = (process.env.TMDB_IMAGE_URL || "https://image.tmdb.org/t/p/w500").replace(/\/+$/, "");
const IDS_URL = process.env.ANIME_IDS_URL || "https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json";
const IDS_FILE = path.join(config.dataDir, ".anime-ids.json");
const LOGO_FILE = path.join(config.dataDir, ".anime-logos.json");
const IDS_TTL = 7 * 24 * 60 * 60 * 1000;
const LOGO_TTL = 30 * 24 * 60 * 60 * 1000;
const MISS_TTL = 24 * 60 * 60 * 1000;
const UA = "Mozilla/5.0 (compatible; HugAnime-Logos/1.0)";
const LANG_SCORE = { en: 3, ja: 2 };

const ids = new Map();
const logos = new Map();
const inflight = new Map();
let idsReady = false;
let saveTimer = 0;
let lastError = "";

export const logosEnabled = () => Boolean(KEY);

async function tmdb(pathname, params = {}) {
  const url = new URL(API + pathname);
  const headers = { Accept: "application/json", "User-Agent": UA };
  if (KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${KEY}`;
  else url.searchParams.set("api_key", KEY);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, Math.min(Number(res.headers.get("retry-after")) || 2, 5) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`TMDB HTTP ${res.status}`);
    return res.json();
  }
  throw new Error("TMDB rate limited");
}

async function saveLogos() {
  saveTimer = 0;
  try {
    await mkdir(config.dataDir, { recursive: true });
    await writeFile(LOGO_FILE, JSON.stringify({ version: 1, items: [...logos] }));
  } catch {  }
}

function scheduleSave() {
  if (!saveTimer) saveTimer = setTimeout(saveLogos, 5000);
}

async function loadLogosFile() {
  try {
    const saved = JSON.parse(await readFile(LOGO_FILE, "utf8"));
    for (const [id, entry] of saved.items || []) logos.set(String(id), entry);
  } catch {  }
}

async function loadIdsFile() {
  try {
    const saved = JSON.parse(await readFile(IDS_FILE, "utf8"));
    for (const [id, value] of saved.items || []) ids.set(String(id), value);
    idsReady = ids.size > 0;
    return saved.updatedAt || 0;
  } catch {
    return 0;
  }
}

async function downloadIds() {
  const res = await fetch(IDS_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list)) throw new Error("the id list is not an array");
  const next = new Map();
  for (const item of list) {
    const anilist = Number(item?.anilist_id);
    const tmdbId = Number(item?.themoviedb_id);
    if (!anilist || !tmdbId) continue;
    next.set(String(anilist), [tmdbId, String(item.type || "").toUpperCase() === "MOVIE" ? "movie" : "tv"]);
  }
  if (!next.size) throw new Error("no anilist_id + themoviedb_id pairs found in the id list");
  ids.clear();
  for (const [id, value] of next) ids.set(id, value);
  idsReady = true;
  await mkdir(config.dataDir, { recursive: true });
  await writeFile(IDS_FILE, JSON.stringify({ version: 1, updatedAt: Date.now(), items: [...ids] }));
}

export async function startLogos() {
  if (!logosEnabled()) {
    console.log("[logos] TMDB_API_KEY is not set, spotlight shows the title text (see docs/setup-and-deployment.md)");
    return;
  }
  await loadLogosFile();
  const updatedAt = await loadIdsFile();
  if (Date.now() - updatedAt > IDS_TTL) {
    downloadIds()
      .then(() => console.log(`[logos] anime id list ready: ${ids.size} anime`))
      .catch((error) => { lastError = String(error.message || error); console.warn("[logos] id list not downloaded, using title search:", lastError); });
  }
}

function pickLogo(images) {
  const list = (images?.logos || []).filter((l) => typeof l.file_path === "string" && l.file_path.toLowerCase().endsWith(".png"));
  if (!list.length) return "";
  list.sort((a, b) =>
    (LANG_SCORE[b.iso_639_1] || 0) - (LANG_SCORE[a.iso_639_1] || 0) ||
    (b.vote_average || 0) - (a.vote_average || 0) ||
    (b.width || 0) - (a.width || 0)
  );
  return list[0].file_path;
}

async function searchTmdb(titles, format) {
  const kind = format === "MOVIE" ? "movie" : "tv";
  for (const title of titles.slice(0, 2)) {
    const json = await tmdb(`/search/${kind}`, { query: title, include_adult: "false" });
    const hit = (json.results || []).find((r) => Array.isArray(r.genre_ids) && r.genre_ids.includes(16));
    if (hit) return [hit.id, kind];
  }
  return null;
}

async function resolveLogo({ id, titles, format }) {
  let target = ids.get(String(id)) || null;
  if (!target) target = await searchTmdb(titles, format);
  if (!target) return "";
  const [tmdbId, kind] = target;
  const images = await tmdb(`/${kind}/${tmdbId}/images`, { include_image_language: "en,ja,null" });
  const file = pickLogo(images);
  return file ? IMAGE_BASE + file : "";
}

export async function getLogo(item) {
  const key = String(item.id);
  const hit = logos.get(key);
  if (hit && Date.now() - hit.at < (hit.url ? LOGO_TTL : MISS_TTL)) return hit.url || null;
  if (inflight.has(key)) return inflight.get(key);
  const job = resolveLogo(item)
    .then((url) => {
      logos.set(key, { url, at: Date.now() });
      scheduleSave();
      return url || null;
    })
    .catch((error) => {
      lastError = String(error.message || error);
      return null;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

export async function getLogos(items) {
  const result = {};
  const queue = [...items];
  const worker = async () => {
    while (queue.length) {
      const item = queue.shift();
      result[item.id] = await getLogo(item);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return result;
}

export function logoStatus() {
  return { enabled: logosEnabled(), idsReady, ids: ids.size, cached: logos.size, lastError };
}
