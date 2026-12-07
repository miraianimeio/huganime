export const SERVER_PROFILES = {
  s2: {
    label: "S-2",
    host: "https://megaplay.buzz",
    path: "/videojs/stream/s-2",
    idField: "episodeId",
    route: "episode-id",
    lookup: true,
    params: {
      sub: { base: {}, skip: {} },
      dub: { base: {}, skip: {} }
    }
  },
  vs2: {
    label: "VidStream-2",
    host: "https://megaplay.buzz",
    path: "/stream/s-2",
    idField: "episodeId",
    route: "episode-id",
    lookup: true,
    params: {
      sub: { base: { autostart: "true" }, skip: { autostart: "true" } },
      dub: { base: { autostart: "true" }, skip: { autostart: "true" } }
    }
  },
  vidplay: {
    label: "Vidplay",
    host: "https://vidtube.site",
    path: "/stream/s-2",
    idField: "episodeId",
    route: "episode-id",
    lookup: true,
    params: {
      sub: { base: { autostart: "true" }, skip: { autostart: "true" } },
      dub: { base: { autostart: "true" }, skip: { autostart: "true" } }
    }
  },
  dghg: {
    label: "DGHG",
    host: "https://zokoanime.video",
    path: "/stream/mal",
    idField: "malId",
    params: {
      sub: { base: { autostart: "false" }, skip: { autostart: "true" } },
      dub: { base: { autoplay: "0" },      skip: { autoplay: "1" } }
    }
  }
};

export const SERVER_IDS = Object.keys(SERVER_PROFILES);

export const PROBE_ENDPOINT = "/server-check";
export const S2_ENDPOINT = "/s2-episode";

const isPositiveInt = (v) => Number.isInteger(Number(v)) && Number(v) > 0;

export function buildEmbedUrl(ctx = {}) {
  const profile = SERVER_PROFILES[ctx.server];
  if (!profile) return "";

  const language = ctx.language === "dub" ? "dub" : ctx.language === "sub" ? "sub" : null;
  if (!language) return "";

  const id = ctx[profile.idField];
  if (!isPositiveInt(id)) return "";

  const rule = profile.params[language];
  const on = (v) => Number(v) === 1 || v === true;
  const chosen = on(ctx.autoSkip) || on(ctx.autoplay) ? rule.skip : rule.base;
  const query = new URLSearchParams(chosen).toString();
  const tail = query ? `?${query}` : "";

  if (profile.route === "episode-id") return `${profile.host}${profile.path}/${Number(id)}/${language}${tail}`;

  if (!isPositiveInt(ctx.episode)) return "";
  return `${profile.host}${profile.path}/${Number(id)}/${Number(ctx.episode)}/${language}${tail}`;
}