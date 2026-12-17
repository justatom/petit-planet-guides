#!/usr/bin/env node
// Builds the compact bilingual (EN/TH) data files used by the web app
// from the public Miracle Parade export (https://api.miracleparade.com/v1/export).
//
// Usage:
//   node scripts/build-data.mjs                 # downloads the export
//   node scripts/build-data.mjs path/export.json # uses a local copy
//
// Data credit: Miracle Parade (miracleparade.com), an unofficial fan project.
// Petit Planet and its names belong to HoYoverse.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data");
const ICON_PREFIX = "https://cdn.miracleparade.com/icons/";
const EXPORT_URL = "https://api.miracleparade.com/v1/export";

async function loadExport() {
  const file = process.argv[2];
  if (file) return JSON.parse(await readFile(file, "utf8"));
  console.log("Downloading", EXPORT_URL);
  const res = await fetch(EXPORT_URL, { headers: { "User-Agent": "petit-planet-guides-build" } });
  if (!res.ok) throw new Error(`Export download failed: HTTP ${res.status}`);
  return res.json();
}

// ---------- helpers ----------
/** Bilingual text -> [en] or [en, th] (th only when it differs). */
const T = (o) => {
  if (!o || typeof o !== "object" || Array.isArray(o)) return undefined;
  const en = o.eng ?? null;
  const th = o.tha ?? null;
  if (en == null && th == null) return undefined;
  if (en == null) return [th, th];
  return th && th !== en ? [en, th] : [en];
};
const icon = (u) => (u ? (u.startsWith(ICON_PREFIX) ? u.slice(ICON_PREFIX.length) : u) : undefined);
const num = (v) => (v && typeof v === "object" ? v.value ?? v.game ?? null : v ?? null);
const ids = (arr) => (arr || []).map((x) => x.id).filter(Boolean);
const extraOf = (rec, label) => (rec.extra || []).find((e) => e.label?.eng === label);
const extraEn = (rec, label) => extraOf(rec, label)?.value?.eng ?? null;

// Global EN -> TH dictionary for facet values (colors, materials, types...)
const tr = {};
function addTr(en, th) {
  if (!en || !th || en === th) return;
  if (!tr[en]) tr[en] = th;
}
/** Split a "A, B" style value in both languages and record the pairs. */
function splitPair(val, sep = /\s*[,;]\s*/) {
  if (!val) return [];
  const en = (val.eng || "").split(sep).map((s) => s.trim()).filter(Boolean);
  const th = (val.tha || "").split(sep).map((s) => s.trim()).filter(Boolean);
  if (en.length === th.length) en.forEach((e, i) => addTr(e, th[i]));
  return en;
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function baseEntry(rec, k) {
  const e = { id: rec.id, k, n: T(rec.name) };
  if (T(rec.name)) addTr(rec.name.eng, rec.name.tha);
  const d = T(rec.description);
  if (d) e.d = d;
  const i = icon(rec.icon);
  if (i) e.i = i;
  const sell = num(rec.sellPrice);
  if (sell != null) e.p = sell;
  const buy = num(rec.buyPrice);
  if (buy != null) e.b = buy;
  e.f = {};
  e.r = {};
  const x = (rec.extra || [])
    .filter((ex) => ex.label && ex.value)
    .map((ex) => {
      const row = [T(ex.label), T(ex.value)];
      if (ex.href) row.push(ex.href);
      return row;
    })
    .filter((row) => row[0] && row[1]);
  if (x.length) e.x = x;
  return e;
}

function clean(e) {
  for (const key of ["f", "r"]) {
    if (!e[key]) continue;
    for (const [k, v] of Object.entries(e[key])) {
      if (v == null || (Array.isArray(v) && v.length === 0)) delete e[key][k];
    }
    if (!Object.keys(e[key]).length) delete e[key];
  }
  return e;
}

// ---------- main ----------
const src = await loadExport();
const entries = [];
const byId = new Map();
const push = (e) => {
  entries.push(e);
  byId.set(e.id, e);
};

const planetName = { "planetoid.hexia": "hexia", "planetoid.tafa": "taffeh", "planetoid.starsea": "starsea" };

// Neighbors & NPCs
for (const rec of src.neighbor || []) {
  const e = baseEntry(rec, "neighbor");
  e.f.role = [rec.role === "neighbor" ? "neighbor" : "npc"];
  const g = rec.galaxy?.value;
  e.f.galaxy = [g ? (g === "tafa" ? "taffeh" : g) : "unknown"];
  const bd = rec.birthday?.value;
  if (bd?.month) {
    e.bd = [bd.month, bd.day];
    e.f.month = [String(bd.month)];
  }
  const pr = rec.pronouns?.value;
  if (pr) e.pr = pr;
  const un = T(rec.unlock?.value);
  if (un) e.un = un;
  e.r.loved = ids(rec.lovedGifts);
  e.r.liked = ids(rec.likedGifts);
  e.r.disliked = ids(rec.dislikedGifts);
  const role = extraOf(rec, "Role");
  if (role) addTr(role.value.eng, role.value.tha);
  push(e);
}

// Creatures
for (const rec of src.critter || []) {
  const e = baseEntry(rec, "critter");
  e.f.cat = [rec.category === "critter" ? "shore" : rec.category];
  e.f.rar = [String(num(rec.rarity) || 1)];
  if (rec.habitat) e.f.hab = [rec.habitat];
  if (rec.classKey) e.f.cls = [rec.classKey];
  if (rec.creatureClass) addTr(rec.creatureClass.eng, rec.creatureClass.tha);
  const seasons = new Set(), times = new Set(), weather = new Set(), locs = new Set();
  let anySeason = false, anyTime = false, anyWeather = false;
  for (const sp of rec.spawn || []) {
    if (sp.seasons?.length) sp.seasons.forEach((s) => seasons.add(s));
    else anySeason = true;
    if (sp.hours?.length) sp.hours.forEach(([a, b]) => times.add(a < b ? "day" : "night"));
    else anyTime = true;
    if (sp.weather?.length) sp.weather.forEach((w) => weather.add(w));
    else anyWeather = true;
    (sp.biomes || []).forEach((b) => planetName[b.id] && locs.add(planetName[b.id]));
  }
  e.f.season = anySeason || !seasons.size ? ["all"] : [...seasons];
  e.f.time = anyTime || !times.size ? ["all"] : [...times];
  e.f.weather = anyWeather || !weather.size ? ["any"] : [...weather];
  e.f.loc = [...locs];
  e.sp = (rec.spawn || []).map((sp) => {
    const o = {};
    if (sp.hours) o.h = sp.hours;
    if (sp.seasons) o.s = sp.seasons;
    if (sp.weather) o.w = sp.weather;
    o.l = (sp.biomes || []).map((b) => planetName[b.id]).filter(Boolean);
    return o;
  });
  const exh = extraOf(rec, "Exhibit");
  if (exh) e.f.exh = splitPair(exh.value, /\s*·\s*/).slice(0, 1);
  const sh = extraOf(rec, "Shadow size");
  if (sh) e.f.shadow = splitPair(sh.value);
  const df = extraOf(rec, "Catch difficulty");
  if (df) e.f.diff = splitPair(df.value);
  e.r.cooks = ids(rec.cooksInto);
  push(e);
}

// Crops & forage -> "plant" section
for (const rec of [...(src.crop || []), ...(src.forage || [])]) {
  const e = baseEntry(rec, rec.kind);
  const type = extraOf(rec, "Type");
  let t;
  if (rec.kind === "crop" || extraOf(rec, "Crop")) t = "Crop";
  else if (type) t = splitPair(type.value)[0];
  else t = "Other";
  e.f.type = [t];
  const grade = extraOf(rec, "Grade");
  if (grade) e.f.grade = splitPair(grade.value);
  const gal = extraOf(rec, "Galaxy");
  if (gal) e.f.galaxy = splitPair(gal.value).map((g) => g.toLowerCase());
  e.f.loc = (rec.locations || []).map((l) => planetName[l.id]).filter(Boolean);
  e.f.counts = (rec.countsAs || []).map((c) => {
    addTr(c.name?.eng, c.name?.tha);
    return c.name?.eng || c.key;
  });
  if (rec.cookingGrade) e.cg = rec.cookingGrade;
  const seed = extraEn(rec, "Seed price");
  if (seed) e.f.seed = ["yes"];
  e.r.cooks = ids(rec.cooksInto);
  push(e);
}

// Recipes: dishes vs crafting
const craftByOutput = new Map();
for (const rec of src.recipe || []) {
  if (rec.output?.kind === "furniture") {
    craftByOutput.set(rec.output.id, rec);
    continue;
  }
  const e = baseEntry(rec, "dish");
  const dt = extraOf(rec, "Dish type");
  if (dt) {
    const [course, tier] = splitPair(dt.value, /\s*·\s*/);
    if (course) e.f.course = [course];
    if (tier) e.f.tier = [tier];
  }
  const ck = extraOf(rec, "Cooked in");
  if (ck) {
    const [app, lvl] = splitPair(ck.value, /\s*·\s*/);
    if (app) e.f.app = [app];
    const m = /(\d+)/.exec(lvl || "");
    if (m) e.f.lvl = [m[1]];
  }
  const q = extraOf(rec, "Quality");
  if (q) e.f.qual = splitPair(q.value);
  if (rec.taste) e.f.taste = rec.taste;
  const eff = extraOf(rec, "Effects");
  if (eff) {
    const list = splitPair(eff.value, /\s*[;,]\s*/);
    e.f.eff = [...new Set(list.map((s) => s.replace(/\s+[IVX]+$/, "")))];
    // translate base buff names
    const th = (eff.value.tha || "").split(/\s*[;,]\s*/);
    if (th.length === list.length) list.forEach((s, i) => addTr(s.replace(/\s+[IVX]+$/, ""), th[i].replace(/\s+[IVX]+$/, "")));
  } else e.f.eff = ["None"];
  const st = extraEn(rec, "Base Strength");
  if (st && /^\d+$/.test(st)) e.str = Number(st);
  const ing = extraOf(rec, "Ingredients");
  if (ing) e.ing = T(ing.value);
  push(e);
}

// Furniture
for (const rec of src.furniture || []) {
  const e = baseEntry(rec, "furniture");
  e.f.cat = [rec.category];
  if (rec.subCategory) e.f.sub = [rec.subCategory];
  const tp = extraOf(rec, "Type");
  if (tp) addTr(tp.value.eng, tp.value.tha);
  const q = extraOf(rec, "Quality");
  if (q) e.f.qual = splitPair(q.value);
  const c = extraOf(rec, "Color");
  if (c) e.f.color = splitPair(c.value).map(cap);
  const m = extraOf(rec, "Material");
  if (m) e.f.mat = splitPair(m.value);
  const o = extraOf(rec, "Obtained from");
  if (o) e.f.src = splitPair(o.value, /\s*;\s*/);
  const set = rec.setTheme?.value;
  if (set) e.f.set = [typeof set === "object" ? set.eng : set];
  const size = rec.size?.value;
  if (size) {
    e.sz = [size.w, size.h];
    e.f.size = [`${size.w}×${size.h}`];
  }
  const dye = extraOf(rec, "Dyeing");
  e.f.dye = [dye ? "yes" : "no"];
  const craft = craftByOutput.get(rec.id);
  if (craft) {
    e.r.craft = (craft.materials || []).map((mm) => [mm.qty, mm.item?.id]).filter((mm) => mm[1]);
    const how = extraOf(craft, "Obtained from");
    if (how) e.cs = T(how.value);
    e.f.craft = ["yes"];
  } else e.f.craft = ["no"];
  push(e);
}

// Clothing
for (const rec of src.clothing || []) {
  const e = baseEntry(rec, "clothing");
  e.f.cat = [rec.category];
  const set = extraOf(rec, "Set");
  if (set) e.f.set = splitPair(set.value, /\s*;\s*/);
  const how = extraOf(rec, "How to get") || extraOf(rec, "Obtained from");
  if (how) {
    const en = (how.value.eng || "").split(":")[0].trim();
    const th = (how.value.tha || "").split(":")[0].trim();
    addTr(en, th);
    e.f.src = [en];
  } else if (extraOf(rec, "Default unlocked")) e.f.src = ["Default"];
  else e.f.src = ["Unknown"];
  e.f.variant = [extraOf(rec, "Color variant of") ? "yes" : "no"];
  push(e);
}

// Items & currencies
for (const rec of src.item || []) {
  const e = baseEntry(rec, "item");
  e.f.cat = [rec.category || "other"];
  e.r.contents = ids(rec.contents);
  e.r.related = ids(rec.related);
  e.r.cooks = ids(rec.cooksInto);
  push(e);
}
for (const rec of src.currency || []) {
  const e = baseEntry(rec, "currency");
  e.f.cat = ["currency"];
  push(e);
}

// Islets
for (const rec of src.islet || []) {
  const e = baseEntry(rec, "islet");
  e.f.galaxy = [rec.galaxy === "tafa" ? "taffeh" : rec.galaxy || "unknown"];
  if (rec.zone?.section) e.f.zone = [rec.zone.section];
  if (rec.type) e.f.type = [rec.type];
  const un = T(rec.unlock?.value);
  if (un) e.un = un;
  const tiers = T(rec.tiers);
  if (tiers) e.tiers = tiers;
  e.r.crit = ids(rec.creatures);
  e.r.spec = ids(rec.specialties);
  push(e);
}

// Sets
for (const rec of [...(src["furniture-set"] || []), ...(src["outfit-set"] || [])]) {
  const e = baseEntry(rec, rec.kind === "furniture-set" ? "fset" : "oset");
  e.f.type = [rec.kind === "furniture-set" ? "furniture" : "outfit"];
  e.r.pieces = ids(rec.pieces);
  const first = byId.get(e.r.pieces[0]);
  if (first?.i) e.i = first.i;
  push(e);
}

// Planetoids, shops, banners
for (const rec of src.planetoid || []) push(baseEntry(rec, "planetoid"));
for (const rec of src.shop || []) {
  const e = baseEntry(rec, "shop");
  if (rec.keeper?.id) e.r.keeper = [rec.keeper.id];
  e.r.cur = ids(rec.currencies);
  push(e);
}
for (const rec of src.banner || []) {
  const e = baseEntry(rec, "banner");
  e.r.featured = ids(rec.featured);
  e.r.cur = ids(rec.currencies);
  if (rec.schedule) e.sch = { start: rec.schedule.start, endsAt: rec.schedule.endsAt, notice: rec.schedule.noticeUrl };
  e.status = rec.status;
  push(e);
}

// ---------- reverse relations ----------
const addRev = (targetId, key, fromId) => {
  const t = byId.get(targetId);
  if (!t) return;
  t.r ||= {};
  (t.r[key] ||= []).includes(fromId) || t.r[key].push(fromId);
};
for (const e of entries) {
  const r = e.r || {};
  (r.loved || []).forEach((id) => addRev(id, "lovedBy", e.id));
  (r.liked || []).forEach((id) => addRev(id, "likedBy", e.id));
  (r.cooks || []).forEach((id) => addRev(id, "from", e.id));
  (r.craft || []).forEach(([, id]) => addRev(id, "usedIn", e.id));
  (r.crit || []).forEach((id) => addRev(id, "islets", e.id));
  (r.spec || []).forEach((id) => addRev(id, "islets", e.id));
  (r.pieces || []).forEach((id) => addRev(id, "sets", e.id));
}

// Drop references to unknown ids, then clean
for (const e of entries) {
  if (e.r) {
    for (const [k, v] of Object.entries(e.r)) {
      if (!Array.isArray(v)) continue;
      e.r[k] = v.filter((x) => (Array.isArray(x) ? byId.has(x[1]) : byId.has(x)));
    }
  }
  clean(e);
}

// ---------- guides ----------
const guides = (src.guide || [])
  .filter((g) => g.visibility !== "hidden")
  .map((g) => ({
    id: g.id,
    s: g.slug,
    n: T(g.name),
    d: T(g.description),
    md: T(g.notes),
    u: (g.updatedAt || g.createdAt || "").slice(0, 10),
  }));

const meta = {
  built: new Date().toISOString(),
  source: "https://miracleparade.com",
  iconBase: ICON_PREFIX,
  counts: entries.reduce((m, e) => ((m[e.k] = (m[e.k] || 0) + 1), m), {}),
};

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "db.json"), JSON.stringify({ meta, tr, entries }));
await writeFile(join(OUT, "guides.json"), JSON.stringify(guides));
console.log("Entries:", entries.length, meta.counts);
console.log("Guides:", guides.length, "Translations:", Object.keys(tr).length);
