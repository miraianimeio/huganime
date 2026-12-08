# API reference (all paths at site root, no /api prefix)

All responses are JSON with `Cache-Control: no-store`. `isId` = 1–9 digits.

| Method | Path | Query / body | Result |
|---|---|---|---|
| GET | `/server-check` | `animeId`, `episode` (ids), `malId` optional | `{ availability }` (cached 5 min per anime/mal/episode); 400 if ids invalid |
| GET | `/s2-episode` | `animeId`, `episode`, `malId?`, `title` (repeatable, max 8) | Anikoto episode resolution |
| GET | `/s2-debug` | same as `/s2-episode` | Debug info + how to fix a missing match (`data/s2-series.json`) |
| GET | `/skip-times` | `malId`, `episode` | `{ found, intro, outro }` from AniSkip |
| GET | `/status-data` | none | Snapshot used by `/status` |
| POST | `/dub-counts` | JSON `{ items }`, max 20kb | `{ counts, queue }` (cache `data/.dub-counts.json`) |

Errors: 400 invalid params / invalid JSON, 413 body too large, 500 internal.

## POST /anime-logos
Body `{ "items": [{ "id": 1, "format": "TV", "titles": ["English", "Romaji"] }] }` (max 20 items, 20kb). Returns `{ "enabled": true, "logos": { "1": "https://image.tmdb.org/t/p/w500/x.png" | null } }`. `enabled:false` (empty `logos`) when `TMDB_API_KEY` is not set. Logos are cached in `data/.anime-logos.json` (30 days, misses 1 day).
