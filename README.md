# HugAnime

```
npm install
npm start
```

Then open http://localhost:3000 (Node 18 or newer).

`npm install` installs Express and compression (the only two dependencies). Use `npm run dev` to restart automatically when the server code changes.
Settings live in `.env` (copy `.env.example` to `.env`; it is gitignored). `server/config.js` loads it on start. Real environment variables override the file.

Change the port with `PORT=4000 npm start` (macOS/Linux) or `set PORT=4000 && npm start` (Windows cmd).

## S-2 server
S-2 needs MegaPlay's own episode id, which `npm start` looks up from the Anikoto catalog (`anikoto.js`, routes `/s2-episode` and `/s2-debug`).
- On the first start the server downloads the whole Anikoto list in the background (about 90 requests, 3 to 4 minutes, it respects the API's rate limit)
  and keeps it in `data/.anikoto-catalog.json`. While that runs, S-2 stays visible but may play the trailer; try again after a few minutes.
  An interrupted download continues where it stopped, and the list is refreshed every 12 hours.
- If one anime still shows the trailer, open `/s2-debug?animeId=<anilistId>&title=<title>` to see why.
  To force a match, create `data/s2-series.json` containing `{ "<anilistId>": <anikotoSeriesId> }` (the series id is the number in `https://anikotoapi.site/series/<id>`).

## VidStream-1, VidStream-2 and Vidplay
All three use the same Anikoto episode id (the `/s2-episode` lookup above) and only differ in the player address (`public/js/core/servers.js`):
- VidStream-1: `https://megaplay.buzz/videojs/stream/s-2/{episodeId}/{sub|dub}`
- VidStream-2: `https://megaplay.buzz/stream/s-2/{episodeId}/{sub|dub}?autostart=true`
- Vidplay: `https://vidtube.site/stream/s-2/{episodeId}/{sub|dub}?autostart=true`
- Ani: `https://ani.pm/embed/ani/{anilistId}/{episode}/{sub|dub}` (manual pick only, no Auto Skip / Auto Next yet)

## Auto Skip (S-2 servers)
Turn on **Auto Skip** under the player. It uses the free AniSkip database (the server fetches it through `/skip-times`, see `aniskip.js`)
and the playback time that the MegaPlay player reports to the page (`public/js/features/autoskip.js`).
- **Ending:** when it starts, the next episode plays (if only a short scene follows it).
- **Opening:** the page asks the player to jump to the end of the opening. MegaPlay documents no command for this, so several common
  message formats are tried and the result is checked. If the player never jumps, a short note says so once and the opening is left alone on that server.
- It needs the anime's MAL id and an entry in AniSkip for that episode; episodes without one are simply left alone. HiLegacy is not supported (its player reports nothing).

## Hiding servers that don't have an episode
`npm start` also runs the availability check at `/server-check`. The watch page uses it to hide servers
(or the whole SUB / DUB row) that don't have the episode you're on. If a check can't be made, the server stays visible.
- On a live host, run `npm start` there as well; the page finds `/server-check` on its own address.
- Some embed sites want a referrer when checked: `REFERER=https://your-site npm start`.
- Opened through another static server (e.g. Live Server) there is no `/server-check`, so only Vidplay and BYFMS can be checked.

## Dub badges on the home cards

Each home card shows a mic + the number of episodes that have an English dub (nothing is shown when there is no dub).
The count comes from the Anikoto episode list (the same data the watch page uses) through `POST /dub-counts` (`dubcount.js`).
Anikoto is rate limited, so lookups go through one slow queue and are cached on disk in `data/.dub-counts.json`
(`DUB_CACHE_HOURS`, default 6; `DUB_QUEUE_GAP_MS`, default 3000). The first visit fills in badges a few at a time.

## Status page
The footer's **Status** link opens `/status` (always without `.html`; `/status.html` redirects to it).
`npm start` also runs the checks behind it (`server/lib/status.js`, shown through `GET /status-data`), every 2 minutes (`STATUS_INTERVAL_MS`, minimum 30000).
- **Servers:** VidStream-1, VidStream-2, Vidplay and Ani with their ping. A server is *operational* when the host it plays from answers
  (and, for the three that need it, the Anikoto episode lookup too). Select one to see its ping, 30-day uptime, player address and what it depends on.
- **Website:** the site's own pages (Home, All Anime, Watch, Schedule, Recent, My List, asked from the server like a visitor) plus AniList's data and image hosts.
- **AI:** the home-page assistant. It has no AI service behind it (it plays prepared answers), so this checks that `ai-assistant.js`, `ai-assistant.css` and
  every voice clip named in the script are served. A missing clip (right now `auto-skip.mp3`) shows as *degraded* until you add the file.
- *Operational* = answers correctly; *degraded* = slower than 5 seconds (or a voice clip is missing); *down* = timeout, network error, 5xx or a wrong answer. A 429 counts as operational.
- The bars are one day each (UTC), newest on the right, kept per server in `data/.status-history.json`. Days when the server was off have no bar.
- The checks run from the machine that runs `npm start`, so they say "reachable from the server", not "reachable from every visitor".
- To rename a server or add one, edit `SERVERS` in `server/lib/status.js` (the names follow `SERVER_LIST` in `public/js/pages/watch.js`).

## Updated page
The menu's **Updated** entry opens `/updated`, which is the same `all-anime-index.html` page (`server/index.js` serves it for that address).
`Js/filter.js` sees the address and lists the anime by the episode that aired most recently, newest first. The data is AniList's airing schedule
(the last few days, read in a few pages and kept for 5 minutes), one card per anime. Each card shows its newest episode ("EP 12 · 2h ago")
and opens `/watch?id=<anime>&ep=<that episode>` directly. The 18+ switch of the search applies here too. The filters are hidden on this page.

## Popular page
The sidebar's **Popular** entry opens `/popular`, which uses the same layout as `all-anime-index.html`.
`Js/filter.js` loads anime from AniList, sorted by score with a minimum popularity threshold to distinguish the listing from All Anime. The shared Top Anime ranking also uses AniList.
