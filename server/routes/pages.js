import path from "node:path";
import { config } from "../config.js";

export const PAGES = new Set(["home", "my-list", "recent", "schedule", "tiktok", "filter", "all-anime-index", "popular", "completed", "watch", "status", "contact", "guides", "updated", "details"]);
const PAGE_FILE = { updated: "all-anime-index", completed: "all-anime-index" };

function search(req) {
  const i = req.originalUrl.indexOf("?");
  return i < 0 ? "" : req.originalUrl.slice(i);
}

export function pages(req, res, next) {
  if (req.method !== "GET" && req.method !== "HEAD") return next();

  const legacy = /^\/([\w-]+)\.html(\/.*)?$/.exec(req.path);
  if (legacy && PAGES.has(legacy[1])) return res.redirect(301, `/${legacy[1]}${legacy[2] || ""}${search(req)}`);

  const slash = /^\/([\w-]+)\/$/.exec(req.path);
  if (slash && slash[1] !== "watch" && slash[1] !== "details" && PAGES.has(slash[1])) return res.redirect(301, `/${slash[1]}${search(req)}`);

  const [, first, rest] = /^\/([\w-]+)(\/.*)?$/.exec(req.path) || [];
  if (PAGES.has(first) && (first === "watch" || first === "details" || !rest)) {
    return res.sendFile(path.join(config.publicDir, `${PAGE_FILE[first] || first}.html`), {
      headers: { "Cache-Control": "no-cache" }
    });
  }
  next();
}
