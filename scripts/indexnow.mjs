// Tells Bing (and other IndexNow engines: Yandex, Seznam, Naver) about new pages right after deploy.
// Google does not use IndexNow; it finds new articles through the sitemap.
import { config, readPosts } from './lib.mjs';

const host = new URL(config.siteUrl).hostname;
const key = config.indexNowKey;
if (!key) { console.log('No indexNowKey in config.json.'); process.exit(0); }
const since = Date.now() - 8 * 3600e3;
const fresh = readPosts().filter(p => new Date(p.updated || p.date) > since);
if (!fresh.length) { console.log('IndexNow: no new articles to announce.'); process.exit(0); }
const base = config.siteUrl.replace(/\/$/, '');
const urlList = [`${base}/`, ...fresh.map(p => `${base}/${p.slug}/`), ...new Set(fresh.map(p => `${base}/${p.category}/`))];
try {
  const r = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ host, key, keyLocation: `${base}/${key}.txt`, urlList }),
  });
  console.log(`IndexNow: HTTP ${r.status} for ${urlList.length} URL(s).`);
} catch (e) { console.warn(`IndexNow failed: ${e.message}`); }
