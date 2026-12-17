import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));

export function slugify(s) {
  return String(s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
}

export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Front matter: one "key: <JSON value>" per line between --- lines.
export function parseFrontmatter(src) {
  const m = src.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: src };
  const data = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    const raw = line.slice(i + 1).trim();
    try { data[key] = JSON.parse(raw); } catch { data[key] = raw; }
  }
  return { data, body: m[2] };
}

export function serializeFrontmatter(data, body) {
  const lines = Object.entries(data).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  return `---\n${lines.join('\n')}\n---\n\n${body.trim()}\n`;
}

function inline(s, base = '') {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (_, t, u) =>
      u.startsWith('/') ? `<a href="${base}${u}">${t}</a>` : `<a href="${u}" target="_blank" rel="nofollow noopener">${t}</a>`);
}

const BLOCK_START = /^(>|#{1,6}\s|\s*\||\s*[-*]\s+|\s*\d+[.)]\s+)/;

export function markdown(md, base = '') {
  const inl = s => inline(s, base);
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      const n = Math.min(4, Math.max(2, h[1].length));
      out.push(`<h${n} id="${slugify(h[2])}">${inl(h[2])}</h${n}>`);
      i++; continue;
    }
    if (/^>\s?/.test(l)) {
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '').trim());
      out.push(`<blockquote><p>${inl(q.join(' '))}</p></blockquote>`); continue;
    }
    if (/^\s*\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      out.push(table(rows, inl)); continue;
    }
    const list = l.match(/^\s*([-*]|\d+[.)])\s+/);
    if (list) {
      const ordered = /\d/.test(list[1]);
      const re = ordered ? /^\s*\d+[.)]\s+(.*)/ : /^\s*[-*]\s+(.*)/;
      const items = [];
      let m;
      while (i < lines.length && (m = lines[i].match(re))) { items.push(`<li>${inl(m[1])}</li>`); i++; }
      const t = ordered ? 'ol' : 'ul';
      out.push(`<${t}>${items.join('')}</${t}>`); continue;
    }
    const p = [];
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) p.push(lines[i++].trim());
    out.push(`<p>${inl(p.join(' '))}</p>`);
  }
  return out.join('\n');
}

function table(rows, inline) {
  const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  const body = rows.filter(r => !/^[\s|:-]+$/.test(r)).map(cells);
  if (!body.length) return '';
  const [head, ...rest] = body;
  return `<div class="table-wrap"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>` +
    `<tbody>${rest.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function readPosts() {
  const dir = path.join(ROOT, 'content', 'posts');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => {
    const { data, body } = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { ...data, body, file: f };
  }).filter(p => p.title && p.slug && p.date)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

export function brazilNowIso() {
  return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19) + '-03:00';
}
