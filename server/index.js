import express from "express";
import compression from "compression";
import path from "node:path";
import { config } from "./config.js";
import { router as apiRouter } from "./routes/api.js";
import { pages } from "./routes/pages.js";
import { startCatalog } from "./providers/anikoto.js";
import { startStatus } from "./lib/status.js";
import { startLogos } from "./providers/tmdb.js";

const app = express();

app.disable("x-powered-by");
app.use(compression());

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

app.use(apiRouter);
app.use(pages);

const LONG_CACHE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".woff", ".woff2", ".svg", ".ico"]);

app.use(express.static(config.publicDir, {
  dotfiles: "deny",
  index: "index.html",
  etag: true,
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".mp3") res.setHeader("Cache-Control", "public, max-age=3600");
    else if (LONG_CACHE.has(ext)) res.setHeader("Cache-Control", "public, max-age=86400");
    else res.setHeader("Cache-Control", "no-cache");
  }
}));

app.use((req, res) => {
  res.status(404).type("text/plain").send("Not found");
});

app.use((error, _req, res, _next) => {
  if (error?.type === "entity.too.large") return res.status(413).json({ error: "request too large" });
  if (error?.type === "entity.parse.failed") return res.status(400).json({ error: "invalid JSON" });
  console.error("Unhandled error:", error);
  if (res.headersSent) return;
  res.status(500).json({ error: "Internal server error" });
});

app.listen(config.port, () => {
  console.log(`HugAnime is running:  http://localhost:${config.port}`);
  startCatalog().catch((error) => console.warn("[s-2] catalog not started:", error.message));
  startLogos().catch((error) => console.warn("[logos] not started:", error.message));
  startStatus().catch((error) => console.warn("[status] not started:", error.message));
});
