# Performance (mobile)

- `content-visibility:auto` on rows; no Ken-Burns / drop-shadow filters on mobile; opacity-pulse skeletons.
- Touch gestures: non-passive `touchmove` only on small regions, use rAF; pointer events get cancelled by browser scroll on phones, so use touch events there.
- Lighthouse ~73 is LCP-bound (hero banner waits on AniList, then a ~244KB image). Options not yet chosen: mobile cover image, chunked slide build, replace Font Awesome with SVGs.
