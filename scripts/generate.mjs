// Writes one new article per run, ALWAYS based on a search that is trending on Google Trends (US).
// Evidence comes from real sources fetched here (MedlinePlus, PubMed, news about the trend);
// the AI may only cite sources from that list. If no trending search fits the site, nothing is published.
//   node scripts/generate.mjs        -> writes an article
//   node scripts/generate.mjs --dry  -> only shows what it would pick
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, slugify, serializeFrontmatter, readPosts } from './lib.mjs';
import { askAI, parseJson } from './ia.mjs';
import { personalQuery, personalText } from './bloqueio.mjs';

const DRY = process.argv.includes('--dry');
const STATE_FILE = path.join(ROOT, 'data', 'state.json');
const POSTS_DIR = path.join(ROOT, 'content', 'posts');
const FOTOS_DIR = path.join(ROOT, 'content', 'fotos');
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; RealWellnessGuideBot/1.0)' };
const CATS = config.categories.map(c => c.slug);

const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
state.used ||= []; state.topics ||= []; state.photos ||= [];
const posts = readPosts();

// ---------------- helpers ----------------
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ');
const STOP = new Set('the a an of to and in on for is are do does what how why your you it with can that this vs really'.split(' '));
const words = s => new Set(norm(s).split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)));
// Topic words for repeat detection: singular form, generic filler removed ("casseroles" = "casserole").
const FILLER = new Set('best easy ideas idea recipe recipes healthy tips guide simple quick good benefits benefit near 2025 2026 2027 art made way ways'.split(' '));
const stem = w => w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 4 && /(ches|shes|sses|xes)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
const tWords = s => new Set([...words(s)].map(stem).filter(w => !FILLER.has(w)));
function similar(a, b) { const A = tWords(a), B = tWords(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(2, Math.min(A.size, B.size)); }
// A trend is a repeat if it is about the same subject as any published post (title, keyword or the trend it came from).
const sameAs = t => posts.find(p => similar(p.title, t) >= 0.6 || similar(p.keyword || '', t) >= 0.67 || similar(p.trend?.query || '', t) >= 0.67);
const already = t => !!sameAs(t);
const strip = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&#039;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
async function get(url, ms = 25000) {
  try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), redirect: 'follow' }); return r.ok ? await r.text() : ''; } catch { return ''; }
}
// Without a key (local --dry test), plan with simple rules instead of the AI.
const NOKEY = !process.env.GEMINI_API_KEY;
const ai = async (sys, user, o) => NOKEY ? '{}' : askAI(sys, user, o);
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

// ---------------- evidence ----------------
async function medline(term) {
  const xml = await get(`https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&retmax=2&term=${encodeURIComponent(term)}`);
  return [...xml.matchAll(/<document rank="\d+" url="([^"]+)">([\s\S]*?)<\/document>/g)].slice(0, 1).map(m => ({
    title: strip((m[2].match(/<content name="title">([\s\S]*?)<\/content>/) || [])[1]) + ' (MedlinePlus)',
    url: m[1], publisher: 'MedlinePlus, U.S. National Library of Medicine',
    text: strip((m[2].match(/<content name="FullSummary">([\s\S]*?)<\/content>/) || [])[1]).slice(0, 1800),
  })).filter(s => s.text);
}
async function pubmed(query, n = 4) {
  const E = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
  const search = async q => JSON.parse((await get(`${E}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${n}&term=${encodeURIComponent(q)}`)) || '{}').esearchresult?.idlist || [];
  let ids = await search(`(${query}) AND (systematic review[pt] OR meta-analysis[pt] OR review[pt]) AND hasabstract AND 2014:2026[dp]`);
  if (ids.length < 2) ids = [...new Set([...ids, ...(await search(`(${query}) AND hasabstract AND 2014:2026[dp]`))])].slice(0, n);
  if (!ids.length) return [];
  const xml = await get(`${E}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(',')}`);
  return [...xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)].map(m => {
    const a = m[1], pmid = (a.match(/<PMID[^>]*>(\d+)<\/PMID>/) || [])[1];
    const journal = strip((a.match(/<ISOAbbreviation>([\s\S]*?)<\/ISOAbbreviation>/) || a.match(/<Title>([\s\S]*?)<\/Title>/) || [])[1]);
    const year = (a.match(/<PubDate>[\s\S]*?<Year>(\d{4})/) || [])[1] || '';
    return {
      title: strip((a.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/) || [])[1]), url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      publisher: [journal, year].filter(Boolean).join(', '),
      text: strip([...a.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)].map(x => x[1]).join(' ')).slice(0, 1500),
    };
  }).filter(s => s.title && s.text);
}
async function articleText(url) {
  const html = (await get(url)).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '');
  const sd = html.match(/<div[^>]*id="text"[^>]*>([\s\S]*?)<\/div>/);
  const ps = [...(sd ? sd[1] : html).matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(m => strip(m[1])).filter(t => t.length > 60);
  const ref = strip((html.match(/id="journal_references"[\s\S]*?<\/ol>|id="journal_references"[\s\S]*?<\/div>/) || [''])[0]).slice(0, 500);
  return { text: ps.join('\n').slice(0, 6000), ref };
}

// ---------------- AI prompts ----------------
const VOICE = `You write for ${config.siteName} (${config.tagline}), a US-English wellness publication for adults in the US, Canada, UK and Australia.
Brand promise: "Real wellness isn't about becoming a perfect version of yourself. It's about building a life that feels better, one intentional choice at a time."
Voice: intelligent but never academic; warm but not sentimental; motivating but never a coach; scientific but easy to understand. Practical, honest, no guilt.
Philosophy (subtle, never preachy, never therapy-speak): inspired by Acceptance and Commitment Therapy — acceptance, psychological flexibility, personal values, small committed actions. Consistency over perfection.
Never: miracle promises, "transform in X days", detox/"toxins" claims, pseudoscience, mysticism, shaming, clickbait that doesn't deliver, diagnosis or individual treatment advice, supplement dosing advice. Do not overstate single studies (say "one study found", note limits like observational data or small samples).
Use American spelling.`;
const CAT_LIST = config.categories.map(c => `- ${c.slug}: ${c.description}`).join('\n');

const SYSTEM_PLAN = `${VOICE}
You are the editor planning research for the next article. Reply ONLY with JSON.`;

const SYSTEM_WRITE = `${VOICE}
You write one complete, SEO-optimized article using ONLY the evidence provided. Reply ONLY with valid JSON:
{
 "title": "H1 headline, natural and specific, includes the main keyword, max 70 chars; honest curiosity is fine, clickbait is not",
 "seoTitle": "title tag, max 60 chars",
 "description": "meta description, 140-155 chars, answers the intent and invites the click",
 "keyword": "main keyword", "keywords": ["4-6 secondary/semantic keywords"],
 "takeaways": ["3-4 short key takeaways"],
 "body": "the article in Markdown (no H1)",
 "faq": [{"q": "real question people search", "a": "2-4 sentence answer"}],
 "sources": [indexes of the evidence items you actually used, e.g. 0, 2],
 "photoQuery": "2-4 word stock photo search for a realistic, editorial, non-cliché photo of people or scenes (no text, no pills, no doctors)",
 "imageAlt": "descriptive alt text for the photo (max 120 chars), naturally including the main keyword",
 "tags": ["3-5 product/topic tags for affiliate matching, e.g. walking shoes, journal, water bottle"]
}
Body rules:
- First paragraph (2-3 sentences) answers the search intent directly. Then a short paragraph on why it matters.
- Clear H2 (##) sections with H3 (###) where useful; short paragraphs; at least one bulleted list; a markdown table when it helps compare.
- Include concrete, everyday examples and a section with small, realistic actions to try this week.
- Every health claim must come from the evidence list; mention the source naturally in the text (e.g. "a 2023 review in JAMA found…") and you may link it inline with [text](url) using ONLY urls from the evidence list.
- Add 2-4 internal links naturally in the text, ONLY to the related articles provided, as [anchor text](/slug/).
- End with a short, grounded closing section (no "In conclusion"), no sales pitch.
- Do not add a sources list, FAQ or disclaimer inside the body (the site adds them).
- 4-5 FAQ items.`;

function evidenceBlock(ev) {
  return ev.map((e, i) => `[${i}] ${e.title} — ${e.publisher}\nURL: ${e.url}\n${e.text}`).join('\n\n');
}
function relatedBlock(category) {
  const rel = [...posts.filter(p => p.category === category), ...posts.filter(p => p.category !== category)].slice(0, 12);
  return rel.length ? rel.map(p => `- ${p.title} → /${p.slug}/`).join('\n') : '(none yet — skip internal links)';
}

// ---------------- photo ----------------
// Free photos: Pixabay (PIXABAY_API_KEY) first, Pexels (PEXELS_API_KEY) as an alternative.
// Without a key, a designed cover is drawn instead.
async function savePhoto(url, slug) {
  const img = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!img.ok) return false;
  fs.mkdirSync(FOTOS_DIR, { recursive: true });
  fs.writeFileSync(path.join(FOTOS_DIR, `${slug}.jpg`), Buffer.from(await img.arrayBuffer()));
  return true;
}
async function pixabay(q, slug) {
  const r = await fetch(`https://pixabay.com/api/?key=${encodeURIComponent(process.env.PIXABAY_API_KEY)}&q=${encodeURIComponent(q)}&image_type=photo&orientation=horizontal&safesearch=true&min_width=1200&per_page=30&order=popular`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) { console.warn(`Pixabay HTTP ${r.status}`); return null; }
  const ph = ((await r.json()).hits || []).find(p => !state.photos.includes(`pb${p.id}`) && p.imageWidth > p.imageHeight * 1.2);
  if (!ph || !(await savePhoto(ph.largeImageURL, slug))) return null;
  state.photos.push(`pb${ph.id}`);
  return { by: ph.user, pageUrl: ph.pageURL, alt: (ph.tags || '').split(',').slice(0, 3).join(',').trim(), source: 'Pixabay' };
}
async function pexels(q, slug) {
  const r = await fetch(`https://api.pexels.com/v1/search?orientation=landscape&size=large&per_page=20&query=${encodeURIComponent(q)}`, { headers: { Authorization: process.env.PEXELS_API_KEY }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) { console.warn(`Pexels HTTP ${r.status}`); return null; }
  const ph = ((await r.json()).photos || []).find(p => !state.photos.includes(p.id));
  if (!ph || !(await savePhoto(ph.src.landscape, slug))) return null;
  state.photos.push(ph.id);
  return { by: ph.photographer, pageUrl: ph.url, alt: ph.alt || '', source: 'Pexels' };
}
async function photo(query, slug) {
  const fontes = [process.env.PIXABAY_API_KEY && pixabay, process.env.PEXELS_API_KEY && pexels].filter(Boolean);
  if (!fontes.length) { console.log('No photo key (PIXABAY_API_KEY or PEXELS_API_KEY): a designed cover will be used.'); return null; }
  for (const f of fontes) {
    for (const q of [query, query.split(' ').slice(0, 2).join(' '), 'healthy lifestyle']) {
      try { const r = await f(q, slug); if (r) return r; } catch (e) { console.warn(`Photo: ${e.message}`); }
    }
  }
  return null;
}

// ---------------- Google Trends ----------------
// Every article starts from a search that is trending on Google Trends (US).
//  - SerpApi "Trending now" (official data, categories Health + Food & Drink), once a day, cached in data/trends.json
//    (needs the SERPAPI_KEY secret; the free plan is enough);
//  - Google Trends public daily RSS (US), every run.
const TRENDS_FILE = path.join(ROOT, 'data', 'trends.json');
const TREND_CATS = { 7: 'Health', 5: 'Food and Drink' };
const today = () => new Date().toISOString().slice(0, 10);

// Wellness themes: each day, Google Trends "rising" searches related to 2 of them (US, last 7 days).
const THEMES = ['protein', 'walking', 'sleep', 'magnesium', 'creatine', 'fiber', 'stress', 'habits', 'meditation', 'workout',
  'pilates', 'yoga', 'gut health', 'intermittent fasting', 'coffee', 'tea', 'vitamin d', 'morning routine', 'burnout', 'strength training',
  'stretching', 'cortisol', 'dopamine', 'mindfulness', 'healthy snacks', 'journaling', 'hydration', 'anxiety', 'breakfast', 'motivation'];
const serp = async params => {
  const txt = await get(`https://serpapi.com/search.json?${params}&api_key=${encodeURIComponent(process.env.SERPAPI_KEY)}`, 60000);
  let j = {};
  try { j = JSON.parse(txt || '{}'); } catch {}
  if (j.error) console.warn(`SerpApi: ${j.error}`);
  return j;
};

async function serpTrends() {
  const cache = fs.existsSync(TRENDS_FILE) ? JSON.parse(fs.readFileSync(TRENDS_FILE, 'utf8')) : {};
  const fresh = cache.date === today();
  if (fresh && Array.isArray(cache.items) && Array.isArray(cache.rising)) return [...cache.rising, ...cache.items];
  if (!process.env.SERPAPI_KEY) { console.log('No SERPAPI_KEY: using only the public Google Trends RSS.'); return [...(cache.rising || []), ...(cache.items || [])]; }
  let items = fresh ? cache.items || [] : [];
  if (!fresh) {
    for (const [id, name] of Object.entries(TREND_CATS)) {
      const j = await serp(`engine=google_trends_trending_now&geo=US&hl=en&hours=48&category_id=${id}`);
      for (const t of j.trending_searches || []) items.push({ query: t.query, volume: t.search_volume || 0, increase: t.increase_percentage || 0, related: (t.trend_breakdown || []).slice(0, 6), category: name, news: [] });
    }
  }
  const day = Math.floor(Date.now() / 864e5);
  const themes = [THEMES[(day * 2) % THEMES.length], THEMES[(day * 2 + 1) % THEMES.length]];
  const rising = [];
  for (const th of themes) {
    const j = await serp(`engine=google_trends&geo=US&hl=en&date=${encodeURIComponent('now 7-d')}&data_type=RELATED_QUERIES&q=${encodeURIComponent(th)}`);
    for (const t of j.related_queries?.rising || []) {
      rising.push({ query: t.query, volume: 0, increase: t.extracted_value || 0, rise: t.value, related: [th], category: `Rising searches for "${th}"`, news: [] });
    }
  }
  console.log(`Google Trends (SerpApi): ${items.length} trending health/food searches, ${rising.length} rising searches for ${themes.join(' + ')}.`);
  fs.mkdirSync(path.dirname(TRENDS_FILE), { recursive: true });
  fs.writeFileSync(TRENDS_FILE, JSON.stringify({ date: today(), themes, rising, items }, null, 1));
  return [...rising, ...items];
}

async function rssTrends() {
  const xml = await get('https://trends.google.com/trending/rss?geo=US');
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
    const it = m[1], g = t => strip((it.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1]);
    const news = [...it.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].map(n => ({
      title: strip((n[1].match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/) || [])[1]),
      url: strip((n[1].match(/<ht:news_item_url>([\s\S]*?)<\/ht:news_item_url>/) || [])[1]),
      source: strip((n[1].match(/<ht:news_item_source>([\s\S]*?)<\/ht:news_item_source>/) || [])[1]),
    })).filter(n => n.url);
    return { query: g('title'), volume: parseInt(g('ht:approx_traffic').replace(/\D/g, '')) || 0, increase: 0, related: [], category: 'Daily trends', news };
  }).filter(t => t.query);
}

async function trendCandidates() {
  const recent = new Set((state.trends || []).filter(t => Date.now() - new Date(t.d) < 30 * 864e5).map(t => norm(t.q).trim()));
  const all = [...await serpTrends(), ...await rssTrends()];
  const seen = new Set();
  return all.filter(t => {
    const k = norm(t.query).trim();
    if (!k || seen.has(k) || recent.has(k) || already(t.query) || personalQuery(t.query)) return false;
    seen.add(k); return true;
  }).slice(0, 70);
}

// Recent research/news that mentions the trend (context + citable source).
async function trendNews(trend) {
  const q = words(`${trend.query} ${trend.related.join(' ')}`);
  const out = [];
  for (const s of config.trendSources) {
    const xml = await get(s.url);
    for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
      const it = m[0], g = t => strip((it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1]);
      const title = g('title'), link = g('link') || g('guid');
      const hits = [...words(`${title} ${g('description')}`)].filter(w => q.has(w)).length;
      if (link && hits >= Math.min(2, q.size)) out.push({ title, url: link, source: s.name, hits });
    }
  }
  return out.sort((a, b) => b.hits - a.hits).slice(0, 2);
}

// ---------------- main ----------------
async function plan(tries = 0) {
  const cands = await trendCandidates();
  console.log(`${cands.length} trending search(es) to evaluate.`);
  if (!cands.length) return null;
  if (NOKEY) { cands.slice(0, 15).forEach(c => console.log(`  · ${c.query} (${c.category}, ~${c.volume} searches)`)); const c = cands[0]; return { trend: c, category: 'nourish', format: 'explainer', topic: c.query, keyword: c.query, angle: '(dry run)', pubmedQuery: [...words(c.query)].join(' AND '), medlineTerm: c.query }; }
  const r = parseJson(await ai(SYSTEM_PLAN, `These searches are trending on Google in the US right now:
${cands.map((c, i) => `[${i}] "${c.query}" — ${c.category}${c.volume ? `, ~${c.volume}+ searches` : ''}${c.rise ? `, rising ${c.rise}` : c.increase ? `, +${c.increase}%` : ''}${c.related.length ? `; related: ${c.related.join(', ')}` : ''}${c.news.length ? `; news: ${c.news.map(n => n.title).join(' | ')}` : ''}`).join('\n')}

Already published on the site (do NOT pick a search about the same subject as any of these, even if worded differently, plural/singular, or a variation of the same dish, exercise or habit):
${posts.slice(-60).map(p => `- ${p.title} (keyword: ${p.keyword || p.trend?.query || ''})`).join('\n') || '- (nothing yet)'}

Pick the ONE trending search that best fits our wellness publication and lets us write something genuinely useful and responsible in one of our categories:
${CAT_LIST}
Searches marked "rising" are growing fast on Google Trends around wellness themes and usually fit best; product or brand searches are fine if the article explains the science behind the trend (no sales pitch).
Good fits: food and nutrition questions, drinks, exercise and fitness trends, sleep, stress, mental wellbeing, habits, viral wellness trends.
Do NOT pick: anything about a real person (a celebrity, influencer, creator or coach: their age, body, health, relationships, money, routine or diet), specific diseases or outbreaks, drugs or medications, surgery, deaths, crime, politics, product recalls, sports results, anything where the honest article would be medical advice. If none fits, use -1.
First work out what people typing this search really want. If the query is the name of a specific product, book, app, brand or program, the article must be about that exact thing, not a generic version of it.
JSON: {"index": n, "why": "one sentence", "subject": "person" if the search is about a real person, "product" if it names a specific product/book/app/brand/program, else "topic", "searchIntent": "one sentence: what the searcher wants to find out", "category": "slug", "format": "guide" if people want a how-to/answer, else "explainer", "keyword": "the main search keyword, based on the trending query", "angle": "what the article must answer: why it is trending, what the science says, practical takeaways", "pubmedQuery": "PubMed search for reviews (plain terms joined with AND)", "medlineTerm": "1-3 word MedlinePlus health topic"}`, { temperature: 0.3 }));
  const c = cands[r.index];
  if (!c || !CATS.includes(r.category)) { console.log(`No trending search fits the site right now${r.why ? `: ${r.why}` : ''}.`); return null; }
  if (r.subject === 'person' || personalQuery(r.keyword)) {
    console.log(`Editorial lock: "${c.query}" is about a real person; skipping it.`);
    state.trends = [...(state.trends || []), { q: c.query, d: today() }].slice(-300);
    return tries < 3 ? plan(tries + 1) : null;
  }
  const dup = sameAs(c.query) || sameAs(r.keyword || '');
  if (dup) {
    console.log(`"${c.query}" repeats the subject of "${dup.title}"; skipping it.`);
    state.trends = [...(state.trends || []), { q: c.query, d: today() }].slice(-300);
    return tries < 3 ? plan(tries + 1) : null;
  }
  console.log(`Chosen trend: "${c.query}" — ${r.why}`);
  return { trend: c, category: r.category, format: r.format === 'guide' ? 'guide' : 'explainer', topic: c.query, keyword: r.keyword, angle: r.angle, subject: r.subject || 'topic', searchIntent: r.searchIntent || '', pubmedQuery: r.pubmedQuery, medlineTerm: r.medlineTerm };
}

// ---------------- SEO check ----------------
const hasKw = (text, kw) => { const t = norm(text); return [...words(kw)].every(w => t.includes(w)); };
const firstPara = body => (body.split(/\n\s*\n/).find(x => x.trim() && !/^#/.test(x.trim())) || '');
function seoProblems(a) {
  const pr = [];
  if (!hasKw(a.title, a.keyword)) pr.push(`the H1 title must contain the main keyword "${a.keyword}"`);
  if (a.title.length > 70) pr.push(`the H1 title has ${a.title.length} characters (max 70)`);
  if (!a.seoTitle || a.seoTitle.length > 60 || !hasKw(a.seoTitle, a.keyword)) pr.push(`seoTitle must contain the main keyword and have at most 60 characters (now ${(a.seoTitle || '').length})`);
  if (!a.description || a.description.length < 120 || a.description.length > 160 || !hasKw(a.description, a.keyword)) pr.push(`description must contain the main keyword and have 120-160 characters (now ${(a.description || '').length})`);
  if (!hasKw(firstPara(a.body), a.keyword)) pr.push('the first paragraph must contain the main keyword naturally');
  if (!a.body.split('\n').some(l => /^##\s/.test(l) && [...words(a.keyword)].some(w => norm(l).includes(w)))) pr.push('at least one H2 should mention the main topic/keyword');
  return pr;
}
async function seoCheck(a) {
  for (let t = 1; t <= 2; t++) {
    const pr = seoProblems(a);
    if (!pr.length) { console.log('SEO check: OK'); return; }
    console.log(`SEO check (${t}): fixing — ${pr.join('; ')}`);
    try {
      const f = parseJson(await ai(SYSTEM_PLAN, `Fix the SEO of this article without changing its meaning or voice. Problems: ${pr.join('; ')}.
Main keyword: "${a.keyword}"
Current title: ${a.title}
Current seoTitle: ${a.seoTitle}
Current description: ${a.description}
Current first paragraph: ${firstPara(a.body)}
Current H2 headings: ${a.body.split('\n').filter(l => /^##\s/.test(l)).join(' | ')}
JSON: {"title": "...", "seoTitle": "...", "description": "...", "firstParagraph": "...", "h2Rename": {"old H2 text": "new H2 text"}}`, { temperature: 0.3 }));
      if (f.title) a.title = f.title;
      if (f.seoTitle) a.seoTitle = f.seoTitle;
      if (f.description) a.description = f.description;
      if (f.firstParagraph) a.body = a.body.replace(firstPara(a.body), f.firstParagraph);
      for (const [o, n] of Object.entries(f.h2Rename || {})) a.body = a.body.replace(o.replace(/^#+\s*/, ''), n.replace(/^#+\s*/, ''));
    } catch (e) { console.warn(`SEO fix failed: ${e.message}`); break; }
  }
  // Last resort, never publish an over-long title tag.
  if (a.seoTitle && a.seoTitle.length > 60) a.seoTitle = a.seoTitle.slice(0, 60).replace(/\s+\S*$/, '');
  const left = seoProblems(a);
  if (left.length) console.warn(`SEO check: still ${left.length} minor issue(s): ${left.join('; ')}`);
}

async function main() {
  let p, ev = [];
  for (let tent = 1; tent <= 3; tent++) {
  p = await plan();
  if (!p) { console.log('Nothing published this time (only trending topics are allowed).'); return; }
  console.log(`Topic [${p.category}/${p.format}]: ${p.topic}\n  angle: ${p.angle}\n  pubmed: ${p.pubmedQuery}`);

  ev = [];
  const topicWords = words(`${p.topic} ${p.keyword} ${p.medlineTerm || ''} ${p.pubmedQuery || ''}`.replace(/\b(AND|OR|NOT)\b/g, ' '));
  const relevant = e => [...words(e.title)].some(w => topicWords.has(w));
  const news = [...p.trend.news.slice(0, 2), ...await trendNews(p.trend)];
  for (const n of news.slice(0, 3)) {
    const a = await articleText(n.url);
    if (a.text.length > 400) ev.push({ title: n.title, url: n.url, publisher: n.source, text: `${a.text.slice(0, 3500)}${a.ref ? `\nJournal reference: ${a.ref}` : ''}` });
  }
  ev.push(...(await medline(p.medlineTerm || p.keyword)).filter(relevant));
  ev.push(...(await pubmed(p.pubmedQuery || p.keyword, 6)).filter(relevant).slice(0, 4));
  console.log(`Evidence: ${ev.length} item(s).`);
  ev.forEach(e => console.log(`  - ${e.title.slice(0, 90)} (${e.url})`));
  if (ev.filter(e => /medlineplus|pubmed/.test(e.url)).length < 1 || ev.length < 2) {
    state.trends = [...(state.trends || []), { q: p.trend.query, d: today() }].slice(-300);
    if (!DRY) fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
    console.warn('Not enough reliable evidence for this trend; trying the next one.');
    if (DRY) return;
    continue;
  }
  break;
  }
  if (ev.length < 2) { console.log('No trending topic had enough reliable evidence; nothing published.'); return; }
  if (DRY) return;

  const raw = await ai(SYSTEM_WRITE, `This article answers a search that is TRENDING on Google in the US right now: "${p.trend.query}"${p.trend.related.length ? ` (related searches: ${p.trend.related.join(', ')})` : ''}.
Format: ${p.format === 'guide' ? 'GUIDE — answer the question people are searching, thoroughly and practically' : 'EXPLAINER — why people are talking about it, what the science actually says (and does not say), and what readers can do'}.
Make the article useful beyond the news cycle (evergreen value), while opening with why it is in the spotlight now.
Main keyword: ${p.keyword}
Angle: ${p.angle}${p.searchIntent ? `\nWhat the searcher wants: ${p.searchIntent}` : ''}${p.subject === 'product' ? '\nThis search names a specific product. Say in the first paragraph what it is, do not treat it as a generic term, and do not guess its ingredients, price or features: if the evidence does not cover them, tell readers to check the label or the official site. Do not imply that studies tested this product unless they did.' : ''}
Do not write about the age, body, relationships, money or private life of any real person.
Category: ${p.category}
Length: 1100-1500 words.

EVIDENCE (cite only these):
${evidenceBlock(ev)}

RELATED ARTICLES on our site (for internal links):
${relatedBlock(p.category)}`, { temperature: 0.6 });
  const a = parseJson(raw);
  if (!a.title || !a.body || a.body.split(/\s+/).length < 600) throw new Error('The AI returned an incomplete article.');
  a.keyword = (a.keyword || p.keyword || p.trend.query).trim();
  await seoCheck(a);
  const personal = personalText(a);
  if (personal) {
    console.warn(`Editorial lock: the article mentions someone's private life ("${personal}"); nothing published.`);
    state.trends = [...(state.trends || []), { q: p.trend.query, d: today() }].slice(-300);
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
    return;
  }

  const okUrls = new Set(ev.map(e => e.url)), okSlugs = new Set(posts.map(x => `/${x.slug}/`));
  const body = a.body.replace(/^#\s+.*\n+/, '').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => (okUrls.has(u) || okSlugs.has(u) ? m : t));
  const idx = [...new Set((a.sources || []).map(Number).filter(i => ev[i]))];
  const sources = (idx.length ? idx : ev.map((_, i) => i)).map(i => ({ title: ev[i].title, url: ev[i].url, publisher: ev[i].publisher }));

  // Short URL focused on the keyword (the trending search).
  let slug = slugify(a.keyword).slice(0, 60).replace(/-+$/, '') || slugify(a.title);
  if (posts.some(x => x.slug === slug)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  const ph = await photo(a.photoQuery || p.keyword, slug);
  if (ph && a.imageAlt) ph.alt = String(a.imageAlt).slice(0, 140);
  const data = {
    title: a.title, seoTitle: a.seoTitle || '', slug, date: nowIso(), category: p.category, type: p.format,
    description: a.description, keyword: a.keyword || p.keyword, keywords: a.keywords || [], takeaways: a.takeaways || [],
    faq: (a.faq || []).filter(f => f.q && f.a), sources, tags: a.tags || [], ...(ph ? { photo: ph } : {}),
    trend: { query: p.trend.query, volume: p.trend.volume, source: p.trend.category === 'Daily trends' ? 'Google Trends daily RSS' : `Google Trends — ${p.trend.category}`, ...(p.trend.rise ? { rise: p.trend.rise } : {}), date: today() },
  };
  fs.mkdirSync(POSTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(POSTS_DIR, `${data.date.slice(0, 10)}-${slug.slice(0, 40).replace(/-+$/, '')}.md`), serializeFrontmatter(data, body));
  state.trends = [...(state.trends || []), { q: p.trend.query, d: today() }].slice(-300);
  state.topics.push(a.title);
  state.topics = state.topics.slice(-1000); state.photos = state.photos.slice(-2000);
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
  console.log(`Published: ${a.title} (${body.split(/\s+/).length} words, ${sources.length} sources${ph ? ', photo by ' + ph.by : ''})`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
