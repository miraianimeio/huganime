# Feature notes and where to edit

- **Footer** (`css/footer.css`): `.hug-footer::before` art `/assets/footer-art.jpg` (left 42%, opacity .55). Join pill anchors `.hug-footer_social--reddit` / `--discord` in each page's footer markup. Links: Guides `/guides`, Status, Request Anime, Contact `/contact`, "Devs" (`data-story-open`) opens Our Story.
  - Discord `https://discord.gg/62eF7Vg38`; Reddit `https://www.reddit.com/user/Mirai-Animedev/`.
- **Our Story modal** (`js/features/story-modal.js`): constants `TITLE` / `TEXT`; image from `data-story-image` (`/assets/devs-story.jpg`). Anime-modal bottom-sheet look with a dark swipe handle. Touch listeners ONLY on handle + banner.
- **Contact** (`contact.html`, `js/pages/contact.js`): builds `mailto:` to hidden `#ct-email`, placeholder `contact@huganime.example` — user must replace.
- **Guides** (`guides.html`, `js/pages/guides.js`): tabs via `?t=access|playback`. No Mana & Ranks / Watch2Gether / Community.
- **Home notices** (`js/pages/home-notices.js`; `.home-notices`, `.home-notice`, `.home-pinned` carousel ≤640px, `.home-share`) above Continue Watching; mobile grid `minmax(0,1fr)`.
- **Spotlight hero** (`js/pages/spotlight.js`, `.spotlight_*` in home.css): slides crossfade with opacity (0.6s desktop, 0.4s mobile). Do NOT use translateX slide-over (showed a hard seam and shifted text mid-transition). Swipe = pointer events on touch (`SWIPE_PX`).
- **Auth modal** (`js/features/auth-modal.js`): lazy sign-in form; art `/assets/auth-character.webp` preloaded.
- **Welcome audio** (home.html `.ha-welcome`, `<audio id="haWelcomeAudio" data-src="/assets/welcome.mp3">`): plays on visits 1, 3, 5.
- **AI assistant** (`js/features/ai-assistant.js`): loads `/css/ai-assistant.css`, voice clips from `/assets/voice/`.
- **Watch player**: third-party MegaPlay iframe; postMessage `time` / `watching-log`; seek only.
- **S-2 episodes**: `server/providers/anikoto.js`; manual overrides `data/s2-series.json` (`"<anilistId>": <anikotoSeriesId>`).
- **Spotlight design** (KotoPlay-style): `#N SPOTLIGHT` rank with slash bar and flame, TMDB title logo instead of the title text (`.spotlight_logo`, falls back to `.spotlight_title`), meta chips, 2-line description, skewed Watch now / Details buttons (Details links to `/details?id=<id>`; it replaced the old Add to list button), dot pagination `.spotlight_dots`, square arrows. Needs `TMDB_API_KEY` for logos.

## Details page (`/details/<slug>?id=<AniList id>`)
- Files: `public/details.html`, `public/css/details.css` (`.dt_*`), `public/js/pages/details.js`. The route is `details` in `PAGES` (`server/routes/pages.js`, like `watch` it accepts a path after it). The URL is rewritten to `/details/<slug>?id=` after load; `/details/<id>` also works.
- Banner (`.dt_hero`): AniList banner image (or blurred cover) underneath, then an iframe filling the hero (same 16:9 cover sizing as `.spotlight_trailer`). Source = episode 1 on VidStream-2 (`vs2`) found with `lookupEpisodeId` (`/s2-episode`), language from `huganime-lang` (falls back to the other language when `hasDub`/`hasSub` is false). If episode 1 has no source it uses the AniList trailer. Not shown with `prefers-reduced-motion` or Save-Data. The iframe is removed when the hero scrolls out of view and mounted again when it returns. Merged seasons use the first part for episode 1.
- The round speaker button toggles `is-live`: the banner stops being click-through so the viewer can use the player's own controls (sound, fullscreen). Cross-origin iframes cannot be muted or unmuted from our code.
- Gradients are used only for the banner scrims, like the spotlight.
- Episode data: ani.zip (`anizip_<id>` in persistentCache, shared with the watch page) for title, synopsis, thumbnail, air date; AniList `streamingEpisodes` as thumbnail fallback; Jikan episode pages for filler/recap flags (`jikan_flags_<malId>`, skipped for merged seasons); `/dub-counts` for the DUB badge (episodes up to the dub count, others show SUB). Episode cards link to `/watch/<slug>/ep-N?id=`.
- Title logo comes from `/anime-logos` and the shared `huganime-logos-v1` cache; the `<h1>` stays for screen readers (`.has-logo`).
- Watch now continues from `watchHistory` when the anime is in it. The + button writes `huganime-list`.
- Entry points: the Details button in the anime modal (`features/modal.js`) and the Related / More like this cards on the page itself.
- Mobile (max-width 860px): the poster and side column are hidden and `#dt-info` is moved into the Details tab (`.dt_tab--details`, hidden on desktop).

## Mini player
- Code: `js/features/miniplayer.js` (classic script, `window.HugMini`: `publish`, `tick`, `clear`), styles in `css/miniplayer.css`, hooks in `js/pages/watch.js` (`startPlayback`, `recordProgress`, `hugmini:close`).
- Watch page: IntersectionObserver on `#player`; when it scrolls out the top, `#player.is-docked` makes `#player-stage` fixed (no iframe reload).
- Other pages: if `huganime-mini-v1` exists in `sessionStorage`, an `<aside class="mini">` iframe resumes from the stored time using the same seek messages as the watch page.
- Trailers are never mirrored; opening the watch page clears the mini state.
