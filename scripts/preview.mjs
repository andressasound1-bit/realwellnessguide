// Servidor local para ver o site gerado: node scripts/preview.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config } from './lib.mjs';

const DIST = path.join(ROOT, 'dist');
const BASE = new URL(config.siteUrl.replace(/\/?$/, '/')).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.xml': 'application/xml', '.txt': 'text/plain' };
const PORT = Number(process.env.PORT) || 4323;

http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') { res.writeHead(302, { location: BASE }); return res.end(); }
  if (!p.startsWith(BASE) && p !== BASE.slice(0, -1)) { res.writeHead(404); return res.end(); }
  p = path.join(DIST, p.slice(BASE.length));
  if (!p.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404, { 'content-type': TYPES['.html'] }); return res.end(fs.readFileSync(path.join(DIST, '404.html'))); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  res.end(fs.readFileSync(p));
}).listen(PORT, () => console.log(`Abra http://localhost:${PORT}${BASE}`));
