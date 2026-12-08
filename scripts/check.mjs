#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const problems = [];
const counts = { syntax: 0, imports: 0, refs: 0, links: 0, comments: 0 };

const rel = (file) => path.relative(root, file);

function walk(dir, predicate) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full, predicate));
    else if (predicate(entry.name)) found.push(full);
  }
  return found;
}

const jsFiles = [
  ...walk(path.join(root, "server"), (n) => n.endsWith(".js")),
  ...walk(path.join(publicDir, "js"), (n) => n.endsWith(".js")),
  ...walk(path.join(root, "scripts"), (n) => n.endsWith(".mjs")),
  path.join(publicDir, "service-worker.js")
].filter((file) => fs.existsSync(file));

for (const file of jsFiles) {
  counts.syntax += 1;
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (error) {
    problems.push(`syntax   ${rel(file)}\n         ${String(error.stderr).split("\n")[2] ?? ""}`);
  }
}

const IMPORT_RE = /^\s*(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/gm;
for (const file of jsFiles) {
  const source = fs.readFileSync(file, "utf8");
  for (const [, specifier] of source.matchAll(IMPORT_RE)) {
    if (!specifier.startsWith(".")) continue;
    counts.imports += 1;
    if (!fs.existsSync(path.resolve(path.dirname(file), specifier))) {
      problems.push(`import   ${rel(file)}\n         cannot resolve "${specifier}"`);
    }
  }
}

const { PAGES } = await import(pathToFileURL(path.join(root, "server", "routes", "pages.js")).href);

function existsInPublic(ref) {
  const clean = ref.split("?")[0].split("#")[0];
  if (!clean) return true;
  return fs.existsSync(path.join(publicDir, clean.replace(/^\/+/, "")));
}

function checkRef(file, ref) {
  if (/^(?:https?:|\/\/|#|mailto:|tel:|about:|data:|javascript:)/i.test(ref)) return;
  counts.refs += 1;
  if (!ref.startsWith("/")) {
    problems.push(`path     ${rel(file)}\n         not an absolute path: "${ref}"`);
    return;
  }
  const clean = ref.split("?")[0].split("#")[0];
  if (clean === "/" || PAGES.has(clean.replace(/^\/|\/$/g, "").split("/")[0]) || /^\/[\w-]+\.html$/.test(clean) && PAGES.has(clean.slice(1, -5))) {
    counts.links += 1;
    return;
  }
  if (!existsInPublic(ref)) problems.push(`missing  ${rel(file)}\n         "${ref}" does not exist in public/`);
}

for (const file of walk(publicDir, (n) => n.endsWith(".html"))) {
  const source = fs.readFileSync(file, "utf8");
  for (const [, ref] of source.matchAll(/(?:src|href|data-src|data-story-image)="([^"]+)"/g)) checkRef(file, ref);
}

const ASSET_STRING_RE = /["'`(](\/(?:assets|css|js)\/[\w./%()-]+)/g;
for (const file of [...jsFiles.filter((f) => f.startsWith(publicDir)), ...walk(path.join(publicDir, "css"), (n) => n.endsWith(".css"))]) {
  const source = fs.readFileSync(file, "utf8");
  for (const [, ref] of source.matchAll(ASSET_STRING_RE)) {
    counts.refs += 1;
    const isDirectory = ref.endsWith("/");
    const target = path.join(publicDir, ref.replace(/^\/+/, ""));
    if (!fs.existsSync(target) && !(isDirectory && fs.existsSync(target))) {
      problems.push(`missing  ${rel(file)}\n         "${ref}" does not exist in public/`);
    }
  }
}

const legacyNames = /(?:^|[^\w-])(?:Public|Assets|Css|Js)\//;
for (const file of [...walk(publicDir, (n) => /\.(?:html|css|js)$/.test(n)), ...walk(path.join(root, "server"), (n) => n.endsWith(".js"))]) {
  const source = fs.readFileSync(file, "utf8");
  if (legacyNames.test(source)) problems.push(`legacy   ${rel(file)}\n         still refers to Public/, Assets/, Css/ or Js/`);
  if (/\.(?:html|css)$/.test(file) && /<!--|\/\*/.test(source)) {
    counts.comments += 1;
    problems.push(`comment  ${rel(file)}\n         has a comment (project rule: no comments, use docs/)`);
  }
}

console.log(`checked ${counts.syntax} JS files, ${counts.imports} relative imports, ${counts.refs} path refs (${counts.links} page links)`);

if (problems.length === 0) {
  console.log("all checks passed");
  process.exit(0);
}

console.error(`\n${problems.length} problem(s):\n`);
for (const problem of problems) console.error(`  ${problem}\n`);
process.exit(1);
