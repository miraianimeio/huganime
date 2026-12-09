# Architecture

HugAnime is a static front end (`public/`) served by a small Express 4 server (`server/`). The server also hosts a few JSON endpoints that the watch page and the Status page call. Anime data comes straight from AniList in the browser.

## Layout
```
HugTest/
├─ CLAUDE.md                 rules + index for Claude
├─ README.md · package.json · .env(.example) · .gitignore
├─ docs/                     this documentation
├─ data/                     runtime data (s2-series.json is hand-edited; .*.json are caches, never zip them)
├─ server/
│  ├─ index.js               Express app: compression, headers, api router, pages, static, 404, error handler
│  ├─ config.js              .env loader + config { rootDir, port, publicDir, dataDir, referer }
│  ├─ lib/                   http.js (isId, asyncHandler, refererFor), dubcount.js, status.js
│  ├─ providers/             anikoto.js (S-2 episode lookup), aniskip.js (skip times)
│  └─ routes/                api.js (JSON endpoints), pages.js (clean URLs)
└─ public/
   ├─ *.html                 pages
   ├─ assets/                images, audio, voice/
   ├─ css/                   flat stylesheets
   └─ js/ core/ features/ pages/
```

## Request flow
1. `compression`, then `X-Content-Type-Options: nosniff`.
2. `routes/api.js` (mounted at `/`, paths listed in api-reference.md).
3. `routes/pages.js`: `/home.html` and `/contact/` redirect (301) to clean URLs; `/home`, `/watch`, `/details` etc. send the matching html with `Cache-Control: no-cache`; `/updated` and `/completed` send `all-anime-index.html`.
4. `express.static(public)`: `/` serves `index.html` (landing). html/css/js `no-cache`, images 1 day, mp3 1 hour. Dotfiles denied.
5. 404 text, then the error handler (413 `request too large`, 400 `invalid JSON`, else 500).

## Shared code
`public/js/core/servers.js` and `public/js/core/server-check.js` are ES modules imported by both the browser (watch page) and the server (`routes/api.js`, `lib/status.js`). Keep them free of browser-only globals.

## ES modules
Server is ESM (`"type":"module"`). Front end: only `watch.js` is a `type="module"` script (imports core/ and features/). Other scripts are classic IIFEs loaded with `<script src>` and talk through `window` globals and localStorage.

## Service worker (`public/service-worker.js`)
Scope `/`, registered on load from `js/features/navbar.js`. Same-origin GET only; skips range requests, the JSON endpoints (`server-check`, `s2-episode`, `s2-debug`, `skip-times`, `status-data`, `dub-counts`) and itself.
- Navigations: network first, cached copy when offline, `/home` as last fallback (cache `huganime-v3-pages`).
- `.js` `.css` `.json`: stale-while-revalidate (cached copy now, refreshed in the background).
- Images and fonts: cache first.
- Precache list (`PRECACHE`): `/home`, core css, logos. Static cache `huganime-v3-static`.
- To force every visitor to drop old caches, bump `VERSION`. Cross-origin (AniList, covers) is never cached.

## Checks (`npm run check`, `scripts/check.mjs`)
Runs `node --check` on server, public/js, scripts and the service worker; verifies relative imports resolve; verifies every `src`/`href`/`data-src` in html and every `/assets|css|js/...` string in js/css points to an existing file under `public/` (page links are checked against `PAGES`); fails on leftover `Public/ Assets/ Css/ Js/` paths and on comments in html/css. Run it before every zip.

## Spotlight title logos (`server/providers/tmdb.js`)
`public/js/pages/spotlight.js` posts the visible slides to `/anime-logos`. The server maps AniList id to a TMDB id with the Fribb anime-lists dataset (downloaded on start, refreshed weekly, `data/.anime-ids.json`); if an anime is not in it, it searches TMDB by title (Animation genre only). Then `/{tv|movie}/{id}/images` gives the logos: only `.png`, preferring English, then Japanese, then no language, then highest vote. The browser caches results for 7 days (`huganime-logos-v1`). The slide shows the title text until the logo is ready (max 3s), and keeps the text for screen readers when a logo is shown.
