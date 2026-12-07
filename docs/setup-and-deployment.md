# Setup and deployment

## Run
1. Node 18 or newer.
2. `npm install` (Express + compression).
3. Copy `.env.example` to `.env`.
4. `npm start` (or `npm run dev`), then open http://localhost:3000. Do not open the html files from disk: the pages use absolute paths and the server endpoints.
5. `npm run check` before zipping or deploying.

## Environment variables (`.env`)
| Variable | Purpose |
|---|---|
| `PORT` | server port, default 3000 |
| `REFERER` | referer sent when the server-check probes embed hosts |
| `TMDB_API_KEY` | spotlight title logos (free key from themoviedb.org/settings/api; v3 key or v4 read token). Empty = title text |
| `ANIME_IDS_URL` | AniList to TMDB id list, default Fribb anime-lists |
| `ANIKOTO_*`, `ANISKIP_API` | S-2 catalog tuning, AniSkip host |
| `STATUS_INTERVAL_MS` | Status page re-check interval, minimum 30000 |

## Data files (`data/`)
- `s2-series.json`: hand-edited Anikoto overrides.
- `.anikoto-catalog.json`: downloaded Anikoto list. Keep it, re-crawling takes minutes.
- `.anime-ids.json`, `.anime-logos.json`, `.dub-counts.json`, `.status-history.json`: caches, safe to delete, never zip them.

## Things that trip people up
- A deployed service worker caches images and core files; hard refresh after editing locally.
- Never serve the project root. Only `public/` is the web root.
