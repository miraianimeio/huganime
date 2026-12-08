# CLAUDE.md — HugAnime

Read this BEFORE editing. UPDATE it and `docs/` AFTER every edit.

## Rules
1. No code comments (JS, CSS, HTML). Document in `docs/` instead.
2. After every change: update the right file in `docs/`, add a line to `docs/changelog.md`, run `npm run check`.
3. Flat colours only (no gradients), Inter font stack, theme via CSS variables.
4. Server is ES modules + Express 4 + compression (only dependencies). Front end is plain HTML/CSS/JS, no build step.
5. Never copy `.env` secrets into docs. Zip deliveries without `data/.dub-counts.json`, `data/.status-history.json`, `data/.anime-ids.json`, `data/.anime-logos.json` and `node_modules`. KEEP `data/.anikoto-catalog.json` (the downloaded Anikoto list; deleting it forces a slow re-crawl).
6. User writes Taglish; reply in Taglish/English.

## Run
`npm install` then `npm start` (`node server/index.js`, port from `PORT`/`.env`, default 3000). Clean URLs: `/`, `/home`, `/contact`, `/guides`, `/status`, `/recent`, `/schedule`, `/my-list`, `/popular`, `/all-anime-index`, `/watch`, `/details`.

## Map
- `scripts/check.mjs` (`npm run check`: run before every zip)
- `public/service-worker.js` (offline cache; see docs/architecture.md)
- `server/` index.js (Express app), config.js, lib/ (http, dubcount, status), providers/ (anikoto, aniskip), routes/ (api, pages)
- `public/` pages `*.html`, `assets/`, `css/` (flat), `js/core|features|pages`
- `data/` runtime data; `docs/` full documentation

## Docs index
architecture.md · api-reference.md · frontend.md (files, CSS/JS map, storage keys, gotchas) · features.md (where to edit footer links, Our Story text, contact email, notices, spotlight) · performance.md · changelog.md

## Must-know
- Paths in html/js/css are absolute: `/css/x.css`, `/js/<core|features|pages>/x.js`, `/assets/x`.
- `public/js/core/servers.js` and `server-check.js` are imported by the server too: keep them browser-global-free.
- Spotlight uses opacity crossfade, not slide-over.
- `.nav-drawer-close` exists in navbar.css and home.css: edit both.
