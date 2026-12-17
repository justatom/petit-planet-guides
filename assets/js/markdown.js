// Minimal, safe Markdown renderer for guide text.
// Supports headings, paragraphs, lists, tables, code blocks, images, links, bold, italic, inline code.
// All input is HTML-escaped before formatting.

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SITE = "https://miracleparade.com";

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

export function renderMarkdown(md) {
  const lines = esc(md || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const toc = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6}\s|```|\s*[-*+]\s|\s*\d+[.)]\s|\|)/.test(l) || /^\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) { i++; continue; }

    if (line.startsWith("```")) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${buf.join("\n")}</code></pre>`);
      continue;
    }

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(h[1].length + 1, 6); // shift: page title is h1
      const html = inline(h[2]);
      const id = slugify(h[2]);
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
