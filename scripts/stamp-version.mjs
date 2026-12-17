#!/usr/bin/env node
// Cache-busting: append ?v=<content hash> to every CSS/JS URL, so browsers
// fetch a file again exactly when it changes, and never mix old and new files.
//
//   node scripts/stamp-version.mjs          stamp the files
//   node scripts/stamp-version.mjs --check  exit 1 if any stamp is out of date
//
// Run it after editing anything in assets/ and before committing.
// Each file's hash covers the stamps of the files it imports, so a change in
// tips.js also changes app.js's stamp and index.html's reference to it.

import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const stale = [];

const hash = (text) => createHash("sha1").update(text).digest("hex").slice(0, 10);

function save(file, before, after) {
  if (before === after) return;
  stale.push(relative(root, file));
  if (!check) writeFileSync(file, after);
}

// JS modules: stamp static imports ("./x.js") leaf-first, then hash the result.
const jsHash = new Map();
function stampJs(file) {
  if (jsHash.has(file)) return jsHash.get(file);
  jsHash.set(file, null); // guards against import cycles
  const before = readFileSync(file, "utf8");
  const after = before.replace(/(\bfrom\s+["'])(\.{1,2}\/[\w./-]+\.js)(?:\?v=\w+)?(["'])/g, (_, a, path, z) => {
    const v = stampJs(join(dirname(file), path));
    return `${a}${path}${v ? `?v=${v}` : ""}${z}`;
  });
  save(file, before, after);
  const h = hash(after);
  jsHash.set(file, h);
  return h;
}

// index.html: stamp the stylesheet and the entry module.
const indexFile = join(root, "index.html");
const before = readFileSync(indexFile, "utf8");
const after = before.replace(/((?:href|src)=")(assets\/(?:css|js)\/[\w.-]+\.(css|js))(?:\?v=\w+)?(")/g, (_, a, path, ext, z) => {
  const file = join(root, path);
  const v = ext === "js" ? stampJs(file) : hash(readFileSync(file, "utf8"));
  return `${a}${path}?v=${v}${z}`;
});
save(indexFile, before, after);

if (check) {
  if (stale.length) {
    console.error(`Version stamps are out of date in: ${stale.join(", ")}\nRun: node scripts/stamp-version.mjs`);
    process.exit(1);
  }
  console.log("Version stamps are up to date.");
} else {
  console.log(stale.length ? `Stamped: ${stale.join(", ")}` : "Nothing to stamp; already up to date.");
}
