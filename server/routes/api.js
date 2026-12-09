import express from "express";
import { config } from "../config.js";
import { asyncHandler, isId, refererFor } from "../lib/http.js";
import { probeAll } from "../../public/js/core/server-check.js";
import { resolveEpisode, debugInfo } from "../providers/anikoto.js";
import { getSkipTimes } from "../providers/aniskip.js";
import { getLogos, logosEnabled } from "../providers/tmdb.js";
import { dubCounts, dubQueueInfo } from "../lib/dubcount.js";
import { statusSnapshot } from "../lib/status.js";

export const router = express.Router();

const CHECK_TTL = 5 * 60 * 1000;
const checkCache = new Map();

const noStore = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};

router.get("/server-check", noStore, asyncHandler(async (req, res) => {
  const { animeId, malId, episode } = req.query;
  if (!isId(animeId) || !isId(episode)) return res.status(400).json({ error: "animeId and episode are required" });

  const key = `${animeId}:${malId}:${episode}`;
  const hit = checkCache.get(key);
  if (hit && Date.now() - hit.at < CHECK_TTL) return res.json({ availability: hit.value });

  const availability = await probeAll(
    { animeId, malId: isId(malId) ? malId : "" },
    episode,
    { pages: true, referer: refererFor(req, config.referer) }
  );
  checkCache.set(key, { at: Date.now(), value: availability });
  res.json({ availability });
}));

function s2Params(query) {
  const { animeId, malId, episode } = query;
  if (!isId(animeId) || !isId(episode)) return null;
  const rawTitles = [].concat(query.title ?? []);
  const titles = rawTitles.slice(0, 8).map((t) => String(t).slice(0, 160)).filter(Boolean);
  return { animeId, malId: isId(malId) ? malId : "", episode, titles };
}

router.get("/s2-episode", noStore, asyncHandler(async (req, res) => {
  const params = s2Params(req.query);
  if (!params) return res.status(400).json({ error: "animeId and episode are required" });
  res.json(await resolveEpisode(params));
}));

router.get("/s2-debug", noStore, asyncHandler(async (req, res) => {
  const params = s2Params(req.query);
  if (!params) return res.status(400).json({ error: "animeId and episode are required" });
  res.json(await debugInfo(params));
}));

router.get("/skip-times", noStore, asyncHandler(async (req, res) => {
  const { malId, episode } = req.query;
  if (!isId(malId) || !isId(episode)) return res.status(400).json({ error: "malId and episode are required" });
  res.json(await getSkipTimes({ malId, episode }));
}));

router.get("/status-data", noStore, (_req, res) => {
  res.json(statusSnapshot());
});

router.post("/dub-counts", noStore, express.json({ limit: "20kb" }), asyncHandler(async (req, res) => {
  res.json({ counts: await dubCounts(req.body?.items), queue: dubQueueInfo() });
}));

const MAX_LOGO_ITEMS = 20;

router.post("/anime-logos", noStore, express.json({ limit: "20kb" }), asyncHandler(async (req, res) => {
  if (!logosEnabled()) return res.json({ enabled: false, logos: {} });
  const raw = Array.isArray(req.body?.items) ? req.body.items.slice(0, MAX_LOGO_ITEMS) : [];
  const items = raw
    .filter((item) => isId(item?.id))
    .map((item) => ({
      id: String(item.id),
      format: String(item.format || "").slice(0, 20),
      titles: [].concat(item.titles ?? []).map((t) => String(t).slice(0, 160)).filter(Boolean).slice(0, 3)
    }));
  res.json({ enabled: true, logos: await getLogos(items) });
}));
