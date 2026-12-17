// Publica no Pinterest um pin para cada artigo novo do blog.
// Real Wellness Guide: imagem vertical (1000x1500) com foto do Pixabay + frase; o link do pin leva ao ARTIGO do site.
//
//   node scripts/pinterest.mjs            → publica até PIN_MAX (padrão 2) artigos ainda sem pin
//   node scripts/pinterest.mjs --previa   → só gera as imagens (não publica) e mostra onde ficaram
//
// Segredos (GitHub): PINTEREST_APP_ID, PINTEREST_APP_SECRET, PINTEREST_REFRESH_TOKEN, PIXABAY_API_KEY.
// Opcionais: PINTEREST_BOARD_ID (senão usa a pasta com o nome da categoria: Move, Mind...), PINTEREST_SANDBOX=1 (ambiente de teste do Pinterest).
// Sem as chaves do Pinterest, não faz nada e não dá erro. Nunca derruba a publicação do site.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, config, esc, readPosts } from './lib.mjs';

const PREVIA = process.argv.includes('--previa');
const MAX = +(process.env.PIN_MAX || 2);
const W = 1000, H = 1500;
const ESTADO = path.join(ROOT, 'data', 'pinterest.json');
const estado = fs.existsSync(ESTADO) ? JSON.parse(fs.readFileSync(ESTADO, 'utf8')) : { pins: [], fotos: [] };
const salvar = () => fs.writeFileSync(ESTADO, JSON.stringify(estado, null, 2) + '\n');
const C = { fundo: '#faf8f4', tinta: '#23272a', texto: '#5b6266', salvia: '#5f8a6b', escuro: '#3f5f49', suave: '#e8efe8', areia: '#efe8dc' };
const catName = s => (config.categories || []).find(c => c.slug === s)?.name || s;
const site = config.siteUrl.replace(/\/$/, '');
const urlArtigo = p => `${site}/${p.slug}/`;

// ---------- foto vertical do Pixabay ----------
// Fotos de estilo de vida: buscas em inglês (da IA + lista própria) e só aceita foto cujas etiquetas combinem com a busca.
const CURADAS = {
  move: ['woman walking outdoors', 'person stretching morning', 'yoga mat sunlight', 'hiking trail nature'],
  mind: ['woman journaling calm', 'meditation peaceful nature', 'cozy reading tea', 'calm morning window'],
  habits: ['morning routine journal coffee', 'planner desk calm', 'woman drinking water', 'sunrise morning nature'],
  nourish: ['healthy breakfast table', 'meal prep bowls', 'herbal tea cup', 'fresh vegetables kitchen'],
  progress: ['woman hiking sunrise', 'notebook goals desk', 'running path morning', 'mountain summit person'],
};
const GENERICAS_FOTO = new Set(['woman', 'women', 'girl', 'female', 'photo', 'with', 'home', 'beautiful']);
async function fotoPixabay(p, sugeridas = []) {
  if (process.env.PIN_FOTO_TESTE) return { id: 0, por: 'teste', pagina: '', dados: fs.readFileSync(process.env.PIN_FOTO_TESTE).toString('base64') }; // só para testar o visual
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return null;
  // Foto escolhida à mão (PIN_FOTOS = {"slug": idPixabay})
  const escolhida = (() => { try { return JSON.parse(process.env.PIN_FOTOS || '{}')[p.slug]; } catch { return null; } })();
  if (escolhida) {
    try {
      const r = await fetch(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&id=${encodeURIComponent(escolhida)}`, { signal: AbortSignal.timeout(30000) });
      const ph = r.ok ? ((await r.json()).hits || [])[0] : null;
      if (ph) { const img = await fetch(ph.largeImageURL, { signal: AbortSignal.timeout(60000) }); if (img.ok) return { id: ph.id, por: ph.user, pagina: ph.pageURL, busca: 'escolhida', tags: ph.tags, dados: Buffer.from(await img.arrayBuffer()).toString('base64') }; }
    } catch {}
  }
  const buscas = [...sugeridas, ...(CURADAS[p.category] || CURADAS.treino)];
  for (const q of buscas) {
    const chave = q.toLowerCase().split(/\s+/).filter(w => w.length > 3 && !GENERICAS_FOTO.has(w));
    try {
      const r = await fetch(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&lang=en&image_type=photo&orientation=vertical&safesearch=true&min_height=1400&per_page=60&order=popular`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) continue;
      const ok = h => {
        if (estado.fotos.includes(h.id) || h.imageHeight < h.imageWidth * 1.2) return false;
        const t = String(h.tags || '').toLowerCase();
        if (/\b(alcohol|wine|cocktail|bar|beer|whisky|vodka|cigarette|smoking|lingerie|bikini|sexy|erotic|nude)\b/.test(t)) return false;
        if (!/(fitness|workout|exercise|yoga|sport|running|walking|hiking|stretch|meditat|relax|calm|journal|notebook|planner|book|reading|tea|coffee|breakfast|food|healthy|meal|bowl|vegetable|fruit|salad|kitchen|cooking|nature|morning|sunrise|water|wellness|self care|mindful)/.test(t)) return false;
        if (chave.length && !chave.some(w => t.includes(w.replace(/s$/, '')))) return false;
        return true;
      };
      const ph = ((await r.json()).hits || []).find(ok);
      if (!ph) continue;
      const img = await fetch(ph.largeImageURL, { signal: AbortSignal.timeout(60000) });
      if (!img.ok) continue;
      return { id: ph.id, por: ph.user, pagina: ph.pageURL, busca: q, tags: ph.tags, dados: Buffer.from(await img.arrayBuffer()).toString('base64') };
    } catch {}
  }
  return null;
}

// ---------- imagem do pin (HTML "fotografado" pelo Chrome, como as capas) ----------
function navegador() {
  const cands = [process.env.CHROME, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  for (const c of cands) if (c.includes('/') ? fs.existsSync(c) : spawnSync('which', [c]).status === 0) return c;
  throw new Error('Chrome não encontrado (defina a variável CHROME).');
}
const logo = `data:image/svg+xml;base64,${fs.readFileSync(path.join(ROOT, 'assets', 'logo.svg')).toString('base64')}`;

// Frase de capa inspiracional (IA), conferida pelas mesmas regras de conformidade dos artigos. Sem IA, usa o título.
async function chamada(p) {
  const base = { chamada: p.seoTitle && p.seoTitle.length < p.title.length ? p.seoTitle : p.title, gancho: '' };
  if (process.env.PIN_CHAMADA_TESTE) return JSON.parse(process.env.PIN_CHAMADA_TESTE); // só para testar o visual
  if (!process.env.GEMINI_API_KEY) return base;
  try {
    const { askAI, parseJson } = await import('./ia.mjs');
    const conformidade = t => /\b(cure|cures|heal|lose weight|weight loss|burn fat|fat burning|detox|miracle|guarantee|guaranteed|melt|dose|pill|\$\d)/i.test(t) ? ['promessa'] : [];
    const r = parseJson(await askAI(
      'You write Pinterest pin covers for Real Wellness Guide, a calm, science-based wellness site (tagline: "Small changes. Real progress."). Tone: warm, grounded, gently inspiring, never hype. Never promise results (weight loss, cures, fixes), never mention prices, medication or doses. Reply with JSON only.',
      `Article: "${p.title}"\nSummary: ${p.description}\n\nCreate:\n- "chamada": a short inspiring line in English (3 to 7 words) that makes people want to save the pin. Mark ONE highlight word between *asterisks*.\n- "gancho": a subtitle of up to 55 characters saying what the guide helps with.\n- "fotos": 3 short Pixabay searches in English (2 to 4 words) for bright, calm, aesthetic Pinterest-style photos about the topic (e.g. "cozy breakfast table morning").\n\nJSON: {"chamada":"...","gancho":"...","fotos":["...","...","..."]}`,
      { temperature: 0.8 }));
    const ch = String(r?.chamada || '').trim(), g = String(r?.gancho || '').trim();
    const palavras = ch.replace(/\*/g, '').split(/\s+/).length;
    const fotos = (Array.isArray(r?.fotos) ? r.fotos : []).map(String).filter(x => /^[a-z ]{4,40}$/i.test(x)).slice(0, 3);
    if (ch && palavras >= 2 && palavras <= 9 && g.length <= 70 && !conformidade(`${ch} ${g}`).length) return { chamada: ch, gancho: g, fotos };
    return { ...base, fotos };
  } catch (e) { console.warn(`Chamada da IA: ${e.message}`); }
  return base;
}

function html(p, foto, txt) {
  const destaque = s => esc(s).replace(/\*([^*]+)\*/, '<em>$1</em>').replace(/\*/g, '');
  const n = txt.chamada.replace(/\*/g, '').length;
  const fs_ = n > 44 ? 68 : n > 26 ? 80 : 98;
  const sub = txt.gancho || '';
  const imagem = foto ? `<div class="foto" style="background-image:url(data:image/jpeg;base64,${foto.dados})"></div>`
    : `<div class="foto sem"><img src="${logo}" alt=""></div>`;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,500&family=Inter:wght@500;600;700&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
body{width:${W}px;height:${H}px;overflow:hidden;background:${C.fundo};font-family:Inter,"Segoe UI",Arial,sans-serif;color:${C.tinta};position:relative}
.foto{position:absolute;top:0;left:0;right:0;height:980px;background-size:cover;background-position:center}
.foto::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(35,39,42,.22) 0%,rgba(35,39,42,0) 18%,rgba(35,39,42,0) 82%,rgba(35,39,42,.12) 100%)}
.foto.sem{background:radial-gradient(circle at 30% 30%,${C.suave} 0,${C.areia} 55%,#d9cfbf 100%);display:flex;align-items:center;justify-content:center}
.foto.sem img{width:300px;height:300px;opacity:.9}
.cat{position:absolute;top:52px;left:52px;font-size:21px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#fff;background:rgba(63,95,73,.55);backdrop-filter:blur(8px);border:2px solid rgba(255,255,255,.55);padding:12px 24px;border-radius:999px}
.painel{position:absolute;left:0;right:0;bottom:0;height:590px;background:${C.fundo};border-radius:48px 48px 0 0;padding:60px 72px 0;text-align:center}
.brilho{font-size:22px;color:${C.salvia};letter-spacing:.26em;text-transform:uppercase;font-weight:700;margin-bottom:22px}
h1{font-family:Fraunces,Georgia,serif;font-weight:600;font-size:${fs_}px;line-height:1.06;letter-spacing:-.015em}
h1 em{font-style:italic;font-weight:500;color:${C.salvia}}
.sub{margin:22px auto 0;max-width:800px;font-size:28px;line-height:1.38;color:${C.texto};font-weight:500;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rodape{position:absolute;left:72px;right:72px;bottom:56px;display:flex;align-items:center;justify-content:space-between;border-top:2px solid #e6e0d6;padding-top:28px}
.marca{display:flex;align-items:center;gap:14px;font-family:Fraunces,Georgia,serif;font-size:34px;font-weight:600}
.marca img{width:50px;height:50px}
.marca em{font-style:italic;font-weight:500;color:${C.salvia}}
.cta{font-size:25px;font-weight:700;color:#fff;background:${C.escuro};padding:16px 28px;border-radius:999px}
</style></head><body>
${imagem}
<div class="cat">${esc(catName(p.category))}</div>
<div class="painel">
<div class="brilho">small changes · real progress</div>
<h1>${destaque(txt.chamada)}</h1>
${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
<div class="rodape"><div class="marca"><img src="${logo}" alt=""><span>Real Wellness <em>Guide</em></span></div><span class="cta">Read the guide →</span></div>
</div>
</body></html>`;
}

function fotografar(p, foto, txt) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-'));
  fs.writeFileSync(path.join(tmp, 'pin.html'), html(p, foto, txt));
  const exe = navegador(), png = path.join(tmp, 'pin.png');
  for (const modo of ['--headless=new', '--headless']) {
    spawnSync(exe, [modo, `--user-data-dir=${path.join(tmp, 'perfil')}`, '--no-first-run', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
      `--window-size=${W},${H}`, '--virtual-time-budget=10000', `--screenshot=${png}`, pathToFileURL(path.join(tmp, 'pin.html')).href], { cwd: tmp, timeout: 120000, stdio: 'ignore' });
    if (fs.existsSync(png)) break;
  }
  if (!fs.existsSync(png)) throw new Error('não consegui gerar a imagem do pin');
  return { png, tmp };
}

// ---------- API do Pinterest ----------
const API = process.env.PINTEREST_SANDBOX ? 'https://api-sandbox.pinterest.com/v5' : 'https://api.pinterest.com/v5';
async function pinApi(metodo, rota, corpo, token) {
  const r = await fetch(API + rota, { method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(60000) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`Pinterest HTTP ${r.status}: ${txt.slice(0, 300)}`);
  return txt ? JSON.parse(txt) : {};
}
async function tokenPinterest() {
  const { PINTEREST_APP_ID: id, PINTEREST_APP_SECRET: sec, PINTEREST_REFRESH_TOKEN: ref } = process.env;
  const r = await fetch('https://api.pinterest.com/v5/oauth/token', {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${sec}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: ref, scope: 'boards:read,boards:write,pins:read,pins:write' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Pinterest não renovou o acesso (HTTP ${r.status}): ${JSON.stringify(j).slice(0, 200)}`);
  return j.access_token;
}
async function quadro(token, p) {
  if (process.env.PINTEREST_BOARD_ID) return process.env.PINTEREST_BOARD_ID;
  const j = await pinApi('GET', '/boards?page_size=100', null, token);
  const b = (j.items || []).find(b => b.name.toLowerCase() === catName(p.category).toLowerCase()) || (j.items || [])[0];
  if (!b) throw new Error('no board found: create boards Move, Mind, Habits, Nourish, Progress');
  return b.id;
}

function descricao(p, txt) {
  const tags = (p.tags || []).slice(0, 3).map(t => '#' + t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '')).filter(t => t.length > 2);
  return `${txt?.chamada ? txt.chamada.replace(/\*/g, '') + '. ' : ''}${p.description} Read the full guide on ${config.siteName}. ${tags.join(' ')}`.slice(0, 500);
}

// ---------- principal ----------
const temChaves = ['PINTEREST_APP_ID', 'PINTEREST_APP_SECRET', 'PINTEREST_REFRESH_TOKEN'].every(k => process.env[k]);
if (!PREVIA && !temChaves) { console.log('Pinterest: sem chaves, nada a fazer.'); process.exit(0); }

const feitos = new Set(estado.pins.map(x => x.slug));
const agora = Date.now();
const fila = readPosts().filter(p => !feitos.has(p.slug) && new Date(p.date).getTime() <= agora).slice(0, MAX);
if (!fila.length) { console.log('Pinterest: nenhum artigo novo.'); process.exit(0); }

let token, board;
if (!PREVIA) token = await tokenPinterest();

for (const p of fila) {
  // Só fixa artigo que já está no ar (o Pinterest visita o link).
  if (!PREVIA) { const r = await fetch(urlArtigo(p), { method: 'HEAD', signal: AbortSignal.timeout(20000) }).catch(() => null); if (!r?.ok) { console.log(`Ainda não está no ar, fica para a próxima: ${p.slug}`); continue; } }
  const txt = await chamada(p);
  const foto = await fotoPixabay(p, txt.fotos || []);
  const { png, tmp } = fotografar(p, foto, txt);
  if (PREVIA) {
    const dest = path.join(process.env.PIN_PREVIA_DIR || os.tmpdir(), `pin-${p.slug}.png`);
    fs.copyFileSync(png, dest); fs.rmSync(tmp, { recursive: true, force: true });
    // Ficha do pin (para publicar à mão pelo navegador enquanto a API não é liberada)
    fs.writeFileSync(dest.replace(/\.png$/, '.json'), JSON.stringify({ slug: p.slug, titulo: p.title.slice(0, 100), descricao: descricao(p, txt), link: `${urlArtigo(p)}?utm_source=pinterest&utm_medium=social`, alt: (p.photo?.alt || p.title).slice(0, 500), chamada: txt.chamada, gancho: txt.gancho, foto: foto ? { id: foto.id, por: foto.por, pagina: foto.pagina } : null }, null, 2));
    console.log(`Prévia: ${dest} — "${txt.chamada}"${foto ? ` (foto Pixabay de ${foto.por}, busca "${foto.busca}": ${foto.tags})` : ' (sem foto: fundo desenhado)'}`);
    continue;
  }
  try {
    const pin = await pinApi('POST', '/pins', {
      board_id: await quadro(token, p),
      title: p.title.slice(0, 100),
      description: descricao(p, txt),
      link: `${urlArtigo(p)}?utm_source=pinterest&utm_medium=social`,
      alt_text: (p.photo?.alt || p.title).slice(0, 500),
      media_source: { source_type: 'image_base64', content_type: 'image/png', data: fs.readFileSync(png).toString('base64') },
    }, token);
    estado.pins.push({ slug: p.slug, pin: pin.id, data: new Date().toISOString(), foto: foto ? { id: foto.id, por: foto.por, pagina: foto.pagina } : null });
    if (foto) estado.fotos.push(foto.id);
    salvar();
    console.log(`Pin publicado: ${p.title} → ${pin.id}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
