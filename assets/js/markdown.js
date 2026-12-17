// Minimal, safe Markdown renderer for guide text.
// Supports headings, paragraphs, lists, tables, code blocks, images, links, bold, italic, inline code.
// All input is HTML-escaped before formatting.

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SITE = "https://miracleparade.com";
const ICON_BASE = "https://cdn.miracleparade.com/icons/";

/**
 * Render a ```plots block: legend lines "KEY /gallery/slug icon.webp Label",
 * then "---", then a grid of KEYs separated by spaces.
 * resolveIcon(file) may return an entry id so legend items open its details.
 */
function renderPlots(lines, resolveIcon) {
  const sep = lines.findIndex((l) => l.trim() === "---");
  if (sep < 0) return null;
  const legend = new Map();
  for (const line of lines.slice(0, sep)) {
    const m = /^\s*(\S+)\s+(\S+)\s+(\S+\.(?:webp|png|jpe?g|gif))\s+(.+?)\s*$/i.exec(line);
    if (m) legend.set(m[1], { icon: ICON_BASE + m[3], label: m[4], id: resolveIcon?.(m[3]) || null });
  }
  const rows = lines.slice(sep + 1).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/\s+/));
  if (!rows.length) return null;
  const cols = Math.max(...rows.map((r) => r.length));
  const cells = rows
    .flatMap((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ""))
    .map((k) => {
      const it = legend.get(k);
      return it
        ? `<span class="plot" title="${it.label}"><img src="${it.icon}" alt="${it.label}" loading="lazy"></span>`
        : `<span class="plot empty"></span>`;
    })
    .join("");
  const keys = [...legend.values()]
    .map((it) => {
      const inner = `<img src="${it.icon}" alt="" loading="lazy"><span>${it.label}</span>`;
      return it.id
        ? `<a class="plot-key" href="#" data-open="${it.id}">${inner}</a>`
        : `<span class="plot-key">${inner}</span>`;
    })
    .join("");
  return `<figure class="plots"><div class="plot-grid" style="--cols:${cols}">${cells}</div><figcaption class="plot-legend">${keys}</figcaption></figure>`;
}

function fixUrl(url) {
  url = url.trim();
  const g = /^\/guides\/([\w-]+)\/?(#.*)?$/.exec(url);
  if (g) return { href: `#/guides/${g[1]}`, ext: false };
  if (url.startsWith("/")) return { href: SITE + url, ext: true };
  if (/^https?:\/\//i.test(url)) return { href: url, ext: true };
  if (url.startsWith("#")) return { href: url, ext: false };
  return { href: "#", ext: false };
}

export function slugify(s) {
  return s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}฀-๿]+/gu, "-").replace(/^-|-$/g, "");
}

function inline(s) {
  // s is already escaped
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, url) => {
    const { href } = fixUrl(url.replace(/&amp;/g, "&"));
    return `<img src="${href}" alt="${alt}" loading="lazy">`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => {
    const { href, ext } = fixUrl(url.replace(/&amp;/g, "&"));
    return `<a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?!\w)/g, "$1<em>$2</em>");
  s = s.replace(/(^|\s)_([^_]+)_(?=\s|$|[.,;:!?])/g, "$1<em>$2</em>");
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  return s;
}

const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

export function renderMarkdown(md, { resolveIcon } = {}) {
  const lines = esc(md || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const toc = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6}\s|```|\s*[-*+]\s|\s*\d+[.)]\s|\|)/.test(l) || /^\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) { i++; continue; }

    if (line.startsWith("```")) {
      const lang = line.slice(3).trim().toLowerCase();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      const plots = lang === "plots" ? renderPlots(buf, resolveIcon) : null;
      out.push(plots || `<pre><code>${buf.join("\n")}</code></pre>`);
      continue;
    }

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(h[1].length + 1, 6); // shift: page title is h1
      // "## Title {#custom-id}" sets the anchor id
      const custom = /\s*\{#([\w-]+)\}\s*$/.exec(h[2]);
      const text = custom ? h[2].slice(0, custom.index) : h[2];
      const html = inline(text);
      const id = custom ? custom[1] : slugify(text);
      if (level <= 3) toc.push({ id, level, text: html.replace(/<[^>]+>/g, "") });
      out.push(`<h${level} id="${id}">${html}</h${level}>`);
      i++;
      continue;
    }

    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-+:$/.test(c) ? "right" : ""));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(splitRow(lines[i++]));
      const th = head.map((c, j) => `<th${aligns[j] ? ` style="text-align:${aligns[j]}"` : ""}>${inline(c)}</th>`).join("");
      const tb = rows
        .map((r) => `<tr>${r.map((c, j) => `<td${aligns[j] ? ` style="text-align:${aligns[j]}"` : ""}>${inline(c)}</td>`).join("")}</tr>`)
        .join("");
      out.push(`<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`);
      continue;
    }

    if (/^\s*([-*+]|\d+[.)])\s/.test(line)) {
      const ordered = /^\s*\d+[.)]\s/.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s/.test(lines[i])) {
        const indent = /^\s*/.exec(lines[i])[0].length;
        let text = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "");
        i++;
        // continuation lines
        while (i < lines.length && !isBlockStart(lines[i]) && /^\s{2,}/.test(lines[i])) text += " " + lines[i++].trim();
        items.push({ indent, text });
      }
      const base = items[0].indent;
      let html = "";
      let nested = false;
      for (const it of items) {
        if (it.indent > base && !nested) { html = html.replace(/<\/li>$/, "") + "<ul>"; nested = true; }
        else if (it.indent <= base && nested) { html += "</ul></li>"; nested = false; }
        html += `<li>${inline(it.text)}</li>`;
      }
      if (nested) html += "</ul></li>";
      out.push(ordered ? `<ol>${html}</ol>` : `<ul>${html}</ul>`);
      continue;
    }

    const buf = [line];
    i++;
    while (i < lines.length && !isBlockStart(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(" "))}</p>`);
  }
  return { html: out.join("\n"), toc };
}
