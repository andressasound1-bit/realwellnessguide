// Builds the static site into dist/.
// PREVIEW_ADS=1 node scripts/build.mjs  -> shows placeholder boxes where ads will go
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, esc, markdown, readPosts, parseFrontmatter } from './lib.mjs';

const DIST = path.join(ROOT, 'dist');
const site = new URL(config.siteUrl.replace(/\/?$/, '/'));
const BASE = site.pathname.replace(/\/$/, '');
const url = p => `${BASE}${p}`;
const abs = p => `${site.origin}${BASE}${p}`;
const PREVIEW_ADS = process.env.PREVIEW_ADS === '1';
const CATS = config.categories;
const catBySlug = Object.fromEntries(CATS.map(c => [c.slug, c]));
const fmtDate = d => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d));
const readingTime = md => Math.max(2, Math.round(md.split(/\s+/).length / 230));
const fill = s => String(s).replaceAll('{{siteName}}', config.siteName).replaceAll('{{contactEmail}}', config.contactEmail).replaceAll('{{siteUrl}}', abs('/')).replaceAll('{{domain}}', site.hostname);

function write(rel, content) {
  const file = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// ---------- content ----------
const posts = readPosts().filter(p => catBySlug[p.category]);
const postUrl = p => `/${p.slug}/`;
const catUrl = c => `/${c.slug || c}/`;
const isGuide = p => p.type === 'guide';
const foto = p => fs.existsSync(path.join(ROOT, 'content', 'fotos', `${p.slug}.jpg`)) ? `/fotos/${p.slug}.jpg` : null;
const capa = p => fs.existsSync(path.join(ROOT, 'content', 'capas', `${p.slug}.png`)) ? `/capas/${p.slug}.png` : null;
const imagem = p => foto(p) || capa(p);

const PAGE_ORDER = ['about', 'editorial-policy', 'contact', 'privacy-policy', 'terms-of-use', 'disclaimer', 'affiliate-disclosure'];
const PAGES = fs.readdirSync(path.join(ROOT, 'content', 'pages')).filter(f => f.endsWith('.md')).map(f => {
  const { data } = parseFrontmatter(fs.readFileSync(path.join(ROOT, 'content', 'pages', f), 'utf8'));
  return { slug: f.replace(/\.md$/, ''), menu: data.menu || data.title };
}).sort((a, b) => (PAGE_ORDER.indexOf(a.slug) + 1 || 99) - (PAGE_ORDER.indexOf(b.slug) + 1 || 99));

// ---------- ads (space is reserved so the page doesn't jump) ----------
function ad(pos) {
  const slot = config.adSlots?.[pos];
  if (PREVIEW_ADS) return `<div class="ad ad-${pos}"><span class="ad-label">Advertisement</span><div class="ad-fake">Ad · ${pos}</div></div>`;
  if (!config.adsenseClient || !slot) return '';
  return `<div class="ad ad-${pos}"><span class="ad-label">Advertisement</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(config.adsenseClient)}" data-ad-slot="${esc(slot)}" data-ad-format="${pos === 'sidebar' ? 'vertical' : 'auto'}" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>`;
}

const ICON = {
  move: '<path d="M13 4a1.5 1.5 0 1 0 0-.01M7 21l3-6 2.5 2V21M10 15l1-5 4 2 2 3M11 10L8 11l-1 3"/>',
  mind: '<path d="M12 3a6 6 0 0 0-6 6c0 2 1 3.2 2 4.2V17h8v-3.8c1-1 2-2.2 2-4.2a6 6 0 0 0-6-6zM9 21h6"/>',
  habits: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/>',
  nourish: '<path d="M5 21c0-9 6-15 15-16-1 9-7 15-16 16zM5 21l8-8"/>',
  progress: '<path d="M4 20h16M6 16l4-5 3 3 5-7"/><path d="M15 7h3v3"/>',
  leaf: '<path d="M5 21c0-9 6-15 15-16-1 9-7 15-16 16zM5 21l8-8"/>',
  check: '<path d="M5 12l5 5 9-11"/>',
};
const icon = (n, s = 20) => `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;

const publisher = { '@type': 'Organization', name: config.siteName, url: abs('/'), logo: { '@type': 'ImageObject', url: abs('/logo.png'), width: 512, height: 512 } };
const logoHtml = cls => `<a class="logo ${cls || ''}" href="${url('/')}" aria-label="${esc(config.siteName)} home"><img src="${url('/logo.svg')}" width="38" height="38" alt=""><span>Real <em>Wellness</em> Guide</span></a>`;

function layout({ title, description, canonical, body, jsonld = [], ogType = 'website', robots = 'index,follow,max-image-preview:large', extraHead = '', current = '', image = null }) {
  const fullTitle = title.includes(config.siteName) ? title : `${title} | ${config.siteName}`;
  const img = image || { src: '/og-image.png', w: 1200, h: 630 };
  const nav = [...CATS.map(c => [catUrl(c), c.name, c.slug]), ['/guides/', 'Guides', 'guides']];
  return `<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${robots}">
<meta name="theme-color" content="#faf8f4">
${config.googleVerification ? `<meta name="google-site-verification" content="${esc(config.googleVerification)}">\n` : ''}${config.impactVerification ? `<meta name='impact-site-verification' value='${esc(config.impactVerification)}'>\n` : ''}<link rel="canonical" href="${abs(canonical)}">
<meta property="og:locale" content="en_US">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${abs(canonical)}">
<meta property="og:image" content="${abs(img.src)}">
<meta property="og:image:width" content="${img.w}">
<meta property="og:image:height" content="${img.h}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${url('/favicon.ico')}" sizes="48x48">
<link rel="icon" href="${url('/favicon.svg')}" type="image/svg+xml">
<link rel="icon" href="${url('/icon-192.png')}" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${url('/apple-touch-icon.png')}">
<link rel="alternate" type="application/rss+xml" title="${esc(config.siteName)}" href="${url('/rss.xml')}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600&display=swap">
<link rel="stylesheet" href="${url('/style.css')}">
${config.adsenseClient ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(config.adsenseClient)}" crossorigin="anonymous"></script>\n` : ''}${extraHead}${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...j })}</script>`).join('\n')}
</head>
<body>
<header class="site-header"><div class="wrap header-row">${logoHtml()}<p class="header-tag">${esc(config.tagline)}</p></div>
<nav class="nav" aria-label="Main"><div class="wrap">${nav.map(([h, n, k]) => `<a href="${url(h)}"${current === k ? ' aria-current="page"' : ''}>${esc(n)}</a>`).join('')}</div></nav>
</header>
${ad('top')}
<main class="wrap">${body}</main>
<footer class="site-footer"><div class="wrap footer-grid">
<div>${logoHtml('logo-light')}<p class="footer-claim">Real wellness isn't about becoming a perfect version of yourself. It's about building a life that feels better, one intentional choice at a time.</p></div>
<div><h2>Explore</h2>${CATS.map(c => `<a href="${url(catUrl(c))}">${esc(c.name)}</a>`).join('')}<a href="${url('/guides/')}">Guides</a></div>
<div><h2>About</h2>${PAGES.map(p => `<a href="${url(`/${p.slug}/`)}">${esc(p.menu)}</a>`).join('')}</div>
</div>
<div class="wrap footer-bottom"><p>The content on ${esc(config.siteName)} is for informational purposes only and is not a substitute for professional medical advice, diagnosis or treatment. Always consult a qualified healthcare provider with questions about your health.</p><p>© ${new Date().getFullYear()} ${esc(config.siteName)}</p></div>
</footer>
<div class="cookie" id="cookie" hidden><p>We use cookies to show ads and understand how the site is used. Learn more in our <a href="${url('/privacy-policy/')}">Privacy Policy</a>.</p><button type="button" onclick="localStorage.setItem('cookies-ok','1');this.parentNode.hidden=true">Got it</button></div>
<script>if(!localStorage.getItem('cookies-ok'))document.getElementById('cookie').hidden=false</script>
</body>
</html>`;
}

const crumbsHtml = cs => `<nav class="crumbs" aria-label="Breadcrumb">${cs.map((c, i) => i < cs.length - 1 ? `<a href="${url(c.path)}">${esc(c.name)}</a>` : `<span>${esc(c.name)}</span>`).join('<span class="sep">/</span>')}</nav>`;
const crumbsLd = cs => ({ '@type': 'BreadcrumbList', itemListElement: cs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: abs(c.path) })) });
const chip = c => `<a class="chip" style="--c:${c.color}" href="${url(catUrl(c))}">${esc(c.name)}</a>`;

function card(p, big = false) {
  const c = catBySlug[p.category], im = imagem(p);
  return `<article class="card${big ? ' card-big' : ''}" style="--c:${c.color}">
${im ? `<a class="card-img" href="${url(postUrl(p))}" tabindex="-1" aria-hidden="true"><img src="${url(im)}" width="1200" height="${foto(p) ? 627 : 675}" alt="" loading="${big ? 'eager' : 'lazy'}" decoding="async"></a>` : ''}
<div class="card-body">${chip(c)}${isGuide(p) ? '<span class="tag-guide">Guide</span>' : ''}
<h3><a href="${url(postUrl(p))}">${esc(p.title)}</a></h3>
${big ? `<p>${esc(p.description)}</p>` : ''}
<p class="card-meta">${readingTime(p.body)} min read</p></div>
</article>`;
}
const grid = (items, cls = '') => `<div class="grid ${cls}">${items.map(p => card(p)).join('')}</div>`;

// ---------- home ----------
function home() {
  const latest = posts.slice(0, 7);
  const guides = posts.filter(isGuide).sort((a, b) => (b.trend?.volume || 0) - (a.trend?.volume || 0)).slice(0, 6);
  const body = `<section class="hero">
<div class="hero-text"><p class="eyebrow">${icon('leaf', 16)} Evidence-based wellness for real life</p>
<h1>Build habits that actually fit your life.</h1>
<p class="hero-sub">Real wellness isn't about becoming a perfect version of yourself. It's about building a life that feels better, one intentional choice at a time.</p>
<div class="hero-ctas"><a class="btn" href="${url('/guides/')}">Start with the guides</a><a class="btn btn-ghost" href="#latest">Read the latest</a></div></div>
<div class="hero-pillars">${CATS.map(c => `<a class="pillar" style="--c:${c.color}" href="${url(catUrl(c))}"><span class="pillar-ico">${icon(c.slug, 22)}</span><span><strong>${esc(c.name)}</strong><small>${esc(c.short)}</small></span></a>`).join('')}</div>
</section>
${latest.length ? `<section id="latest"><h2 class="section-title">Latest</h2><div class="latest">${card(latest[0], true)}<div class="latest-list">${latest.slice(1, 5).map(p => card(p)).join('')}</div></div></section>` : '<div class="empty"><p>Our first articles are on the way.</p></div>'}
${ad('list')}
${guides.length ? `<section><h2 class="section-title">Popular guides</h2>${grid(guides)}</section>` : ''}
${CATS.map(c => { const items = posts.filter(p => p.category === c.slug).slice(0, 3); return items.length ? `<section class="cat-row"><div class="cat-row-head"><h2 class="section-title" style="--c:${c.color}">${esc(c.name)}</h2><a href="${url(catUrl(c))}">See all →</a></div>${grid(items)}</section>` : ''; }).join('')}
<section class="manifesto"><p class="eyebrow">Our approach</p><div class="manifesto-grid">
<div><strong>Science, explained</strong><p>Every article is grounded in research and reputable health sources, and we link to them.</p></div>
<div><strong>No guilt, no hype</strong><p>No miracle promises or 7-day transformations. Consistency matters more than perfection.</p></div>
<div><strong>Built for real life</strong><p>Small, practical actions you can start today, even on a busy, imperfect week.</p></div></div></section>`;
  write('index.html', layout({
    title: `${config.siteName}: Small Changes, Real Progress`, description: config.description, canonical: '/', body,
    jsonld: [{ '@type': 'WebSite', name: config.siteName, url: abs('/'), inLanguage: 'en-US', publisher }, publisher],
  }));
}

// ---------- lists ----------
function listPage({ heading, intro, items, basePath, title, description, crumbs, current, color }) {
  const per = config.postsPerPage, pages = Math.max(1, Math.ceil(items.length / per));
  for (let n = 1; n <= pages; n++) {
    const slice = items.slice((n - 1) * per, n * per);
    const canonical = n === 1 ? basePath : `${basePath}page/${n}/`;
    const pager = pages > 1 ? `<nav class="pager">${n > 1 ? `<a href="${url(n === 2 ? basePath : `${basePath}page/${n - 1}/`)}">← Newer</a>` : '<span></span>'}<span>Page ${n} of ${pages}</span>${n < pages ? `<a href="${url(`${basePath}page/${n + 1}/`)}">Older →</a>` : '<span></span>'}</nav>` : '';
    const body = `${crumbsHtml(crumbs)}<header class="page-head" style="--c:${color || 'var(--sage)'}"><h1>${esc(heading)}</h1><p>${esc(intro)}</p></header>
${slice.length ? grid(slice) : '<div class="empty"><p>New articles are coming soon.</p></div>'}${n === 1 ? ad('list') : ''}${pager}`;
    write(path.join(canonical, 'index.html'), layout({ title: n > 1 ? `${title} – Page ${n}` : title, description, canonical, body, current, robots: items.length ? undefined : 'noindex,follow', jsonld: [crumbsLd(crumbs)] }));
  }
}

// ---------- article ----------
function related(p) {
  const same = posts.filter(o => o !== p && o.category === p.category);
  const other = posts.filter(o => o !== p && o.category !== p.category);
  return [...same, ...other].slice(0, 3);
}
function affiliateBox(p) {
  const items = (config.affiliates || []).filter(a => a.url && (!a.categories?.length || a.categories.includes(p.category)) &&
    (!a.keywords?.length || a.keywords.some(k => `${p.title} ${p.keyword} ${(p.tags || []).join(' ')}`.toLowerCase().includes(k.toLowerCase())))).slice(0, 3);
  if (!items.length) return '';
  return `<aside class="recs"><p class="eyebrow">Tools we like</p><div class="recs-grid">${items.map(a => `<div class="rec"><strong>${esc(a.name)}</strong><p>${esc(a.description || '')}</p><a href="${esc(a.url)}" target="_blank" rel="sponsored noopener">${esc(a.cta || 'Check it out')} →</a></div>`).join('')}</div><p class="recs-note">We may earn a commission if you buy through these links, at no extra cost to you. <a href="${url('/affiliate-disclosure/')}">Learn more</a>.</p></aside>`;
}
function postPage(p) {
  const c = catBySlug[p.category];
  const crumbs = [{ name: 'Home', path: '/' }, { name: c.name, path: catUrl(c) }, { name: p.title, path: postUrl(p) }];
  let html = markdown(p.body, BASE);
  const toc = [...html.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)];
  const tocHtml = toc.length >= 3 ? `<nav class="toc" aria-label="In this article"><strong>In this article</strong><ol>${toc.map(m => `<li><a href="#${m[1]}">${m[2]}</a></li>`).join('')}</ol></nav>` : '';
  let n = 0;
  html = html.replace(/<\/p>/g, m => (++n === 4 ? `</p>\n${ad('inArticle')}` : m));
  const faq = (p.faq || []).filter(f => f.q && f.a);
  const fontes = (p.sources || []).filter(s => s.url);
  const im = foto(p), cp = capa(p);
  const shareU = encodeURIComponent(abs(postUrl(p))), shareT = encodeURIComponent(p.title);
  const share = `<div class="share"><span>Share</span><a href="https://www.facebook.com/sharer/sharer.php?u=${shareU}" target="_blank" rel="noopener">Facebook</a><a href="https://pinterest.com/pin/create/button/?url=${shareU}&description=${shareT}${im || cp ? `&media=${encodeURIComponent(abs(im || cp))}` : ''}" target="_blank" rel="noopener">Pinterest</a><a href="https://x.com/intent/post?url=${shareU}&text=${shareT}" target="_blank" rel="noopener">X</a><a href="mailto:?subject=${shareT}&body=${shareU}">Email</a></div>`;
  const body = `${crumbsHtml(crumbs)}
<article class="post" style="--c:${c.color}">
<header class="post-head">${chip(c)}${isGuide(p) ? '<span class="tag-guide">Guide</span>' : ''}
<h1>${esc(p.title)}</h1>
<p class="dek">${esc(p.description)}</p>
<p class="byline"><span>By the <a href="${url('/about/')}">${esc(config.siteName)} editorial team</a></span><span>${p.updated ? `Updated <time datetime="${p.updated}">${fmtDate(p.updated)}</time>` : `<time datetime="${p.date}">${fmtDate(p.date)}</time>`}</span><span>${readingTime(p.body)} min read</span>${fontes.length ? `<span class="evidence">${icon('check', 14)} ${fontes.length} sources cited</span>` : ''}</p>
</header>
${im ? `<figure class="hero-photo"><img src="${url(im)}" width="1200" height="627" alt="${esc(p.photo?.alt || p.title)}" fetchpriority="high"><figcaption>Photo: <a href="${esc(p.photo?.pageUrl || 'https://pixabay.com')}" target="_blank" rel="noopener nofollow">${esc(p.photo?.by || p.photo?.source || 'Pixabay')}</a> on ${esc(p.photo?.source || 'Pexels')}</figcaption></figure>` : cp ? `<figure class="hero-photo"><img src="${url(cp)}" width="1200" height="675" alt="" fetchpriority="high"></figure>` : ''}
<div class="post-grid"><div class="post-main">
${(p.takeaways || []).length ? `<aside class="takeaways"><strong>Key takeaways</strong><ul>${p.takeaways.map(t => `<li>${esc(t)}</li>`).join('')}</ul></aside>` : ''}
${tocHtml}
<div class="content">${html}</div>
${affiliateBox(p)}
${faq.length ? `<section class="faq"><h2 id="faq">Frequently asked questions</h2>${faq.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>` : ''}
${fontes.length ? `<section class="sources"><h2 id="sources">Sources</h2><ol>${fontes.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.title || s.url)}</a>${s.publisher ? ` <span>${esc(s.publisher)}</span>` : ''}</li>`).join('')}</ol></section>` : ''}
<p class="medical-note"><strong>Note:</strong> This article is for general information only and is not medical advice. If you have a health condition, are pregnant, or take medication, talk to a qualified healthcare professional before making changes. <a href="${url('/disclaimer/')}">Read our disclaimer</a>.</p>
${share}
</div></div>
</article>
${ad('endArticle')}
${related(p).length ? `<section class="related"><h2 class="section-title">Keep reading</h2>${grid(related(p))}</section>` : ''}`;
  const imgMeta = im ? { src: im, w: 1200, h: 627 } : cp ? { src: cp, w: 1200, h: 675 } : null;
  const jsonld = [{
    '@type': isGuide(p) ? 'Article' : 'NewsArticle', headline: p.title.slice(0, 110), description: p.description,
    datePublished: p.date, dateModified: p.updated || p.date, mainEntityOfPage: abs(postUrl(p)), inLanguage: 'en-US',
    image: [abs(imgMeta?.src || '/og-image.png')], articleSection: c.name, keywords: [p.keyword, ...(p.keywords || [])].filter(Boolean).join(', '),
    author: { '@type': 'Organization', name: `${config.siteName} Editorial Team`, url: abs('/about/') }, publisher,
    ...(fontes.length ? { citation: fontes.map(s => s.url) } : {}),
  }, crumbsLd(crumbs)];
  if (faq.length) jsonld.push({ '@type': 'FAQPage', mainEntity: faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  write(path.join(p.slug, 'index.html'), layout({
    title: p.seoTitle || p.title, description: p.description, canonical: postUrl(p), body, jsonld, ogType: 'article', current: c.slug, image: imgMeta,
    extraHead: `<meta property="article:published_time" content="${p.date}">\n<meta property="article:section" content="${esc(c.name)}">\n`,
  }));
}

function staticPages() {
  for (const pg of PAGES) {
    const { data, body } = parseFrontmatter(fs.readFileSync(path.join(ROOT, 'content', 'pages', `${pg.slug}.md`), 'utf8'));
    write(path.join(pg.slug, 'index.html'), layout({
      title: fill(data.title), description: fill(data.description || data.title), canonical: `/${pg.slug}/`,
      body: `<article class="post page"><header class="post-head"><h1>${esc(fill(data.title))}</h1>${data.updated ? `<p class="byline"><span>Last updated ${esc(data.updated)}</span></p>` : ''}</header><div class="content">${markdown(fill(body), BASE)}</div></article>`,
    }));
  }
}

function feeds() {
  const x = s => esc(s).replace(/'/g, '&apos;');
  const urls = [{ loc: '/', lastmod: posts[0]?.date }, { loc: '/guides/', lastmod: posts.find(isGuide)?.date },
    ...CATS.filter(c => posts.some(p => p.category === c.slug)).map(c => ({ loc: catUrl(c), lastmod: posts.find(p => p.category === c.slug).date })),
    ...posts.map(p => ({ loc: postUrl(p), lastmod: p.updated || p.date })), ...PAGES.map(p => ({ loc: `/${p.slug}/` }))];
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${abs(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>`);
  write('rss.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>${x(config.siteName)}</title><link>${abs('/')}</link><description>${x(config.description)}</description><language>en-us</language><atom:link href="${abs('/rss.xml')}" rel="self" type="application/rss+xml"/>\n${posts.slice(0, 30).map(p => `<item><title>${x(p.title)}</title><link>${abs(postUrl(p))}</link><guid>${abs(postUrl(p))}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${x(p.description)}</description>${imagem(p) ? `<media:content url="${abs(imagem(p))}" medium="image"/>` : ''}</item>`).join('\n')}\n</channel></rss>`);
  write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${abs('/sitemap.xml')}\n`);
  if (config.adsenseClient) write('ads.txt', `google.com, ${config.adsenseClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
  if (!site.hostname.endsWith('github.io')) write('CNAME', site.hostname + '\n');
}

// ---------- build ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'assets'))) fs.copyFileSync(path.join(ROOT, 'assets', f), path.join(DIST, f));
for (const d of ['fotos', 'capas']) {
  const src = path.join(ROOT, 'content', d);
  if (!fs.existsSync(src)) continue;
  fs.mkdirSync(path.join(DIST, d), { recursive: true });
  for (const f of fs.readdirSync(src)) fs.copyFileSync(path.join(src, f), path.join(DIST, d, f));
}
home();
for (const c of CATS) listPage({ heading: c.name, intro: c.description, items: posts.filter(p => p.category === c.slug), basePath: catUrl(c), title: `${c.name}: ${c.short}`, description: c.description, crumbs: [{ name: 'Home', path: '/' }, { name: c.name, path: catUrl(c) }], current: c.slug, color: c.color });
listPage({ heading: 'Guides', intro: 'In-depth, evidence-based guides to the foundations of everyday wellness: movement, mind, habits, nutrition and progress.', items: posts.filter(isGuide), basePath: '/guides/', title: 'Wellness Guides: Evidence-Based and Practical', description: 'In-depth, science-based guides on exercise, habits, stress, nutrition and goal setting, written for real life.', crumbs: [{ name: 'Home', path: '/' }, { name: 'Guides', path: '/guides/' }], current: 'guides' });
posts.forEach(postPage);
staticPages();
feeds();
write('404.html', layout({ title: 'Page not found', description: 'Page not found.', canonical: '/404.html', robots: 'noindex', body: `<div class="empty"><h1>Page not found</h1><p><a href="${url('/')}">Back to the homepage</a></p></div>` }));
console.log(`Site built in dist/: ${posts.length} article(s).${PREVIEW_ADS ? ' (ad placeholders on)' : ''}`);
