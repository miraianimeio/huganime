import { SERVER_PROFILES, SERVER_IDS, PROBE_ENDPOINT, S2_ENDPOINT, buildEmbedUrl } from "./servers.js";

const LANGUAGES = ["sub", "dub"];

const keyOf = (server, language) => `${server}:${language}`;

function looksLikeErrorPage(body) {
  const title = (body.match(/<title[^>]*>(.*?)<\/title>/i)?.[1] || "").trim();
  if (/^Error\b/i.test(title)) return true;
  return /Error:\s*Failed to fetch|>\s*404\s*</i.test(body)
    || /<span[^>]*>\s*\/\/\s*Error\s*<\/span>[\s\S]*?<span[^>]*class=["'][^"']*\bcode\b[^"']*["'][^>]*>\s*404\s*<\/span>/i.test(body)
    || /<h1[^>]*class=["'][^"']*\btitle\b[^"']*["'][^>]*>\s*Not\s*<span[^>]*>\s*found\.\s*<\/span>\s*<\/h1>/i.test(body);
}

export async function probeServer(server, language, ids, episode, { pages = false, referer = "", timeoutMs = 7000 } = {}) {
  const profile = SERVER_PROFILES[server];
  if (!profile) return false;

  if (profile.lookup || profile.skipProbe) return null;

  const id = ids[profile.idField];
  if (!id) return false;

  if (profile.probe?.apiUrl) {
    try {
      const response = await fetch(`${profile.probe.apiUrl}/${id}/${episode}/${language}`, { signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 200) {
        const data = await response.json().catch(() => null);
        return Boolean(data?.data);
      }
      if ([400, 404, 502].includes(response.status)) return false;
      return null;
    } catch {
      return null;
    }
  }

  if (!pages) return null;
  const url = buildEmbedUrl({ server, language, animeId: ids.animeId, malId: ids.malId, episode });
  if (!url) return false;
  try {
    const response = await fetch(url, {
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0", ...(referer ? { Referer: referer } : {}) },
      signal: AbortSignal.timeout(timeoutMs + 1000)
    });
    const body = (await response.text()).slice(0, 50000);
    if ([401, 403, 429].includes(response.status) || response.status >= 500) return null;

    if (profile.probe?.requires) {
      if (!response.ok) return false;
      return body.includes(profile.probe.requires);
    }

    if ([400, 404, 410].includes(response.status)) return false;
    if (looksLikeErrorPage(body)) return false;
    return response.ok ? true : null;
  } catch {
    return null;
  }
}

export async function probeAll(ids, episode, options) {
  const jobs = SERVER_IDS.flatMap((server) => LANGUAGES.map((language) => [server, language]));
  const results = await Promise.all(jobs.map(([server, language]) => probeServer(server, language, ids, episode, options)));
  return Object.fromEntries(jobs.map(([server, language], i) => [keyOf(server, language), results[i]]));
}

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();

const episodeIdCache = new Map();

export function lookupEpisodeId({ animeId, malId, episode, titles = [] }) {
  const key = `${animeId}:${episode}`;
  const hit = episodeIdCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;

  const query = new URLSearchParams({ animeId, malId: malId || "", episode });
  for (const title of titles.filter(Boolean).slice(0, 8)) query.append("title", title);

  const promise = fetch(`${S2_ENDPOINT}?${query}`, { signal: AbortSignal.timeout(15000) })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((info) => {
      if (!info || (!info.episodeId && (info.transient || (info.reason && /still loading|HTTP|fetch|network|timeout/i.test(info.reason))))) episodeIdCache.delete(key);
      return info;
    });
  episodeIdCache.set(key, { at: Date.now(), promise });
  return promise;
}

export async function checkAvailability({ animeId, malId, episode }) {
  const cacheKey = `${animeId}:${malId || ""}:${episode}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const ids = { animeId, malId: malId || "" };
  let result = null;

  if (PROBE_ENDPOINT) {
    try {
      const query = new URLSearchParams({ animeId, malId: ids.malId, episode });
      const response = await fetch(`${PROBE_ENDPOINT}?${query}`, { signal: AbortSignal.timeout(9000) });
      if (response.ok) result = (await response.json())?.availability || null;
    } catch {
      result = null;
    }
  }

  if (!result) result = await probeAll(ids, episode, { pages: false });

  cache.set(cacheKey, { at: Date.now(), value: result });
  return result;
}