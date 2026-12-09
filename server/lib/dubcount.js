import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { findSeries, loadEpisodes, catalogStatus } from "../providers/anikoto.js";

const CACHE_FILE = path.join(config.dataDir, ".dub-counts.json");
const FRESH_MS = (Number(process.env.DUB_CACHE_HOURS) || 6) * 60 * 60 * 1000;
const FAILED_MS = 10 * 60 * 1000;
const GAP_MS = Number(process.env.DUB_QUEUE_GAP_MS) || 3000;
const RATE_WAIT_MS = Number(process.env.ANIKOTO_RATE_WAIT_MS) || 30000;
const MAX_QUEUE = 400;
const MAX_ITEMS = 40;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isId = (v) => /^\d{1,9}$/.test(String(v ?? ""));

const counts = new Map();
const queue = new Set();
let working = false;
let loaded = false;
let saveTimer = null;

async function loadCache() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = JSON.parse(await readFile(CACHE_FILE, "utf8"));
    for (const [id, entry] of Object.entries(saved || {})) counts.set(id, entry);
  } catch {  }
}

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      await mkdir(path.dirname(CACHE_FILE), { recursive: true });
      await writeFile(CACHE_FILE, JSON.stringify(Object.fromEntries(counts)));
    } catch {  }
  }, 1500);
  saveTimer.unref?.();
}

const isFresh = (entry) => Boolean(entry) && Date.now() - entry.at < (entry.failed ? FAILED_MS : FRESH_MS);

async function pump() {
  if (working) return;
  working = true;
  try {
    while (queue.size) {
      const seriesId = queue.values().next().value;
      queue.delete(seriesId);
      if (isFresh(counts.get(seriesId))) continue;
      try {
        const { episodes } = await loadEpisodes(seriesId);
        const known = episodes.filter((e) => e.hasDub !== null);
        const entry = known.length
          ? { dub: episodes.filter((e) => e.hasDub === true).length, total: episodes.length, at: Date.now() }
          : { dub: null, total: episodes.length, at: Date.now(), failed: true };
        counts.set(seriesId, entry);
        saveSoon();
      } catch (error) {
        if (error?.status === 429) {
          queue.add(seriesId);
          await wait(Math.max((error.retryAfter || 0) * 1000, RATE_WAIT_MS));
          continue;
        }
        counts.set(seriesId, { dub: null, total: 0, at: Date.now(), failed: true });
      }
      await wait(GAP_MS);
    }
  } finally {
    working = false;
  }
}

function enqueue(seriesId) {
  if (queue.size >= MAX_QUEUE) return;
  queue.add(seriesId);
  pump();
}

export async function dubCounts(items) {
  await loadCache();
  const result = {};
  for (const raw of (Array.isArray(items) ? items : []).slice(0, MAX_ITEMS)) {
    const id = String(raw?.id ?? "");
    if (!isId(id) || result[id]) continue;
    const titles = (Array.isArray(raw.titles) ? raw.titles : []).filter((t) => typeof t === "string").slice(0, 4);
    const malId = isId(raw.malId) ? String(raw.malId) : "";

    const { seriesId } = await findSeries({ animeId: id, malId, titles });
    if (!seriesId) {
      const status = catalogStatus();
      result[id] = { state: status.complete && status.series ? "none" : "pending", dub: null };
      continue;
    }
    const entry = counts.get(seriesId);
    if (isFresh(entry)) {
      result[id] = entry.dub === null ? { state: "none", dub: null } : { state: "ready", dub: entry.dub };
      continue;
    }
    enqueue(seriesId);
    result[id] = { state: "pending", dub: null };
  }
  return result;
}

export function dubQueueInfo() {
  return { queued: queue.size, cached: counts.size, working };
}
