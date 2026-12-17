import { UI, FACET, ENUM, ORDER, MONTHS } from "./i18n.js?v=96854c5bd0";
import { CODES, EVENTS, GAME_INFO, SERVERS, RESOURCES, CONTENT_UPDATED } from "./content.js?v=a3d2c0c18f";
import { TIPS, TIP_CATS, TIP_SOURCES, TIP_SOURCE_TYPES } from "./tips.js?v=612976e770";
import { renderMarkdown } from "./markdown.js?v=82a7863d22";

// ---------------------------------------------------------------- state
const LS = {
  get: (k, d) => {
    try { const v = localStorage.getItem("ppg:" + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set: (k, v) => { try { localStorage.setItem("ppg:" + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const S = {
  lang: LS.get("lang", (navigator.language || "").toLowerCase().startsWith("th") ? "th" : "en"),
  theme: LS.get("theme", "light"),
  server: LS.get("server", "asia"),
  view: LS.get("view", "grid"),
  fav: new Set(LS.get("fav", [])),
  got: new Set(LS.get("got", [])),
  db: null,
  byId: new Map(),
  guides: null,
  guidesPromise: null,
  page: null, // currently rendered page key
  list: null, // list page runtime state
};

const SECTIONS = [
  { key: "neighbors", emoji: "💞", accent: "pink", kinds: ["neighbor"], facets: ["role", "galaxy", "month"], sorts: ["default", "name", "birthday"], collect: false },
  { key: "creatures", emoji: "🐟", accent: "sky", kinds: ["critter"], facets: ["cat", "rar", "time", "season", "weather", "loc", "hab", "cls", "exh", "shadow", "diff"], sorts: ["default", "name", "price-desc", "price-asc", "rarity"], collect: true, now: true },
  { key: "plants", emoji: "🌱", accent: "mint", kinds: ["crop", "forage"], facets: ["type", "counts", "grade", "galaxy", "loc", "seed"], sorts: ["default", "name", "price-desc", "price-asc"], collect: true },
  { key: "recipes", emoji: "🍳", accent: "peach", kinds: ["dish"], facets: ["tier", "course", "app", "lvl", "qual", "taste", "eff"], sorts: ["default", "name", "str-desc", "lvl", "price-desc"], collect: true },
  { key: "furniture", emoji: "🛋️", accent: "violet", kinds: ["furniture"], facets: ["cat", "sub", "qual", "color", "mat", "set", "src", "craft", "dye", "size"], sorts: ["default", "name", "price-desc", "price-asc", "buy-asc"], collect: true },
  { key: "clothing", emoji: "👗", accent: "rose", kinds: ["clothing"], facets: ["cat", "src", "set", "variant"], sorts: ["default", "name", "price-desc"], collect: true },
  { key: "items", emoji: "🎒", accent: "sun", kinds: ["item", "currency"], facets: ["cat"], sorts: ["default", "name"], collect: false },
  { key: "islets", emoji: "🏝️", accent: "teal", kinds: ["islet"], facets: ["galaxy", "zone", "type"], sorts: ["default", "name"], collect: false },
  { key: "sets", emoji: "🧩", accent: "lilac", kinds: ["fset", "oset"], facets: ["type"], sorts: ["default", "name"], collect: false },
];
const PAGES = [
  { key: "guides", emoji: "📖", accent: "indigo" },
  { key: "tips", emoji: "💡", accent: "sun" },
  { key: "events", emoji: "🎉", accent: "gold" },
];
const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));
const SECTION_OF_KIND = {};
SECTIONS.forEach((s) => s.kinds.forEach((k) => (SECTION_OF_KIND[k] = s)));
SECTION_OF_KIND.banner = { key: "events", emoji: "🎟️", accent: "gold", kinds: ["banner"] };
SECTION_OF_KIND.shop = { key: "items", emoji: "🏪", accent: "sun", kinds: ["shop"] };
SECTION_OF_KIND.planetoid = { key: "islets", emoji: "🪐", accent: "teal", kinds: ["planetoid"] };

const SORT_LABEL = {
  default: "sortDefault", name: "sortName", "price-desc": "sortPriceDesc", "price-asc": "sortPriceAsc", "buy-asc": "sortBuyAsc",
  rarity: "sortRarity", "str-desc": "sortStr", lvl: "sortLvl", birthday: "sortBirthday", relevance: "sortRelevance",
};
const QUALITY_CLASS = { Common: "q1", Uncommon: "q2", Rare: "q3", Stellar: "q4", Miracle: "q5" };

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LI = () => (S.lang === "th" ? 1 : 0);
/** Pick the current language from a [en, th] pair. */
const L = (pair) => (pair ? pair[LI()] ?? pair[0] ?? "" : "");
/** The other language, only when it differs. */
const ALT = (pair) => {
  if (!pair || pair.length < 2) return "";
  const v = pair[1 - LI()];
  return v && v !== L(pair) ? v : "";
};
function t(key, vars) {
  let s = L(UI[key]) || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
const fmt = (n) => (n == null ? "" : Number(n).toLocaleString(S.lang === "th" ? "th-TH" : "en-US"));
const trTh = (v) => S.db?.tr[v] || S.db?.tr[v?.toLowerCase?.()] || S.db?.tr[v?.charAt(0).toLowerCase() + v?.slice(1)];
/** Label for a facet value in both languages. */
function facetPair(f, v) {
  const en = ENUM[f]?.[v];
  if (en) return en;
  if (f === "size") return [v, v];
  const th = trTh(v);
  return [v, th || v];
}
const fl = (f, v) => L(facetPair(f, v));
const iconUrl = (e) => (e?.i ? (/^https?:/.test(e.i) ? e.i : S.db.meta.iconBase + e.i) : "");
const sectionOf = (e) => SECTION_OF_KIND[e.k] || SECTIONS[0];
const isCollectible = (e) => !!sectionOf(e).collect && SECTION_OF_KIND[e.k]?.collect;

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}฀-๿]+/gu, " ")
    .trim();
}

function lev1(a, b, max) {
  // bounded Levenshtein distance
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

// ---------------------------------------------------------------- search index
function indexEntry(e, i) {
  e._o = i;
  const names = [...(e.n || [])];
  e._n = norm(names.join(" "));
  e._w = norm(e.n?.[0] || "").split(" ").filter((w) => w.length >= 3);
  const tags = [];
  for (const [f, vals] of Object.entries(e.f || {})) for (const v of vals) tags.push(...facetPair(f, v));
  for (const row of e.x || []) {
    const v = row[1];
    if (v && (v[0] || "").length <= 90) tags.push(...v);
  }
  if (e.ing) tags.push(...e.ing);
  if (e.un) tags.push(...e.un);
  e._t = norm(tags.join(" "));
  const desc = [...(e.d || [])];
  for (const row of e.x || []) if (row[1] && (row[1][0] || "").length > 90) desc.push(...row[1]);
  e._d = norm(desc.join(" "));
}

/** Score an entry against normalized query tokens. Returns 0 when not matching. */
function scoreEntry(e, qn, tokens, withDesc) {
  if (!tokens.length) return 1;
  let score = 0;
  if (e._n === qn) score += 120;
  else if (e._n.startsWith(qn)) score += 60;
  for (const tok of tokens) {
    let s = 0;
    const idx = e._n.indexOf(tok);
    if (idx === 0) s = 40;
    else if (idx > 0) s = e._n[idx - 1] === " " ? 30 : 18;
    else if (e._t.includes(tok)) s = 8;
    else if (withDesc && e._d.includes(tok)) s = 3;
    else if (tok.length >= 4 && /^[a-z]+$/.test(tok)) {
      const max = tok.length >= 7 ? 2 : 1;
      for (const w of e._w) {
        if (lev1(tok, w.slice(0, Math.max(tok.length, Math.min(w.length, tok.length + 1))), max) <= max) { s = 10; break; }
      }
    }
    if (!s) return 0;
    score += s;
  }
  return score;
}

function queryTokens(q) {
  const qn = norm(q);
  return { qn, tokens: qn ? qn.split(" ").filter(Boolean) : [] };
}

// ---------------------------------------------------------------- router
function parseHash() {
  const h = decodeURI(location.hash.slice(1)) || "/";
  const [path, qs = ""] = h.split("?");
  return { path, parts: path.split("/").filter(Boolean), params: new URLSearchParams(qs) };
}
function hashOf(path, params) {
  const s = params.toString();
  return "#" + path + (s ? "?" + s : "");
}
let lastRouted = null;

function route() {
  if (!S.db) return;
  const cur = location.hash || "#/";
  if (cur === lastRouted) return;
  lastRouted = cur;
  const { path, parts, params } = parseHash();
  const pageKey = path === "/" ? "home" : parts[0] === "guides" && parts[1] ? "guide:" + parts[1] : parts[0];

  if (pageKey !== S.page || pageKey === "search") {
    if (!(pageKey === "search" && S.page === "search" && S.list)) renderPage(pageKey, parts, params);
    else syncListFromParams(params);
  } else if (S.list) {
    syncListFromParams(params);
  }
  updateNav(parts[0] || "home");

  const open = params.get("open");
  if (open && S.byId.has(open)) openSheet(open);
  else closeSheet(true);
}

function setParams(mutator, push = false) {
  const { path, params } = parseHash();
  mutator(params);
  const h = hashOf(path, params);
  if (h === location.hash) return;
  if (push) history.pushState(null, "", h);
  else history.replaceState(null, "", h);
  lastRouted = location.hash;
}

// ---------------------------------------------------------------- shell
function renderShell() {
  document.documentElement.lang = S.lang;
  document.documentElement.dataset.theme = S.theme;
  $("#brandName").textContent = t("appName");
  $("#gsearch").placeholder = t("searchPh");
  $$("#langSwitch [data-lang]").forEach((b) => {
    const on = b.dataset.lang === S.lang;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
    b.title = b.dataset.lang === "th" ? "ภาษาไทย" : "English";
  });
  $("#themeBtn").textContent = S.theme === "dark" ? "☀️" : "🌙";
  $("#themeBtn").title = t("theme");
  $("#themeBtn").setAttribute("aria-label", t("theme"));
  $("#searchBtn").setAttribute("aria-label", t("search"));
  const counts = S.db.meta.counts;
  const cnt = (s) => s.kinds.reduce((n, k) => n + (counts[k] || 0), 0);
  const item = (key, emoji, label, n) =>
    `<a class="nav-item" href="#/${key === "home" ? "" : key}" data-nav="${key}"><span class="nav-emoji">${emoji}</span><span class="nav-label">${esc(label)}</span>${n != null ? `<span class="nav-count">${fmt(n)}</span>` : ""}</a>`;
  const nav = [
    item("home", "🏡", t("home")),
    item("search", "🔎", t("search")),
    `<div class="nav-sep"></div>`,
    ...SECTIONS.map((s) => item(s.key, s.emoji, t(s.key), cnt(s))),
    `<div class="nav-sep"></div>`,
    item("guides", "📖", t("guides"), S.guides?.length ?? null),
    item("tips", "💡", t("tips"), TIPS.length),
    item("events", "🎉", t("events")),
    item("saved", "⭐", t("saved"), S.fav.size || null),
  ].join("");
  $("#sidebar").innerHTML = `<div class="nav-list">${nav}</div><p class="nav-foot">${esc(t("pressSlash"))}</p>`;
  $("#drawerNav").innerHTML = nav;
  $("#bottomnav").innerHTML = [
    ["home", "🏡", t("home"), "#/"],
    ["search", "🔎", t("search"), "#/search"],
    ["browse", "🗂️", t("browse"), null],
    ["events", "🎉", t("eventsShort"), "#/events"],
    ["saved", "⭐", t("saved"), "#/saved"],
  ]
    .map(([k, e, l, href]) =>
      href
        ? `<a class="bn-item" href="${href}" data-nav="${k}"><span>${e}</span><small>${esc(l)}</small></a>`
        : `<button class="bn-item" type="button" id="browseBtn" data-nav="${k}"><span>${e}</span><small>${esc(l)}</small></button>`,
    )
    .join("");
  $("#footer").innerHTML = `
    <div class="foot-inner">
      <p>${esc(t("credit"))}</p>
      <p class="foot-links"><strong>${esc(t("moreRes"))}:</strong> ${RESOURCES.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(n)}</a>`).join(" · ")}</p>
      <p class="muted">${esc(t("dataBuilt"))}: ${esc(S.db.meta.built.slice(0, 10))} · ${esc(CONTENT_UPDATED)}</p>
    </div>`;
  updateNav((parseHash().parts[0]) || "home");
}

function updateNav(key) {
  const sec = key === "" ? "home" : key;
  $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === sec));
}

// ---------------------------------------------------------------- page rendering
function renderPage(pageKey, parts, params) {
  S.page = pageKey;
  S.list = null;
  const main = $("#main");
  main.scrollTop = 0;
  window.scrollTo(0, 0);
  document.body.classList.remove("filters-open");
  if (pageKey === "home") main.innerHTML = homeHTML();
  else if (SECTION_BY_KEY[pageKey]) renderList(SECTION_BY_KEY[pageKey], params);
  else if (pageKey === "search") renderSearchPage(params);
  else if (pageKey === "guides") renderGuides();
  else if (pageKey.startsWith("guide:")) renderGuide(parts[1]);
  else if (pageKey === "events") main.innerHTML = eventsHTML();
  else if (pageKey === "tips") renderTips(params);
  else if (pageKey === "saved") renderSaved();
  else main.innerHTML = homeHTML();
  const titleKey = pageKey === "home" ? null : SECTION_BY_KEY[pageKey] || ["search", "guides", "tips", "events", "saved"].includes(pageKey) ? pageKey : null;
  document.title = titleKey ? `${t(titleKey)} · ${t("appName")}` : t("appName");
  if (pageKey === "home") bindHome();
  tickCountdowns();
}

// ---------- cards
function chip(text, cls = "") {
  return text ? `<span class="chip ${cls}">${esc(text)}</span>` : "";
}
function img(e, cls = "") {
  const u = iconUrl(e);
  const fallback = esc(sectionOf(e).emoji);
  return u
    ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'img-fallback',textContent:'${fallback}'}))">`
    : `<span class="img-fallback">${fallback}</span>`;
}
const seasonEmoji = { spring: "🌸", summer: "🌞", autumn: "🍁", winter: "❄️" };

function cardMeta(e) {
  const f = e.f || {};
  const out = [];
  switch (e.k) {
    case "neighbor":
      out.push(chip(fl("role", f.role?.[0]), "c-pink"));
      if (f.galaxy && f.galaxy[0] !== "unknown") out.push(chip(fl("galaxy", f.galaxy[0])));
      if (e.bd) out.push(chip(`🎂 ${e.bd[1]} ${L(MONTHS[e.bd[0] - 1]).slice(0, S.lang === "th" ? 20 : 3)}`));
      break;
    case "critter": {
      out.push(chip(fl("cat", f.cat[0]), "c-sky"));
      out.push(chip("★".repeat(Number(f.rar?.[0] || 1)), "c-star r" + (f.rar?.[0] || 1)));
      const tm = f.time?.[0];
      out.push(chip(tm === "day" ? "☀️ 6–18" : tm === "night" ? "🌙 18–6" : "🕒 " + t("all")));
      const ss = f.season || [];
      if (!ss.includes("all")) out.push(chip(ss.map((s) => seasonEmoji[s] || s).join("")));
      const w = f.weather || [];
      if (!w.includes("any")) out.push(chip(w.map((x) => (x === "rain" ? "🌧️" : "🌨️")).join("")));
      break;
    }
    case "crop":
    case "forage":
      out.push(chip(fl("type", f.type?.[0]), "c-mint"));
      if (f.grade) out.push(chip(fl("grade", f.grade[0])));
      break;
    case "dish":
      if (f.tier) out.push(chip(fl("tier", f.tier[0]), "c-peach"));
      if (f.app) out.push(chip(fl("app", f.app[0])));
      if (f.lvl) out.push(chip("Lv." + f.lvl[0]));
      if (e.str) out.push(chip("⚡" + e.str));
      if (f.eff && f.eff[0] !== "None") out.push(chip("✨ " + fl("eff", f.eff[0]), "c-violet"));
      break;
    case "furniture":
      if (f.qual) out.push(chip(fl("qual", f.qual[0]), QUALITY_CLASS[f.qual[0]]));
      if (f.sub) out.push(chip(fl("sub", f.sub[0])));
      if (f.craft?.[0] === "yes") out.push(chip("🔨"));
      break;
    case "clothing":
      out.push(chip(fl("cat", f.cat[0]), "c-rose"));
      if (f.src) out.push(chip(fl("src", f.src[0])));
      break;
    case "item":
    case "currency":
      out.push(chip(fl("cat", f.cat[0]), "c-sun"));
      break;
    case "islet":
      if (f.zone) out.push(chip(fl("zone", f.zone[0]), "c-teal"));
      if (f.type) out.push(chip(fl("type", f.type[0])));
      if (e.r?.crit) out.push(chip(t("creatureCount", { n: e.r.crit.length })));
      break;
    case "fset":
    case "oset":
      out.push(chip(fl("type", f.type[0]), "c-lilac"));
      out.push(chip(t("pieceCount", { n: e.r?.pieces?.length || 0 })));
      break;
  }
  return out.join("");
}

function cardExtra(e) {
  if (e.k === "neighbor" && e.r?.loved?.length) {
    return `<div class="card-gifts" title="${esc(t("lovedGifts"))}">💝 ${e.r.loved
      .slice(0, 5)
      .map((id) => S.byId.get(id))
      .filter(Boolean)
      .map((g) => `<span class="gift" title="${esc(L(g.n))}">${img(g)}</span>`)
      .join("")}</div>`;
  }
  if ((e.k === "fset" || e.k === "oset") && e.r?.pieces) {
    return `<div class="card-gifts">${e.r.pieces.slice(0, 6).map((id) => S.byId.get(id)).filter(Boolean).map((g) => `<span class="gift">${img(g)}</span>`).join("")}</div>`;
  }
  if (e.k === "dish" && e.ing) return `<div class="card-line">🥕 ${esc(L(e.ing))}</div>`;
  return "";
}

function priceTag(e) {
  if (e.p == null && e.b == null) return "";
  const parts = [];
  if (e.p != null) parts.push(`<span title="${esc(t("sell"))}">💰 ${fmt(e.p)}</span>`);
  if (e.b != null && e.k === "furniture") parts.push(`<span class="muted" title="${esc(t("buy"))}">🛒 ${fmt(e.b)}</span>`);
  return `<div class="card-price">${parts.join("")}</div>`;
}

function cardHTML(e, sectionKey) {
  const sec = sectionKey || sectionOf(e).key;
  const href = `#/${sec}?open=${encodeURIComponent(e.id)}`;
  const got = S.got.has(e.id);
  const fav = S.fav.has(e.id);
  const alt = ALT(e.n);
  return `<div class="card ${got ? "is-got" : ""}" data-id="${esc(e.id)}">
    <a class="card-link" href="${href}" data-open="${esc(e.id)}">
      <div class="card-icon a-${sectionOf(e).accent}">${img(e)}</div>
      <div class="card-body">
        <div class="card-name">${esc(L(e.n))}</div>
        ${alt ? `<div class="card-alt">${esc(alt)}</div>` : ""}
        <div class="card-meta">${cardMeta(e)}</div>
        ${cardExtra(e)}
      </div>
      ${priceTag(e)}
    </a>
    <div class="card-actions">
      <button class="act fav ${fav ? "on" : ""}" data-fav="${esc(e.id)}" aria-pressed="${fav}" aria-label="${esc(t("favorite"))}" title="${esc(t("favorite"))}">${fav ? "♥" : "♡"}</button>
      ${isCollectible(e) ? `<button class="act got ${got ? "on" : ""}" data-got="${esc(e.id)}" aria-pressed="${got}" aria-label="${esc(t("markCollected"))}" title="${esc(t("markCollected"))}">✓</button>` : ""}
    </div>
  </div>`;
}

// ---------------------------------------------------------------- list pages
function sectionEntries(sec) {
  return S.db.entries.filter((e) => sec.kinds.includes(e.k));
}

function readListParams(sec, params) {
  const sel = {};
  for (const f of sec.facets) {
    const v = params.get(f);
    if (v) sel[f] = new Set(v.split(",").filter(Boolean));
  }
  return {
    q: params.get("q") || "",
    sort: params.get("sort") || "default",
    sel,
    miss: params.get("miss") === "1",
    fav: params.get("fav") === "1",
    now: params.get("now") === "1",
    desc: params.get("desc") === "1",
  };
}

function writeListParams() {
  const st = S.list;
  setParams((p) => {
    for (const f of st.sec.facets) {
      const s = st.sel[f];
      if (s && s.size) p.set(f, [...s].join(","));
      else p.delete(f);
    }
    st.q ? p.set("q", st.q) : p.delete("q");
    st.sort !== "default" ? p.set("sort", st.sort) : p.delete("sort");
    ["miss", "fav", "now", "desc"].forEach((k) => (st[k] ? p.set(k, "1") : p.delete(k)));
  });
}

function renderList(sec, params) {
  const all = sectionEntries(sec);
  S.list = { sec, all, ...readListParams(sec, params), shown: 0, expanded: {}, facetQ: {} };
  const main = $("#main");
  main.innerHTML = `
  <section class="page page-list a-${sec.accent}">
    <div class="page-head">
      <div class="ph-emoji a-${sec.accent}">${sec.emoji}</div>
      <div><h1>${esc(t(sec.key))}</h1><p>${esc(t(sec.key + "Desc"))}</p></div>
    </div>
    <div class="list-layout">
      <aside class="facets" id="facets" aria-label="${esc(t("filters"))}">
        <div class="facets-head"><strong>${esc(t("filters"))}</strong>
          <button class="link-btn" data-clear>${esc(t("clearAll"))}</button>
          <button class="icon-btn facets-close" data-close-filters aria-label="${esc(t("close"))}">✕</button></div>
        <div class="facets-body" id="facetsBody"></div>
        <div class="facets-foot"><button class="btn primary block" data-close-filters id="showResultsBtn"></button></div>
      </aside>
      <div class="list-main">
        <div class="toolbar">
          <label class="search-box">
            <span class="sb-icon">🔎</span>
            <input id="lsearch" type="search" autocomplete="off" placeholder="${esc(t("searchIn", { x: t(sec.key) }))}" value="${esc(S.list.q)}">
          </label>
          <button class="btn filters-btn" data-open-filters>⚙️ ${esc(t("filters"))} <span class="badge" id="filterCount"></span></button>
          <select id="sortSel" class="select" aria-label="${esc(t("sort"))}"></select>
          <div class="view-toggle" role="group">
            <button class="icon-btn ${S.view === "grid" ? "on" : ""}" data-view="grid" aria-label="${esc(t("gridView"))}" title="${esc(t("gridView"))}">▦</button>
            <button class="icon-btn ${S.view === "list" ? "on" : ""}" data-view="list" aria-label="${esc(t("listView"))}" title="${esc(t("listView"))}">☰</button>
          </div>
        </div>
        <div class="quick" id="quick"></div>
        <div class="active-chips" id="activeChips"></div>
        <div class="count-line" id="countLine"></div>
        <div class="results ${S.view}" id="results"></div>
        <div id="sentinel" class="sentinel"></div>
      </div>
    </div>
  </section>`;
  bindList();
  refreshList();
}

function syncListFromParams(params) {
  if (!S.list) return;
  if (S.page === "search") {
    const q = params.get("q") || "";
    const kind = params.get("kind") || "all";
    if (q === S.list.q && kind === S.list.kind) return;
    S.list.q = q;
    S.list.kind = kind;
    const inp = $("#bigSearch");
    if (inp && inp.value !== q) inp.value = q;
    refreshSearch();
    return;
  }
  const st = readListParams(S.list.sec, params);
  const changed = JSON.stringify([st.q, st.sort, st.miss, st.fav, st.now, st.desc, Object.entries(st.sel).map(([k, v]) => [k, [...v]])]) !==
    JSON.stringify([S.list.q, S.list.sort, S.list.miss, S.list.fav, S.list.now, S.list.desc, Object.entries(S.list.sel).map(([k, v]) => [k, [...v]])]);
  if (changed) {
    Object.assign(S.list, st);
    const inp = $("#lsearch");
    if (inp && inp.value !== st.q) inp.value = st.q;
    refreshList();
  }
}

function serverNow() {
  const sv = SERVERS.find((s) => s.key === S.server) || SERVERS[0];
  const d = new Date(Date.now() + sv.off * 3600e3);
  return { hour: d.getUTCHours(), date: d, sv };
}
function activeNow(e) {
  const { hour } = serverNow();
  const bucket = hour >= 6 && hour < 18 ? "day" : "night";
  const tm = e.f?.time || ["all"];
  return tm.includes("all") || tm.includes(bucket);
}

function matchesBase(e, st, scoreMap) {
  if (st.q && !scoreMap.has(e.id)) return false;
  if (st.miss && S.got.has(e.id)) return false;
  if (st.fav && !S.fav.has(e.id)) return false;
  if (st.now && !activeNow(e)) return false;
  return true;
}
function matchesFacets(e, sel, except) {
  for (const [f, set] of Object.entries(sel)) {
    if (f === except || !set.size) continue;
    const vals = e.f?.[f];
    if (!vals || !vals.some((v) => set.has(v))) return false;
  }
  return true;
}

// Neighbors you can invite come before story NPCs in game order
const npcRank = (e) => (e.k === "neighbor" && e.f?.role?.[0] === "npc" ? 1 : 0);

function sortEntries(list, sort, scoreMap) {
  const coll = new Intl.Collator(S.lang === "th" ? "th" : "en", { sensitivity: "base", numeric: true });
  const byName = (a, b) => coll.compare(L(a.n), L(b.n));
  const nullLast = (a, b, get, dir) => {
    const x = get(a), y = get(b);
    if (x == null && y == null) return a._o - b._o;
    if (x == null) return 1;
    if (y == null) return -1;
    return dir * (x - y) || a._o - b._o;
  };
  const cmp = {
    default: (a, b) => npcRank(a) - npcRank(b) || a._o - b._o,
    relevance: (a, b) => scoreMap.get(b.id) - scoreMap.get(a.id) || a._o - b._o,
    name: byName,
    "price-desc": (a, b) => nullLast(a, b, (e) => e.p, -1),
    "price-asc": (a, b) => nullLast(a, b, (e) => e.p, 1),
    "buy-asc": (a, b) => nullLast(a, b, (e) => e.b, 1),
    rarity: (a, b) => Number(b.f?.rar?.[0] || 1) - Number(a.f?.rar?.[0] || 1) || byName(a, b),
    "str-desc": (a, b) => nullLast(a, b, (e) => e.str, -1),
    lvl: (a, b) => nullLast(a, b, (e) => (e.f?.lvl ? Number(e.f.lvl[0]) : null), 1),
    birthday: (a, b) => nullLast(a, b, (e) => (e.bd ? e.bd[0] * 100 + e.bd[1] : null), 1),
  }[sort] || ((a, b) => a._o - b._o);
  return list.sort(cmp);
}

function computeList() {
  const st = S.list;
  const { qn, tokens } = queryTokens(st.q);
  const scoreMap = new Map();
  if (tokens.length) {
    for (const e of st.all) {
      const s = scoreEntry(e, qn, tokens, st.desc);
      if (s) scoreMap.set(e.id, s);
    }
  }
  const base = st.all.filter((e) => matchesBase(e, st, scoreMap));
  const result = base.filter((e) => matchesFacets(e, st.sel));
  const sort = st.sort === "default" && tokens.length ? "relevance" : st.sort;
  sortEntries(result, sort, scoreMap);
  // facet counts (each facet ignores its own selection)
  const counts = {};
  for (const f of st.sec.facets) {
    const m = new Map();
    for (const e of base) {
      if (!matchesFacets(e, st.sel, f)) continue;
      for (const v of e.f?.[f] || []) m.set(v, (m.get(v) || 0) + 1);
    }
    // keep selected values visible even if count is 0
    for (const v of st.sel[f] || []) if (!m.has(v)) m.set(v, 0);
    counts[f] = m;
  }
  return { result, counts, total: st.all.length };
}

function orderValues(f, m) {
  const ord = ORDER[f];
  const entries = [...m.entries()];
  if (ord) return entries.sort((a, b) => (ord.indexOf(a[0]) + 1 || 99) - (ord.indexOf(b[0]) + 1 || 99));
  return entries.sort((a, b) => b[1] - a[1] || fl(f, a[0]).localeCompare(fl(f, b[0])));
}

function refreshList() {
  const st = S.list;
  const { result, counts, total } = computeList();
  st.result = result;
  st.counts = counts;

  // sort select
  const sorts = st.q ? ["relevance", ...st.sec.sorts.filter((s) => s !== "default")] : st.sec.sorts;
  const curSort = st.q && st.sort === "default" ? "relevance" : st.sort;
  $("#sortSel").innerHTML = sorts.map((s) => `<option value="${s}" ${s === curSort ? "selected" : ""}>${esc(t(SORT_LABEL[s]))}</option>`).join("");

  // quick toggles
  const q = [];
  if (st.sec.now) q.push(["now", "⏰ " + t("activeNow").replace(/\s*\(.*\)/, "") + ` (${serverNow().sv.name[LI()]})`]);
  if (st.sec.collect) q.push(["miss", "◻️ " + t("onlyMissing")]);
  q.push(["fav", "♥ " + t("onlyFav")]);
  q.push(["desc", "📝 " + t("inclDesc")]);
  $("#quick").innerHTML = q.map(([k, label]) => `<button class="toggle ${st[k] ? "on" : ""}" data-toggle="${k}" aria-pressed="${!!st[k]}">${esc(label)}</button>`).join("");

  // facets
  $("#facetsBody").innerHTML = st.sec.facets.map((f) => facetHTML(f, counts[f])).join("");

  // active chips
  const active = [];
  for (const [f, set] of Object.entries(st.sel)) for (const v of set) active.push(`<button class="achip" data-f="${f}" data-v="${esc(v)}">${esc(FACET[f] ? L(FACET[f]) + ": " : "")}${esc(fl(f, v))} ✕</button>`);
  const nSel = Object.values(st.sel).reduce((n, s) => n + s.size, 0);
  $("#activeChips").innerHTML = active.length ? active.join("") + `<button class="link-btn" data-clear>${esc(t("clearAll"))}</button>` : "";
  $("#filterCount").textContent = nSel ? nSel : "";
  $("#countLine").textContent = result.length === total ? t("results", { n: fmt(total) }) : t("ofTotal", { n: fmt(result.length), t: fmt(total) });
  $("#showResultsBtn").textContent = t("showResults", { n: fmt(result.length) });

  // results
  st.shown = 0;
  const box = $("#results");
  box.className = `results ${S.view}`;
  box.innerHTML = result.length ? "" : `<div class="empty"><div class="empty-emoji">🔭</div><p>${esc(t("noResults"))}</p></div>`;
  appendResults();
}

function appendResults(batch = 60) {
  const st = S.list;
  if (!st?.result) return;
  const box = $("#results");
  const next = st.result.slice(st.shown, st.shown + batch);
  if (!next.length) return;
  box.insertAdjacentHTML("beforeend", next.map((e) => cardHTML(e, st.sec?.key)).join(""));
  st.shown += next.length;
}

function facetHTML(f, m) {
  const st = S.list;
  if (!m || m.size === 0) return "";
  const sel = st.sel[f] || new Set();
  let vals = orderValues(f, m);
  const fq = st.facetQ[f] || "";
  if (fq) {
    const n = norm(fq);
    vals = vals.filter(([v]) => norm(facetPair(f, v).join(" ")).includes(n));
  }
  const LIMIT = 10;
  const expanded = st.expanded[f] || fq;
  const shown = expanded ? vals : vals.slice(0, LIMIT);
  // make sure selected values are visible
  if (!expanded) for (const v of sel) if (!shown.some(([x]) => x === v)) shown.push([v, m.get(v) || 0]);
  const opts = shown
    .map(([v, c]) => `<button class="opt ${sel.has(v) ? "on" : ""} ${c === 0 && !sel.has(v) ? "zero" : ""}" data-f="${f}" data-v="${esc(v)}" aria-pressed="${sel.has(v)}">${esc(fl(f, v))}<span class="cnt">${fmt(c)}</span></button>`)
    .join("");
  const more = m.size > LIMIT && !fq ? `<button class="link-btn more" data-expand="${f}">${esc(expanded ? t("showLess") : t("showAll", { n: m.size }))}</button>` : "";
  const search = m.size > 14 ? `<input class="facet-search" type="search" data-fsearch="${f}" placeholder="${esc(t("filterValues"))}" value="${esc(fq)}">` : "";
  const open = st.openFacets?.[f] ?? (sel.size > 0 || st.sec.facets.indexOf(f) < 4);
  return `<details class="facet" data-facet="${f}" ${open ? "open" : ""}>
    <summary>${esc(L(FACET[f]))}${sel.size ? `<span class="badge">${sel.size}</span>` : ""}</summary>
    ${search}<div class="opts">${opts}</div>${more}
  </details>`;
}

function bindList() {
  const st = S.list;
  const main = $("#main > .page");
  let typing;
  $("#lsearch").addEventListener("input", (ev) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      st.q = ev.target.value.trim();
      writeListParams();
      refreshList();
    }, 120);
  });
  $("#sortSel").addEventListener("change", (ev) => {
    st.sort = ev.target.value === "relevance" ? "default" : ev.target.value;
    writeListParams();
    refreshList();
  });
  main.addEventListener("toggle", (ev) => {
    const d = ev.target.closest?.("details.facet");
    if (d) (st.openFacets ||= {})[d.dataset.facet] = d.open;
  }, true);
  main.addEventListener("input", (ev) => {
    const f = ev.target.dataset?.fsearch;
    if (!f) return;
    st.facetQ[f] = ev.target.value;
    const pos = ev.target.selectionStart;
    const det = ev.target.closest("details");
    det.outerHTML = facetHTML(f, st.counts[f]);
    const inp = $(`[data-fsearch="${f}"]`);
    inp.focus();
    inp.setSelectionRange(pos, pos);
  });
  main.addEventListener("click", (ev) => {
    const el = ev.target.closest("button, a");
    if (!el) return;
    if (el.dataset.f && el.dataset.v != null && (el.classList.contains("opt") || el.classList.contains("achip"))) {
      const { f, v } = el.dataset;
      const set = (st.sel[f] ||= new Set());
      set.has(v) ? set.delete(v) : set.add(v);
      writeListParams();
      refreshList();
    } else if (el.dataset.toggle) {
      st[el.dataset.toggle] = !st[el.dataset.toggle];
      writeListParams();
      refreshList();
    } else if (el.hasAttribute("data-clear")) {
      st.sel = {};
      st.q = "";
      st.miss = st.fav = st.now = false;
      $("#lsearch").value = "";
      writeListParams();
      refreshList();
    } else if (el.dataset.expand) {
      st.expanded[el.dataset.expand] = !st.expanded[el.dataset.expand];
      const f = el.dataset.expand;
      $(`details[data-facet="${f}"]`).outerHTML = facetHTML(f, st.counts[f]);
    } else if (el.dataset.view) {
      S.view = el.dataset.view;
      LS.set("view", S.view);
      $$("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
      $("#results").className = `results ${S.view}`;
    } else if (el.hasAttribute("data-open-filters")) {
      document.body.classList.add("filters-open");
    } else if (el.hasAttribute("data-close-filters")) {
      document.body.classList.remove("filters-open");
    }
  });
  observeSentinel();
}

let observer;
function observeSentinel() {
  observer?.disconnect();
  const s = $("#sentinel");
  if (!s) return;
  observer = new IntersectionObserver((entries) => {
    if (entries.some((en) => en.isIntersecting)) appendResults();
  }, { rootMargin: "800px" });
  observer.observe(s);
}

// ---------------------------------------------------------------- global search
function globalSearch(q, limit = Infinity) {
  const { qn, tokens } = queryTokens(q);
  if (!tokens.length) return [];
  const res = [];
  for (const e of S.db.entries) {
    if (e.k === "planetoid") continue;
    const s = scoreEntry(e, qn, tokens, false);
    if (s) res.push([s, e]);
  }
  res.sort((a, b) => b[0] - a[0] || a[1]._o - b[1]._o);
  return res.slice(0, limit).map((r) => r[1]);
}
function guideSearch(q) {
  if (!S.guides) return [];
  const { qn, tokens } = queryTokens(q);
  if (!tokens.length) return [];
  return S.guides
    .map((g) => {
      let s = 0;
      for (const tok of tokens) {
        const n = g._n.indexOf(tok) >= 0 ? 30 : g._t.includes(tok) ? 6 : 0;
        if (!n) return [0, g];
        s += n;
      }
      return [s, g];
    })
    .filter((r) => r[0])
    .sort((a, b) => b[0] - a[0])
    .map((r) => r[1]);
}

function renderSearchPage(params) {
  const q = params.get("q") || "";
  S.list = { q, kind: params.get("kind") || "all", shown: 0, result: [], sec: null };
  $("#main").innerHTML = `
  <section class="page page-search">
    <div class="search-hero">
      <label class="search-box big">
        <span class="sb-icon">🔎</span>
        <input id="bigSearch" type="search" autocomplete="off" placeholder="${esc(t("searchPh"))}" value="${esc(q)}">
      </label>
    </div>
    <div class="kind-tabs" id="kindTabs"></div>
    <div id="guideHits"></div>
    <div class="count-line" id="countLine"></div>
    <div class="results ${S.view}" id="results"></div>
    <div id="sentinel" class="sentinel"></div>
  </section>`;
  const inp = $("#bigSearch");
  let typing;
  inp.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      S.list.q = inp.value.trim();
      setParams((p) => (S.list.q ? p.set("q", S.list.q) : p.delete("q")));
      refreshSearch();
    }, 120);
  });
  $("#main > .page").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-kind]");
    if (b) {
      S.list.kind = b.dataset.kind;
      setParams((p) => (S.list.kind === "all" ? p.delete("kind") : p.set("kind", S.list.kind)));
      refreshSearch();
    }
    const qb = ev.target.closest("[data-q]");
    if (qb) {
      inp.value = qb.dataset.q;
      inp.dispatchEvent(new Event("input"));
    }
  });
  if (!q) setTimeout(() => inp.focus(), 50);
  observeSentinel();
  refreshSearch();
  ensureGuides().then(() => S.page === "search" && refreshSearch());
}

function refreshSearch() {
  const st = S.list;
  const q = st.q;
  if (!q) {
    $("#kindTabs").innerHTML = "";
    $("#guideHits").innerHTML = `<div class="search-empty"><p class="muted">${esc(t("recentSearch"))}</p>${suggestChips()}</div>
      <h3 class="sub-h">${esc(t("browseAll"))}</h3>${tilesHTML()}`;
    $("#countLine").textContent = "";
    $("#results").innerHTML = "";
    st.result = [];
    return;
  }
  const hits = globalSearch(q);
  const bySec = new Map();
  for (const e of hits) {
    const k = sectionOf(e).key;
    bySec.set(k, (bySec.get(k) || 0) + 1);
  }
  const ghits = guideSearch(q);
  const thits = tipSearch(q);
  const tabs = [["all", "✨", t("all"), hits.length + ghits.length + thits.length]];
  for (const s of [...SECTIONS, { key: "events", emoji: "🎉" }]) if (bySec.get(s.key)) tabs.push([s.key, s.emoji, t(s.key), bySec.get(s.key)]);
  if (ghits.length) tabs.push(["guides", "📖", t("guides"), ghits.length]);
  if (thits.length) tabs.push(["tips", "💡", t("tips"), thits.length]);
  if (!tabs.some((x) => x[0] === st.kind)) st.kind = "all";
  $("#kindTabs").innerHTML = tabs
    .map(([k, e, l, n]) => `<button class="ktab ${st.kind === k ? "on" : ""}" data-kind="${k}">${e} ${esc(l)} <span class="cnt">${fmt(n)}</span></button>`)
    .join("");
  const showGuides = st.kind === "all" || st.kind === "guides";
  const showTips = st.kind === "all" || st.kind === "tips";
  const textOnly = st.kind === "guides" || st.kind === "tips";
  $("#guideHits").innerHTML =
    (showGuides && ghits.length ? `<div class="guide-hits">${ghits.slice(0, st.kind === "guides" ? 50 : 4).map(guideCardHTML).join("")}</div>` : "") +
    (showTips && thits.length
      ? `<div class="tip-grid">${thits.slice(0, st.kind === "tips" ? 80 : 3).map((tp) => tipCardHTML(tp, q)).join("")}</div>${st.kind === "all" && thits.length > 3 ? `<p><button class="link-btn" data-kind="tips">💡 ${esc(t("seeAll"))}: ${esc(t("tips"))} (${fmt(thits.length)}) →</button></p>` : ""}`
      : "");
  st.result = textOnly ? [] : hits.filter((e) => st.kind === "all" || sectionOf(e).key === st.kind);
  $("#countLine").textContent = textOnly ? "" : t("results", { n: fmt(st.result.length) });
  st.shown = 0;
  $("#results").className = `results ${S.view}`;
  $("#results").innerHTML = st.result.length || ghits.length || thits.length ? "" : `<div class="empty"><div class="empty-emoji">🔭</div><p>${esc(t("noResults"))}</p></div>`;
  appendResults();
}

function suggestChips() {
  const qs = S.lang === "th"
    ? ["ปลาคาร์ป", "แอปเปิล", "ยูนกั่ว", "โซฟา", "ซุป", "หมวก", "ด้วง", "ไม้"]
    : ["koi", "apple", "Yunguo", "sofa", "soup", "hat", "beetle", "wood"];
  if (S.lang === "th" && S.db.tr.Yunguo) qs[2] = S.db.tr.Yunguo;
  return `<div class="q-chips">${qs.map((q) => `<button class="qchip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
}

// header suggestions
function bindHeaderSearch(input, box) {
  let active = -1;
  let items = [];
  const close = () => { box.hidden = true; active = -1; };
  const render = () => {
    const q = input.value.trim();
    if (!q) { close(); return; }
    const hits = globalSearch(q, 8);
    const gh = guideSearch(q).slice(0, 2);
    items = [
      ...hits.map((e) => ({ href: `#/${sectionOf(e).key}?open=${encodeURIComponent(e.id)}`, html: `<span class="sg-icon a-${sectionOf(e).accent}">${img(e)}</span><span class="sg-text"><b>${esc(L(e.n))}</b><small>${esc(ALT(e.n))}</small></span><span class="sg-kind">${sectionOf(e).emoji} ${esc(t(sectionOf(e).key))}</span>` })),
      ...gh.map((g) => ({ href: `#/guides/${g.s}`, html: `<span class="sg-icon a-indigo"><span class="img-fallback">📖</span></span><span class="sg-text"><b>${esc(L(g.n))}</b><small>${esc(L(g.d)).slice(0, 70)}</small></span><span class="sg-kind">📖 ${esc(t("guides"))}</span>` })),
      { href: `#/search?q=${encodeURIComponent(q)}`, html: `<span class="sg-all">🔎 ${esc(t("seeAll"))}: “${esc(q)}”</span>` },
    ];
    box.innerHTML = items.map((it, i) => `<a class="sg ${i === active ? "on" : ""}" href="${esc(it.href)}" role="option">${it.html}</a>`).join("");
    box.hidden = false;
  };
  input.addEventListener("input", () => { active = -1; render(); });
  input.addEventListener("focus", render);
  input.addEventListener("keydown", (ev) => {
    if (box.hidden && ev.key !== "Enter") return;
    if (ev.key === "ArrowDown") { active = Math.min(active + 1, items.length - 1); render(); ev.preventDefault(); }
    else if (ev.key === "ArrowUp") { active = Math.max(active - 1, -1); render(); ev.preventDefault(); }
    else if (ev.key === "Escape") { close(); input.blur(); }
    else if (ev.key === "Enter") {
      const q = input.value.trim();
      const href = active >= 0 ? items[active].href : q ? `#/search?q=${encodeURIComponent(q)}` : null;
      if (href) { location.hash = href.slice(1); close(); input.blur(); }
      ev.preventDefault();
    }
  });
  box.addEventListener("mousedown", (ev) => ev.preventDefault());
  box.addEventListener("click", () => { close(); input.blur(); });
  input.addEventListener("blur", () => setTimeout(close, 150));
}

// ---------------------------------------------------------------- detail sheet
let sheetId = null;
function openSheet(id) {
  const e = S.byId.get(id);
  if (!e) return;
  sheetId = id;
  const root = $("#sheet-root");
  root.innerHTML = `<div class="sheet-backdrop" data-close-sheet></div>
    <article class="sheet a-${sectionOf(e).accent}" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" tabindex="-1">${sheetHTML(e)}</article>`;
  root.hidden = false;
  document.body.classList.add("sheet-open");
  const sh = $(".sheet", root);
  sh.focus({ preventScroll: true });
  sh.scrollTop = 0;
}
function closeSheet(silent) {
  if (!sheetId && silent) return;
  sheetId = null;
  const root = $("#sheet-root");
  root.innerHTML = "";
  root.hidden = true;
  document.body.classList.remove("sheet-open");
}
function requestCloseSheet() {
  const { params } = parseHash();
  if (!params.get("open")) return closeSheet();
  if (history.state?.sheet) history.back();
  else setParams((p) => p.delete("open"));
  closeSheet();
}
function openFromLink(id) {
  const { path, params } = parseHash();
  if (params.get("open") === id) return openSheet(id);
  params.set("open", id);
  history.pushState({ sheet: true }, "", hashOf(path, params));
  lastRouted = location.hash;
  openSheet(id);
}

function miniHTML(id, qty) {
  const e = S.byId.get(id);
  if (!e) return "";
  return `<a class="mini" href="#/${sectionOf(e).key}?open=${encodeURIComponent(id)}" data-open="${esc(id)}" title="${esc(L(e.n))}">
    <span class="mini-icon a-${sectionOf(e).accent}">${img(e)}</span>
    <span class="mini-name">${esc(L(e.n))}</span>${qty ? `<span class="mini-qty">×${qty}</span>` : ""}</a>`;
}

const REL = [
  ["loved", "lovedGifts", "💝"], ["liked", "likedGifts", "💛"], ["disliked", "dislikedGifts", "💔"],
  ["lovedBy", "lovedBy", "💝"], ["likedBy", "likedBy", "💛"],
  ["craft", "craftMats", "🔨"], ["usedIn", "usedIn", "🛠️"],
  ["cooks", "cooksInto", "🍲"], ["from", "canUse", "🥕"],
  ["crit", "isletCreatures", "🐠"], ["spec", "isletSpecs", "🌿"], ["islets", "foundOn", "🏝️"],
  ["pieces", "pieces", "🧩"], ["sets", "inSets", "🧩"], ["featured", "featured", "🌟"],
  ["contents", "contents", "🎁"], ["related", "related", "🔗"], ["keeper", "keeper", "🧑‍🍳"], ["cur", "currencies", "🪙"],
];

function sheetHTML(e) {
  const sec = sectionOf(e);
  const f = e.f || {};
  const fav = S.fav.has(e.id);
  const got = S.got.has(e.id);
  const kicker = [sec.emoji + " " + t(sec.key === "events" ? "events" : sec.key)];
  if (f.cat && e.k !== "furniture") kicker.push(fl("cat", f.cat[0]));
  if (f.sub) kicker.push(fl("sub", f.sub[0]));
  if (f.type && e.k !== "fset" && e.k !== "oset") kicker.push(fl("type", f.type[0]));

  const badges = [];
  if (f.rar) badges.push(chip(fl("rar", f.rar[0]), "c-star r" + f.rar[0]));
  if (f.qual) badges.push(chip(fl("qual", f.qual[0]), QUALITY_CLASS[f.qual[0]]));
  if (f.tier) badges.push(chip(fl("tier", f.tier[0]), "c-peach"));
  if (f.role) badges.push(chip(fl("role", f.role[0]), "c-pink"));
  if (f.craft?.[0] === "yes") badges.push(chip(fl("craft", "yes")));
  if (f.dye?.[0] === "yes") badges.push(chip(fl("dye", "yes")));

  // stats
  const stats = [];
  if (e.p != null) stats.push(["💰", t("sell"), fmt(e.p)]);
  if (e.b != null) stats.push(["🛒", t("buy"), fmt(e.b)]);
  if (e.str) stats.push(["⚡", t("strength"), "+" + e.str]);
  if (e.sz) stats.push(["📐", t("size"), `${e.sz[0]}×${e.sz[1]}`]);
  if (e.bd) stats.push(["🎂", t("birthday"), `${e.bd[1]} ${L(MONTHS[e.bd[0] - 1])}`]);
  if (f.lvl) stats.push(["👩‍🍳", L(FACET.lvl), f.lvl[0]]);
  if (f.app) stats.push(["🍳", L(FACET.app), fl("app", f.app[0])]);

  let when = "";
  if (e.k === "critter") {
    const grp = (label, facet) => `<div class="ww"><span class="ww-l">${esc(L(FACET[facet]))}</span><span class="ww-v">${(f[facet] || []).map((v) => chip(fl(facet, v))).join("")}</span></div>`;
    when = `<section class="sh-sec"><h3>🧭 ${esc(t("whenWhere"))}</h3><div class="ww-grid">
      ${grp("", "time")}${grp("", "season")}${grp("", "weather")}${grp("", "loc")}${f.hab ? grp("", "hab") : ""}</div></section>`;
  }
  if (e.k === "dish" && e.ing) {
    when = `<section class="sh-sec"><h3>🥕 ${esc(t("ingredients"))}</h3><p class="ing">${esc(L(e.ing))}</p>
      ${f.eff && f.eff[0] !== "None" ? `<p>${f.eff.map((v) => chip("✨ " + fl("eff", v), "c-violet")).join("")}</p>` : ""}
      ${f.taste ? `<p>${f.taste.map((v) => chip(fl("taste", v))).join("")}</p>` : ""}</section>`;
  }
  if (e.k === "furniture" && e.cs) {
    when = `<section class="sh-sec"><h3>🔨 ${esc(t("craftHow"))}</h3><p>${esc(L(e.cs))}</p></section>`;
  }
  if (e.un) when += `<section class="sh-sec"><h3>🔓 ${esc(t("unlock"))}</h3><p>${esc(L(e.un))}</p></section>`;
  if (e.tiers) when += `<section class="sh-sec"><h3>🎲 ${esc(t("tiers"))}</h3><p>${esc(L(e.tiers))}</p></section>`;
  if (e.sch) {
    when += `<section class="sh-sec"><h3>📅 ${esc(t("calendar"))}</h3><p>${esc(e.sch.start)} → ${esc((e.sch.endsAt || "").slice(0, 16).replace("T", " "))} UTC · <span data-countdown="${esc(e.sch.endsAt)}"></span>
      ${e.sch.notice ? ` · <a href="${esc(e.sch.notice)}" target="_blank" rel="noopener">${esc(t("officialNotice"))} ↗</a>` : ""}</p></section>`;
  }

  const info = (e.x || [])
    .map((row) => `<tr><th>${esc(L(row[0]))}</th><td>${row[2] ? `<a href="${esc(row[2])}" target="_blank" rel="noopener">${esc(L(row[1]))} ↗</a>` : esc(L(row[1]))}</td></tr>`)
    .join("");

  const rels = REL.map(([key, label, emoji]) => {
    const list = e.r?.[key];
    if (!list?.length) return "";
    const items = key === "craft" ? list.map(([q, id]) => miniHTML(id, q)) : list.map((id) => miniHTML(id));
    const LIMIT = 24;
    const more = items.length > LIMIT;
    return `<section class="sh-sec"><h3>${emoji} ${esc(t(label))} <span class="cnt">${items.length}</span></h3>
      <div class="minis ${more ? "clamped" : ""}">${items.join("")}</div>
      ${more ? `<button class="link-btn" data-unclamp>${esc(t("showAll", { n: items.length }))}</button>` : ""}</section>`;
  }).join("");

  const alt = ALT(e.n);
  return `
  <header class="sheet-head">
    <button class="icon-btn sheet-close" data-close-sheet aria-label="${esc(t("close"))}">✕</button>
    <div class="sheet-hero">
      <div class="hero-icon a-${sec.accent}">${img(e)}</div>
      <div class="hero-text">
        <div class="kicker">${esc(kicker.join(" · "))}</div>
        <h2 id="sheetTitle">${esc(L(e.n))}</h2>
        ${alt ? `<div class="alt-name">${esc(alt)}</div>` : ""}
        <div class="badges">${badges.join("")}</div>
      </div>
    </div>
    <div class="sheet-actions">
      <button class="btn ${fav ? "on" : ""}" data-fav="${esc(e.id)}" aria-pressed="${fav}">${fav ? "♥" : "♡"} ${esc(t("favorite"))}</button>
      ${isCollectible(e) ? `<button class="btn ${got ? "on" : ""}" data-got="${esc(e.id)}" aria-pressed="${got}">✓ ${esc(t("collected"))}</button>` : ""}
      <button class="btn" data-copy-link="${esc(e.id)}">🔗 ${esc(t("copyLink"))}</button>
    </div>
  </header>
  <div class="sheet-body">
    ${e.d ? `<p class="desc">${esc(L(e.d))}</p>` : ""}
    ${stats.length ? `<div class="stats">${stats.map(([i, l, v]) => `<div class="stat"><span class="stat-i">${i}</span><span class="stat-l">${esc(l)}</span><span class="stat-v">${esc(v)}</span></div>`).join("")}</div>` : ""}
    ${when}
    ${rels}
    ${info ? `<section class="sh-sec"><h3>📋 ${esc(t("details"))}</h3><table class="info">${info}</table></section>` : ""}
  </div>`;
}

// ---------------------------------------------------------------- home
function tilesHTML() {
  const counts = S.db.meta.counts;
  const tiles = [...SECTIONS, ...PAGES].map((s) => {
    const n = s.kinds ? s.kinds.reduce((a, k) => a + (counts[k] || 0), 0) : s.key === "guides" ? S.guides?.length || 49 : s.key === "tips" ? TIPS.length : null;
    return `<a class="tile a-${s.accent}" href="#/${s.key}">
      <span class="tile-emoji">${s.emoji}</span>
      <span class="tile-name">${esc(t(s.key))}</span>
      <span class="tile-desc">${esc(t(s.key + "Desc"))}</span>
      ${n ? `<span class="tile-count">${fmt(n)}</span>` : ""}
    </a>`;
  });
  return `<div class="tiles">${tiles.join("")}</div>`;
}

function homeHTML() {
  const month = serverNow().date.getUTCMonth() + 1;
  const bdays = S.db.entries.filter((e) => e.k === "neighbor" && e.bd?.[0] === month).sort((a, b) => a.bd[1] - b.bd[1]);
  const active = S.db.entries.filter((e) => e.k === "critter" && activeNow(e));
  const banners = S.db.entries.filter((e) => e.k === "banner" && e.sch?.endsAt && new Date(e.sch.endsAt) > new Date());
  const codes = CODES.filter((c) => c.reward && (!c.end || new Date(c.end) > new Date())).slice(0, 4);
  const ongoing = EVENTS.filter((ev) => new Date(ev.start) <= new Date() && new Date(ev.end) > new Date());
  return `
  <section class="page page-home">
    <div class="hero">
      <div class="hero-sky" aria-hidden="true"><span class="star s1">✦</span><span class="star s2">✧</span><span class="star s3">✦</span><span class="star s4">✧</span><span class="planet"></span><span class="moon"></span></div>
      <div class="hero-content">
        <h1>${esc(t("appName"))}</h1>
        <p>${esc(t("tagline"))}</p>
        <div class="hero-search">
          <label class="search-box big">
            <span class="sb-icon">🔎</span>
            <input id="heroSearch" type="search" autocomplete="off" placeholder="${esc(t("searchPh"))}" aria-label="${esc(t("search"))}">
          </label>
          <div class="suggest" id="heroSuggest" hidden role="listbox"></div>
        </div>
        ${suggestChips()}
      </div>
    </div>

    ${tilesHTML()}

    <div class="home-grid">
      ${resetCardHTML()}
      <div class="panel">
        <h3>⏰ ${esc(t("activeCreatures"))}</h3>
        <p class="big-num">${fmt(active.length)} <small>/ ${fmt(S.db.meta.counts.critter)}</small></p>
        <div class="icon-row">${active.slice(0, 14).map((e) => `<a href="#/creatures?open=${encodeURIComponent(e.id)}" data-open="${esc(e.id)}" title="${esc(L(e.n))}" class="ir">${img(e)}</a>`).join("")}</div>
        <a class="btn primary" href="#/creatures?now=1">${esc(t("activeNow").replace(/\s*\(.*\)/, ""))} →</a>
      </div>
      <div class="panel">
        <h3>🎂 ${esc(t("birthdaysMonth"))} · ${esc(L(MONTHS[month - 1]))}</h3>
        ${bdays.length ? `<div class="minis">${bdays.map((e) => miniHTML(e.id).replace('class="mini-name">', `class="mini-name">${e.bd[1]} · `)).join("")}</div>` : `<p class="muted">—</p>`}
        <a class="link-btn" href="#/neighbors?sort=birthday">${esc(t("neighbors"))} →</a>
      </div>
    </div>

    ${ongoing.length ? `<h2 class="sec-h">🎉 ${esc(t("ongoing"))}</h2><div class="event-list">${ongoing.map(eventHTML).join("")}</div>` : ""}

    ${banners.length ? `<h2 class="sec-h">🎟️ ${esc(t("bannersNow"))}</h2><div class="banner-row">${banners.map(bannerHTML).join("")}</div>` : ""}

    <div class="home-grid two">
      <div class="panel">
        <h3>🎁 ${esc(t("codes"))}</h3>
        <div class="codes compact">${codes.map(codeRowHTML).join("")}</div>
        <a class="btn" href="#/events">${esc(t("events"))} →</a>
      </div>
      <div class="panel">
        <h3>💡 ${esc(t("tips"))}</h3>
        <ul class="tips">${tipsOfTheDay(4).map((tp) => `<li><span class="tip-em" title="${esc(L(TIP_CAT[tp.c].n))}">${TIP_CAT[tp.c].emoji}</span> ${esc(L(tp.t))}</li>`).join("")}</ul>
        <a class="btn" href="#/tips">${esc(t("tipsAll"))} (${fmt(TIPS.length)}) →</a>
      </div>
    </div>

    <h2 class="sec-h">📖 ${esc(t("guides"))}</h2>
    <div class="guide-grid" id="homeGuides">${(S.guides || []).filter((g) => ["beginner-guide", "first-week-walkthrough", "neighbor-gift-guide", "cooking", "farming", "luca-arbor-levels"].includes(g.s)).map(guideCardHTML).join("")}</div>
    <p><a class="btn" href="#/guides">${esc(t("guides"))} →</a></p>
  </section>`;
}

function bindHome() {
  bindHeaderSearch($("#heroSearch"), $("#heroSuggest"));
  $("#main > .page").addEventListener("click", (ev) => {
    const qb = ev.target.closest("[data-q]");
    if (qb) location.hash = `/search?q=${encodeURIComponent(qb.dataset.q)}`;
  });
  ensureGuides().then(() => {
    const box = $("#homeGuides");
    if (box && S.page === "home" && !box.children.length) {
      box.innerHTML = S.guides.filter((g) => ["beginner-guide", "first-week-walkthrough", "neighbor-gift-guide", "cooking", "farming", "luca-arbor-levels"].includes(g.s)).map(guideCardHTML).join("");
    }
  });
}

function resetCardHTML() {
  return `<div class="panel reset-panel">
    <h3>🔄 ${esc(t("dailyReset"))}</h3>
    <p class="muted">${esc(t("resetIn"))}</p>
    <p class="big-num" data-reset></p>
    <label class="srv">${esc(t("server"))}:
      <select class="select" data-server>${SERVERS.map((s) => `<option value="${s.key}" ${s.key === S.server ? "selected" : ""}>${esc(L(s.name))} (UTC${s.off >= 0 ? "+" : ""}${s.off})</option>`).join("")}</select>
    </label>
  </div>`;
}

function bannerHTML(e) {
  const feat = (e.r?.featured || []).slice(0, 4);
  return `<a class="banner-card" href="#/events?open=${encodeURIComponent(e.id)}" data-open="${esc(e.id)}">
    ${e.i ? `<img class="banner-img" src="${esc(iconUrl(e))}" alt="" loading="lazy" onerror="this.remove()">` : ""}
    <div class="banner-body"><strong>${esc(L(e.n))}</strong>
    <small data-countdown="${esc(e.sch?.endsAt || "")}"></small>
    <div class="icon-row">${feat.map((id) => S.byId.get(id)).filter(Boolean).map((x) => `<span class="ir">${img(x)}</span>`).join("")}</div></div>
  </a>`;
}

// ---------------------------------------------------------------- events page
function codeStatus(c) {
  if (c.end && new Date(c.end) < new Date()) return "expired";
  return c.reward ? "active" : "unconfirmed";
}
function codeRowHTML(c) {
  const st = codeStatus(c);
  return `<div class="code-row st-${st}">
    <code class="code">${esc(c.code)}</code>
    <span class="code-reward">${c.reward ? esc(L(c.reward)) : `<span class="muted">${esc(t("unknownReward"))}</span>`}</span>
    <span class="code-exp">${st === "expired" ? esc(t("ended")) : c.end ? `<span data-countdown="${esc(c.end)}"></span>` : `<span class="muted">${esc(t("noEnd"))}</span>`}</span>
    <button class="btn small" data-copy="${esc(c.code)}">📋 ${esc(t("copy"))}</button>
  </div>`;
}
function eventStatus(ev) {
  const now = new Date();
  if (new Date(ev.end) < now) return "ended";
  if (new Date(ev.start) > now) return "upcoming";
  return "ongoing";
}
function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(S.lang === "th" ? "th-TH" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });
}
function eventHTML(ev) {
  const st = eventStatus(ev);
  return `<div class="event st-${st}">
    <div class="event-top"><span class="pill st-${st}">${esc(t(st))}</span>
      <span class="event-dates">${esc(fmtDate(ev.start))} – ${esc(fmtDate(ev.end))}</span>
      ${st !== "ended" ? `<span class="event-cd" data-countdown="${esc(st === "upcoming" ? ev.start : ev.end)}" data-mode="${st === "upcoming" ? "start" : "end"}"></span>` : ""}</div>
    <h4>${esc(L(ev.name))}</h4>
    <p>${esc(L(ev.note))}</p>
    ${ev.guide ? `<a class="link-btn" href="#/guides/${ev.guide}">📖 ${esc(t("readGuide"))} →</a>` : ""}
  </div>`;
}
function eventsHTML() {
  const order = { ongoing: 0, upcoming: 1, ended: 2 };
  const evs = [...EVENTS].sort((a, b) => order[eventStatus(a)] - order[eventStatus(b)] || new Date(a.start) - new Date(b.start));
  const banners = S.db.entries.filter((e) => e.k === "banner");
  const shops = S.db.entries.filter((e) => e.k === "shop");
  return `
  <section class="page page-events a-gold">
    <div class="page-head"><div class="ph-emoji a-gold">🎉</div><div><h1>${esc(t("events"))}</h1><p>${esc(t("eventsDesc"))}</p></div></div>
    <div class="home-grid">
      ${resetCardHTML()}
      <div class="panel span2">
        <h3>🌍 ${esc(t("gameInfo"))}</h3>
        <table class="info">${GAME_INFO.map(([k, v]) => `<tr><th>${esc(L(k))}</th><td>${esc(L(v))}</td></tr>`).join("")}</table>
      </div>
    </div>
    <h2 class="sec-h" id="codes">🎁 ${esc(t("codes"))}</h2>
    <div class="panel">
      <p>${esc(t("codesHow"))}</p>
      <div class="codes">${CODES.map(codeRowHTML).join("")}</div>
      <p class="muted small">${esc(t("codesNote"))}</p>
    </div>
    <h2 class="sec-h">📅 ${esc(t("calendar"))}</h2>
    <p class="muted small">${esc(t("timesNote"))}</p>
    <div class="event-list">${evs.map(eventHTML).join("")}</div>
    <h2 class="sec-h">🎟️ ${esc(t("bannersNow"))}</h2>
    <div class="banner-row">${banners.map(bannerHTML).join("")}</div>
    <h2 class="sec-h">🏪 ${esc(t("shops"))}</h2>
    <div class="results grid">${shops.map((e) => cardHTML(e, "events")).join("")}</div>
  </section>`;
}

// ---------------------------------------------------------------- tips
const TIP_CAT = Object.fromEntries(TIP_CATS.map((c) => [c.key, c]));
TIPS.forEach((tp, i) => {
  tp._i = i;
  tp._h = norm([...tp.t, ...TIP_CAT[tp.c].n, ...tp.s.map((k) => TIP_SOURCES[k].n)].join(" "));
});
function tipSearch(q, list = TIPS) {
  const { tokens } = queryTokens(q);
  if (!tokens.length) return list;
  return list.filter((tp) => tokens.every((tok) => tp._h.includes(tok)));
}
/** A different handful each day, the same for everyone that day. */
function tipsOfTheDay(n) {
  const day = Math.floor((Date.now() + 8 * 3600e3 - 6 * 3600e3) / 864e5);
  const score = (i) => ((i + 1) * 2654435761 + day * 40503) % 4294967296;
  return [...TIPS].sort((a, b) => score(a._i) - score(b._i)).slice(0, n);
}
function highlight(text, q) {
  const safe = esc(text);
  const toks = queryTokens(q).tokens.filter((x) => x.length >= 2);
  if (!toks.length) return safe;
  const re = new RegExp(`(${toks.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return safe.replace(re, "<mark>$1</mark>");
}
function tipCardHTML(tp, q = "") {
  const c = TIP_CAT[tp.c];
  const guide = tp.g && (S.guides?.find((g) => g.s === tp.g));
  const links = [
    tp.g ? `<a class="tip-link" href="#/guides/${esc(tp.g)}">📖 ${esc(guide ? L(guide.n) : t("readGuide"))}</a>` : "",
    tp.l ? `<a class="tip-link" href="${esc(tp.l[0])}">🔗 ${esc(L(tp.l[1]))}</a>` : "",
  ].join("");
  const srcs = tp.s.map((k) => `<a href="${esc(TIP_SOURCES[k].u)}" target="_blank" rel="noopener">${esc(TIP_SOURCES[k].n)}</a>`).join(" · ");
  return `<article class="tip-card a-${c.accent}">
    <div class="tip-top"><span class="tip-cat">${c.emoji} ${esc(L(c.n))}</span>${
      tp.ok ? `<span class="tip-badge ok">✓ ${esc(t("tipVerified"))}</span>` : `<span class="tip-badge com">👥 ${esc(t("tipCommunity"))}</span>`
    }</div>
    <p class="tip-text">${highlight(L(tp.t), q)}</p>
    ${links ? `<div class="tip-links">${links}</div>` : ""}
    <p class="tip-src">${esc(t("tipSource"))}: ${srcs}</p>
  </article>`;
}
function renderTips(params) {
  const st = {
    q: params.get("q") || "",
    cat: TIP_CAT[params.get("cat")] ? params.get("cat") : "all",
    src: TIP_SOURCE_TYPES[params.get("src")] ? params.get("src") : "all",
    ok: params.get("ok") === "1",
  };
  $("#main").innerHTML = `<section class="page page-tips a-sun">
    <div class="page-head"><div class="ph-emoji a-sun">💡</div><div><h1>${esc(t("tips"))}</h1><p>${esc(t("tipsDesc"))}</p></div></div>
    <div class="toolbar">
      <label class="search-box"><span class="sb-icon">🔎</span><input id="tq" type="search" autocomplete="off" value="${esc(st.q)}" placeholder="${esc(t("searchIn", { x: t("tips") }))}"></label>
      <button class="toggle ${st.ok ? "on" : ""}" id="tipOk" aria-pressed="${st.ok}">✓ ${esc(t("tipVerifiedOnly"))}</button>
    </div>
    <div class="kind-tabs" id="tipCats" role="group" aria-label="${esc(t("tips"))}"></div>
    <div class="kind-tabs small" id="tipSrcs" role="group" aria-label="${esc(t("tipSource"))}"></div>
    <div class="count-line" id="tipCount"></div>
    <div class="tip-grid" id="tipList"></div>
    <p class="tip-note">${esc(t("tipsNote"))}</p>
  </section>`;
  const sync = () =>
    setParams((p) => {
      st.q ? p.set("q", st.q) : p.delete("q");
      st.cat !== "all" ? p.set("cat", st.cat) : p.delete("cat");
      st.src !== "all" ? p.set("src", st.src) : p.delete("src");
      st.ok ? p.set("ok", "1") : p.delete("ok");
    });
  const pass = (tp, skip) =>
    (skip === "cat" || st.cat === "all" || tp.c === st.cat) &&
    (skip === "src" || st.src === "all" || tp.s.some((k) => TIP_SOURCES[k].t === st.src)) &&
    (!st.ok || tp.ok);
  const draw = () => {
    const base = tipSearch(st.q);
    const tab = (group, key, label, n) =>
      `<button class="ktab ${st[group] === key ? "on" : ""}" data-${group}="${key}" aria-pressed="${st[group] === key}">${label} <span class="cnt">${fmt(n)}</span></button>`;
    $("#tipCats").innerHTML = [
      tab("cat", "all", `✨ ${esc(t("all"))}`, base.filter((tp) => pass(tp, "cat")).length),
      ...TIP_CATS.map((c) => tab("cat", c.key, `${c.emoji} ${esc(L(c.n))}`, base.filter((tp) => tp.c === c.key && pass(tp, "cat")).length)),
    ].join("");
    $("#tipSrcs").innerHTML = [
      tab("src", "all", `🌐 ${esc(t("allSources"))}`, base.filter((tp) => pass(tp, "src")).length),
      ...Object.entries(TIP_SOURCE_TYPES).map(([k, n]) => tab("src", k, esc(L(n)), base.filter((tp) => tp.s.some((s) => TIP_SOURCES[s].t === k) && pass(tp, "src")).length)),
    ].join("");
    for (const row of [$("#tipCats"), $("#tipSrcs")]) {
      const on = row.querySelector(".on");
      if (on && on.dataset.cat !== "all" && on.dataset.src !== "all") row.scrollLeft = on.offsetLeft - row.offsetLeft - 16;
    }
    const list = base.filter((tp) => pass(tp));
    $("#tipCount").textContent = t("results", { n: fmt(list.length) });
    $("#tipList").innerHTML = list.length
      ? list.map((tp) => tipCardHTML(tp, st.q)).join("")
      : `<div class="empty"><div class="empty-emoji">🔭</div><p>${esc(t("noResults"))}</p></div>`;
  };
  let typing;
  $("#tq").addEventListener("input", (ev) => {
    clearTimeout(typing);
    typing = setTimeout(() => { st.q = ev.target.value.trim(); sync(); draw(); }, 100);
  });
  $("#main > .page").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-cat], [data-src], #tipOk");
    if (!b) return;
    if (b.id === "tipOk") { st.ok = !st.ok; b.classList.toggle("on", st.ok); b.setAttribute("aria-pressed", st.ok); }
    else if (b.dataset.cat) st.cat = b.dataset.cat;
    else st.src = b.dataset.src;
    sync();
    draw();
  });
  draw();
  ensureGuides().then(() => S.page === "tips" && draw());
}

// ---------------------------------------------------------------- guides
function ensureGuides() {
  if (S.guides) return Promise.resolve(S.guides);
  if (!S.guidesPromise) {
    S.guidesPromise = fetch("data/guides.json", { cache: "no-cache" })
      .then((r) => r.json())
      .then((list) => {
        for (const g of list) {
          g._n = norm((g.n || []).join(" "));
          g._t = norm([...(g.d || []), ...(g.md || [])].join(" "));
        }
        S.guides = list;
        const navCount = $$('[data-nav="guides"] .nav-label');
        navCount.forEach((el) => el.insertAdjacentHTML("afterend", el.nextElementSibling ? "" : `<span class="nav-count">${list.length}</span>`));
        return list;
      })
      .catch(() => (S.guides = []));
  }
  return S.guidesPromise;
}
function guideCardHTML(g) {
  const hasTh = g.md && g.md.length > 1;
  return `<a class="guide-card" href="#/guides/${esc(g.s)}">
    <span class="guide-emoji">📖</span>
    <span class="guide-body"><strong>${esc(L(g.n))}</strong>
    <small>${esc(L(g.d))}</small>
    <span class="guide-meta">${hasTh ? `<span class="pill th">🇹🇭 ${esc(t("thaiAvail"))}</span>` : `<span class="pill">EN</span>`} <span class="muted">${esc(t("updated"))} ${esc(g.u)}</span></span></span>
  </a>`;
}
async function renderGuides() {
  const main = $("#main");
  main.innerHTML = `<section class="page page-guides a-indigo">
    <div class="page-head"><div class="ph-emoji a-indigo">📖</div><div><h1>${esc(t("guides"))}</h1><p>${esc(t("guidesDesc"))}</p></div></div>
    <div class="toolbar"><label class="search-box"><span class="sb-icon">🔎</span><input id="gsq" type="search" placeholder="${esc(t("searchIn", { x: t("guides") }))}"></label>
    <button class="toggle" id="thOnly" aria-pressed="false">🇹🇭 ${esc(t("thaiAvail"))}</button></div>
    <div class="guide-grid" id="guideList"><p class="muted">${esc(t("loading"))}</p></div></section>`;
  await ensureGuides();
  if (S.page !== "guides") return;
  let thOnly = false;
  const draw = () => {
    const q = $("#gsq").value.trim();
    let list = q ? guideSearch(q) : S.guides;
    if (thOnly) list = list.filter((g) => g.md && g.md.length > 1);
    $("#guideList").innerHTML = list.length ? list.map(guideCardHTML).join("") : `<div class="empty"><div class="empty-emoji">🔭</div><p>${esc(t("noResults"))}</p></div>`;
  };
  $("#gsq").addEventListener("input", draw);
  $("#thOnly").addEventListener("click", (ev) => {
    thOnly = !thOnly;
    ev.currentTarget.classList.toggle("on", thOnly);
    ev.currentTarget.setAttribute("aria-pressed", thOnly);
    draw();
  });
  draw();
}
async function renderGuide(slug) {
  const main = $("#main");
  main.innerHTML = `<p class="muted pad">${esc(t("loading"))}</p>`;
  await ensureGuides();
  const g = S.guides.find((x) => x.s === slug);
  if (!g) { main.innerHTML = `<div class="empty"><div class="empty-emoji">🔭</div><p>${esc(t("noResults"))}</p><a class="btn" href="#/guides">${esc(t("guides"))}</a></div>`; return; }
  const hasTh = g.md && g.md.length > 1;
  const md = S.lang === "th" && hasTh ? g.md[1] : g.md?.[0] || "";
  if (!S.iconIndex) {
    S.iconIndex = new Map();
    for (const e of S.db.entries) if (e.i && !S.iconIndex.has(e.i)) S.iconIndex.set(e.i, e.id);
  }
  const { html, toc } = renderMarkdown(md, { resolveIcon: (file) => S.iconIndex.get(file) });
  document.title = `${L(g.n)} · ${t("appName")}`;
  main.innerHTML = `<section class="page page-guide a-indigo">
    <a class="link-btn back" href="#/guides">← ${esc(t("guides"))}</a>
    <div class="guide-layout">
      <article class="prose">
        <h1>${esc(L(g.n))}</h1>
        <p class="lead">${esc(L(g.d))}</p>
        <p class="guide-meta">${hasTh ? `<span class="pill th">🇹🇭 ${esc(t("thaiAvail"))}</span>` : `<span class="pill">${esc(t("enOnly"))}</span>`}
          <span class="muted">${esc(t("updated"))} ${esc(g.u)}</span></p>
        ${S.lang === "th" && !hasTh ? `<div class="notice">ℹ️ ${esc(t("noThai"))}</div>` : ""}
        ${html}
        <p class="credit-line">${esc(t("guideFrom"))}: <a href="https://miracleparade.com/guides/${esc(g.s)}" target="_blank" rel="noopener">miracleparade.com/guides/${esc(g.s)} ↗</a></p>
      </article>
      ${toc.length > 2 ? `<aside class="toc"><strong>${esc(t("onThisPage"))}</strong>${toc.map((h) => `<a class="toc-l${h.level}" href="#" data-toc="${esc(h.id)}">${esc(h.text)}</a>`).join("")}</aside>` : ""}
    </div></section>`;
  main.querySelectorAll("[data-toc]").forEach((a) =>
    a.addEventListener("click", (ev) => {
      ev.preventDefault();
      document.getElementById(a.dataset.toc)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }),
  );
}

// ---------------------------------------------------------------- saved
function renderSaved() {
  const groups = [
    ["creatures", (e) => e.k === "critter" && e.f.cat[0] === "fish", "🐟 " + fl("cat", "fish")],
    ["creatures", (e) => e.k === "critter" && e.f.cat[0] === "bug", "🦋 " + fl("cat", "bug")],
    ["creatures", (e) => e.k === "critter" && e.f.cat[0] === "shore", "🦀 " + fl("cat", "shore")],
    ["recipes", (e) => e.k === "dish", "🍳 " + t("recipes")],
    ["plants", (e) => e.k === "crop" || e.k === "forage", "🌱 " + t("plants")],
    ["furniture", (e) => e.k === "furniture", "🛋️ " + t("furniture")],
    ["clothing", (e) => e.k === "clothing", "👗 " + t("clothing")],
  ];
  const bars = groups.map(([sec, fn, label]) => {
    const all = S.db.entries.filter(fn);
    const got = all.filter((e) => S.got.has(e.id)).length;
    const pct = all.length ? Math.round((got / all.length) * 100) : 0;
    return `<a class="prog" href="#/${sec}?miss=1"><span class="prog-l">${esc(label)}</span><span class="prog-bar"><span style="width:${pct}%"></span></span><span class="prog-v">${fmt(got)} / ${fmt(all.length)} · ${pct}%</span></a>`;
  });
  const favs = [...S.fav].map((id) => S.byId.get(id)).filter(Boolean);
  $("#main").innerHTML = `<section class="page page-saved a-gold">
    <div class="page-head"><div class="ph-emoji a-gold">⭐</div><div><h1>${esc(t("saved"))}</h1><p>${esc(t("savedDesc"))}</p></div></div>
    <div class="panel"><h3>📊 ${esc(t("progress"))}</h3><div class="progs">${bars.join("")}</div></div>
    <h2 class="sec-h">♥ ${esc(t("yourFavs"))} <span class="cnt">${favs.length}</span></h2>
    <div class="results ${S.view}">${favs.length ? favs.map((e) => cardHTML(e)).join("") : `<div class="empty"><div class="empty-emoji">💫</div><p>${esc(t("noFavs"))}</p></div>`}</div>
    <div class="saved-tools">
      <button class="btn" id="exportBtn">⬇️ ${esc(t("exportData"))}</button>
      <label class="btn">⬆️ ${esc(t("importData"))}<input type="file" id="importInp" accept="application/json" hidden></label>
      <button class="btn danger" id="resetBtn">🗑️ ${esc(t("resetData"))}</button>
    </div>
  </section>`;
  $("#exportBtn").onclick = () => {
    const blob = new Blob([JSON.stringify({ fav: [...S.fav], got: [...S.got] })], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "petit-planet-guides-saved.json" });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $("#importInp").onchange = async (ev) => {
    try {
      const data = JSON.parse(await ev.target.files[0].text());
      (data.fav || []).forEach((id) => S.fav.add(id));
      (data.got || []).forEach((id) => S.got.add(id));
      persistSaved();
      renderSaved();
    } catch { toast("⚠️"); }
  };
  $("#resetBtn").onclick = () => {
    if (!confirm(t("resetConfirm"))) return;
    S.fav.clear();
    S.got.clear();
    persistSaved();
    renderSaved();
  };
}

// ---------------------------------------------------------------- countdowns & misc
function durText(ms) {
  if (ms <= 0) return t("ended");
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  const sp = S.lang === "th" ? " " : "";
  return d ? `${d}${sp}${t("day")} ${h}${sp}${t("hour")}` : `${h}${sp}${t("hour")} ${m}${sp}${t("minute")}`;
}
function tickCountdowns() {
  const now = Date.now();
  $$("[data-countdown]").forEach((el) => {
    const iso = el.dataset.countdown;
    if (!iso) return;
    const ms = new Date(iso) - now;
    el.textContent = ms <= 0 ? t("ended") : el.dataset.mode === "start" ? t("startsIn", { x: durText(ms) }) : t("endsIn", { x: durText(ms) });
  });
  const sv = SERVERS.find((s) => s.key === S.server) || SERVERS[0];
  const local = new Date(now + sv.off * 3600e3);
  const next = new Date(local);
  next.setUTCHours(6, 0, 0, 0);
  if (next <= local) next.setUTCDate(next.getUTCDate() + 1);
  $$("[data-reset]").forEach((el) => (el.textContent = durText(next - local)));
}

function persistSaved() {
  LS.set("fav", [...S.fav]);
  LS.set("got", [...S.got]);
  const navSaved = $$('[data-nav="saved"] .nav-count');
  navSaved.forEach((el) => (el.textContent = S.fav.size || ""));
}

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1600);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast(t("copied"));
}

function toggleSaved(set, id, btnSel) {
  set.has(id) ? set.delete(id) : set.add(id);
  persistSaved();
  const on = set.has(id);
  $$(`[${btnSel}="${CSS.escape(id)}"]`).forEach((b) => {
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
    if (btnSel === "data-fav") b.innerHTML = b.classList.contains("act") ? (on ? "♥" : "♡") : `${on ? "♥" : "♡"} ${esc(t("favorite"))}`;
  });
  if (btnSel === "data-got") $$(`.card[data-id="${CSS.escape(id)}"]`).forEach((c) => c.classList.toggle("is-got", on));
}

// ---------------------------------------------------------------- global events
function bindGlobal() {
  window.addEventListener("hashchange", route);
  window.addEventListener("popstate", route);

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-open], [data-fav], [data-got], [data-copy], [data-copy-link], [data-close-sheet], [data-unclamp], #browseBtn, [data-close-drawer]");
    if (!el) return;
    if (el.dataset.fav) { ev.preventDefault(); toggleSaved(S.fav, el.dataset.fav, "data-fav"); }
    else if (el.dataset.got) { ev.preventDefault(); toggleSaved(S.got, el.dataset.got, "data-got"); }
    else if (el.dataset.open) {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button === 1) return;
      ev.preventDefault();
      openFromLink(el.dataset.open);
    } else if (el.dataset.copy) copyText(el.dataset.copy);
    else if (el.dataset.copyLink) {
      const e = S.byId.get(el.dataset.copyLink);
      copyText(`${location.origin}${location.pathname}#/${sectionOf(e).key}?open=${encodeURIComponent(e.id)}`);
    } else if (el.hasAttribute("data-close-sheet")) requestCloseSheet();
    else if (el.hasAttribute("data-unclamp")) { el.previousElementSibling.classList.remove("clamped"); el.remove(); }
    else if (el.id === "browseBtn") document.body.classList.toggle("drawer-open");
    else if (el.hasAttribute("data-close-drawer")) document.body.classList.remove("drawer-open");
  });
  $("#drawerNav").addEventListener("click", (ev) => { if (ev.target.closest("a")) document.body.classList.remove("drawer-open"); });

  document.addEventListener("change", (ev) => {
    if (ev.target.matches("[data-server]")) {
      S.server = ev.target.value;
      LS.set("server", S.server);
      $$("[data-server]").forEach((s) => (s.value = S.server));
      tickCountdowns();
      if (S.list?.sec?.now) refreshList();
    }
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (sheetId) requestCloseSheet();
      document.body.classList.remove("filters-open", "drawer-open");
    }
    if (ev.key === "/" && !/input|textarea|select/i.test(document.activeElement?.tagName)) {
      ev.preventDefault();
      const target = $("#lsearch") || $("#bigSearch") || $("#heroSearch") || $("#gsearch");
      target?.focus();
    }
  });

  $("#langSwitch").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-lang]");
    if (!b || b.dataset.lang === S.lang) return;
    S.lang = b.dataset.lang;
    LS.set("lang", S.lang);
    renderShell();
    rerender();
  });
  $("#themeBtn").addEventListener("click", () => {
    S.theme = S.theme === "dark" ? "light" : "dark";
    LS.set("theme", S.theme);
    document.documentElement.dataset.theme = S.theme;
    $("#themeBtn").textContent = S.theme === "dark" ? "☀️" : "🌙";
  });
  $("#searchBtn").addEventListener("click", () => {
    if (S.page === "search") $("#bigSearch")?.focus();
    else location.hash = "/search";
  });
  bindHeaderSearch($("#gsearch"), $("#gsuggest"));
  setInterval(tickCountdowns, 30000);
}

function rerender() {
  const keep = sheetId;
  lastRouted = null;
  S.page = null;
  route();
  if (keep && !sheetId) openSheet(keep);
}

// ---------------------------------------------------------------- boot
async function boot() {
  document.documentElement.lang = S.lang;
  document.documentElement.dataset.theme = S.theme;
  $("#main").innerHTML = `<div class="loading"><div class="loader-planet"></div><p>${esc(t("loading"))}</p></div>`;
  try {
    const res = await fetch("data/db.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    S.db = await res.json();
  } catch {
    $("#main").innerHTML = `<div class="empty"><div class="empty-emoji">🛰️</div><p>${esc(t("loadError"))}</p></div>`;
    return;
  }
  S.db.entries.forEach((e, i) => {
    S.byId.set(e.id, e);
    indexEntry(e, i);
  });
  renderShell();
  bindGlobal();
  route();
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 800));
  idle(() => ensureGuides());
}

boot();
