# Front end

## Pages (`public/*.html`)
home, details (anime details page, `/details/<slug>?id=`), index (landing; fixed `body::before` art, so body background must stay transparent), all-anime-index (browse/search; also served at `/updated` and `/completed`), watch, schedule, recent, my-list, popular, status, contact, guides, tiktok, filter.

## CSS (`public/css`, flat)
navbar, nav-links, home, details, footer, modal, anime-card, filter, watch, library, schedule, status, contact, guides, landing, account-menu, auth-modal, custom-theme, ai-assistant, home-schedule, scrollbar, tiktok.
- Theme: `:root[data-theme="orange|blue|pink|red"]` sets `--accent` / `--accent-rgb`. Panels `#0d0d10`, page black, lines 8% white. Flat colours only, Inter font stack.
- Keep in sync: `.nav-drawer-close` in navbar.css AND home.css; anime-card/pill rules in anime-card.css AND home.css.

## JS (`public/js`)
- `core/`: api-client, errors, escape, storage, anilist-client, servers, server-check (servers + server-check are shared with the server).
- `features/` (reusable, loaded on many pages): navbar, slidebar (theme/language preferences, not a slider), modal (anime bottom sheet), search, filter, library, auth-modal, account-menu, story-modal, custom-theme, ai-assistant, title-lang, dub-badges, merged-seasons, autoskip, history, miniplayer.
- `pages/` (one page each): home → spotlight, topanime, upcoming, rows, home-schedule, home-notices; watch → watch, comments, serverfallback; details → details; contact, guides, status, schedule, tiktok, tiktok-data.
- URLs in html/js/css are absolute: `/css/x.css`, `/js/<dir>/x.js`, `/assets/x`.
- `home.html` lazy-loads `modal`, `search`, `ai-assistant` from `/js/features/` after idle.
- `features/custom-theme.js` is loaded on demand by `slidebar.js` via `new URL("custom-theme.js", SCRIPT_SRC)`, so they must stay in the same folder.

## localStorage keys
`huganime-local-account-v1`, `huganime-local-login-v1`, `huganime-local-profile-v1` (local-only accounts; `html.acct-signed-in`), `watchHistory`, `huganime-notices-closed-v1`, `huganime-theme`, `huganime-lang`, `huganime-custom-theme`.

## Gotchas
- Global `img{max-width:100%}` caps zoomed images; use `max-width:none`.
- `:root` background covers `z-index:-1` pseudo-elements.
- Offline sandbox tests: Font Awesome CDN icons and AniList do not load.

## Soft navigation (PJAX)
- `features/pjax.js` must stay the first script in `<head>` so its `addEventListener`/`setInterval` tracking sees every page script.
- Persistent nodes carry `data-persist` (mini player host, progress bar). Everything else in `<body>` is replaced.
- Page scripts must be re-runnable: classic scripts are IIFEs, no top-level `const/let`, no `DOMContentLoaded`-only init without a `readyState` check (the swap also dispatches synthetic `DOMContentLoaded`/`load`).
- Only paths matching `INTERNAL` in pjax.js are soft-navigated; landing (`/`), TikTok, filter redirect and any page without the pjax script do a normal load.
- Persistent scripts (pjax.js, miniplayer.js) are skipped when a page's script list is re-run.
