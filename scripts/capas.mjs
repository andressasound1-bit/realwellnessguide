// Cria a imagem de capa (1200x675) de cada artigo que ainda não tem uma, em content/capas/<slug>.png.
// Usa o Chrome/Edge em modo invisível para "fotografar" um cartão HTML.
// Uso: node scripts/capas.mjs            (cria as que faltam)
//      node scripts/capas.mjs --todas    (refaz todas)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, config, esc, readPosts } from './lib.mjs';

const W = 1200, H = 675;
const DIR = path.join(ROOT, 'content', 'capas');
const TODAS = process.argv.includes('--todas');
const C = { de: '#7fa688', para: '#3f5f49', destaque: '#efe8dc', ...(config.capa || {}) };
const catName = s => (config.categories || []).find(c => c.slug === s)?.name || s;

function navegador() {
  const cands = [process.env.CHROME,
    'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  for (const c of cands) {
    if (c.includes('/') ? fs.existsSync(c) : spawnSync('which', [c]).status === 0) return c;
  }
  throw new Error('Chrome não encontrado (defina a variável CHROME).');
}

const logo = `data:image/svg+xml;base64,${fs.readFileSync(path.join(ROOT, 'assets', 'logo.svg')).toString('base64')}`;
const nome = esc(config.siteName).split(' ');
const marca = nome.length > 1 ? `${nome.slice(0, -1).join(' ')} <em>${nome.at(-1)}</em>` : nome[0];

function html(p) {
  const t = p.title.length;
  const fs_ = t <= 50 ? 84 : t <= 70 ? 72 : t <= 90 ? 62 : 54;
  const cat = catName(p.category || '');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@600;800&display=block" rel="stylesheet">
<style>
*{margin:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{font-family:Inter,"Segoe UI",Roboto,"Noto Sans","DejaVu Sans",Arial,sans-serif;color:#fff;
 background:radial-gradient(circle at 88% 8%, ${C.de} 0, transparent 46%),linear-gradient(135deg, ${C.de} 0%, ${C.para} 78%);
 position:relative;padding:64px 72px 150px;display:flex;flex-direction:column;align-items:flex-start}
.anel{position:absolute;right:-150px;bottom:-210px;width:560px;height:560px;border-radius:50%;border:80px solid ${C.destaque};opacity:.16}
.ponto{position:absolute;right:86px;top:78px;width:22px;height:22px;border-radius:50%;background:${C.destaque}}
.cat{position:relative;z-index:1;display:inline-block;font-size:24px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;background:${C.destaque};color:#1f1300;padding:10px 20px;border-radius:999px}
h1{position:relative;z-index:1;font-size:${fs_}px;line-height:1.1;font-weight:800;letter-spacing:-.02em;margin:auto 0;padding-top:20px;max-width:1030px;
 display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;text-wrap:balance}
.rodape{position:absolute;z-index:1;left:72px;bottom:56px;display:flex;align-items:center;gap:18px}
.rodape img{width:64px;height:64px;border-radius:16px;box-shadow:0 6px 18px rgba(0,0,0,.25)}
.rodape b{font-size:34px;font-weight:800;letter-spacing:-.01em}
.rodape b em{font-style:normal;color:${C.destaque}}
</style></head><body><div class="anel"></div><div class="ponto"></div>
${cat ? `<span class="cat">${esc(cat)}</span>` : ''}
<h1>${esc(p.title)}</h1>
<div class="rodape"><img src="${logo}" alt=""><b>${marca}</b></div>
</body></html>`;
}

const posts = readPosts().filter(p => !fs.existsSync(path.join(ROOT, 'content', 'fotos', `${p.slug}.jpg`)) && (TODAS || !fs.existsSync(path.join(DIR, `${p.slug}.png`))));
if (!posts.length) { console.log('Todas as capas já existem.'); process.exit(0); }
const exe = navegador();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'capas-'));
fs.mkdirSync(DIR, { recursive: true });
let ok = 0;
for (const p of posts) {
  fs.writeFileSync(path.join(tmp, 'capa.html'), html(p));
  fs.rmSync(path.join(tmp, 'capa.png'), { force: true });
  for (const modo of ['--headless=new', '--headless']) {
    spawnSync(exe, [modo, `--user-data-dir=${path.join(tmp, 'perfil')}`, '--no-first-run', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
      `--window-size=${W},${H}`, '--virtual-time-budget=8000', `--screenshot=${path.join(tmp, 'capa.png')}`, pathToFileURL(path.join(tmp, 'capa.html')).href],
    { cwd: tmp, timeout: 90000, stdio: 'ignore' });
    if (fs.existsSync(path.join(tmp, 'capa.png'))) break;
  }
  const png = path.join(tmp, 'capa.png');
  if (fs.existsSync(png) && fs.statSync(png).size > 5000) {
    fs.copyFileSync(png, path.join(DIR, `${p.slug}.png`)); ok++;
    console.log(`Capa criada: content/capas/${p.slug}.png`);
  } else console.warn(`Não foi possível criar a capa de ${p.slug}.`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${ok} de ${posts.length} capa(s) criada(s).`);
