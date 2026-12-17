// Conversa com o Gemini (chave grátis no segredo GEMINI_API_KEY).
// Descobre sozinho quais modelos "flash" a chave pode usar e tenta o próximo se um falhar.
import { config } from './lib.mjs';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const headers = () => ({ 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY });

async function geminiModels() {
  const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: headers() });
  if (!r.ok) return [];
  const ver = n => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  return ((await r.json()).models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''))
    .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|thinking|exp/.test(n))
    .sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || (/preview/.test(a) - /preview/.test(b)) || ver(b) - ver(a));
}

export async function askAI(system, user, { temperature = 0.4 } = {}) {
  if (!process.env.GEMINI_API_KEY) throw new Error('Falta o segredo GEMINI_API_KEY.');
  const preferred = process.env.AI_MODEL || config.ai.geminiModel;
  // O Gemini às vezes fica sobrecarregado (erro 503) ou lento: tenta todos os modelos,
  // espera e repete até 3 vezes antes de desistir.
  const models = [...new Set([preferred, ...(await geminiModels())].filter(Boolean))].slice(0, 8);
  const errors = [];
  const sem = new Set();
  const limite = Date.now() + 25 * 60e3; // no máximo 25 minutos tentando
  for (let rodada = 1; rodada <= 3; rodada++) {
    if (rodada > 1) { console.warn(`Gemini ocupado; nova tentativa em ${rodada * 45}s.`); await new Promise(ok => setTimeout(ok, rodada * 45000)); }
    for (const model of models) {
      if (sem.has(model)) continue;
      if (Date.now() > limite) break;
      try {
        const r = await fetch(`${GEMINI}/models/${model}:generateContent`, {
          method: 'POST', headers: headers(), signal: AbortSignal.timeout(150000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: { temperature, responseMimeType: 'application/json' },
          }),
        });
        const text = await r.text();
        if (r.ok) {
          const parts = JSON.parse(text).candidates?.[0]?.content?.parts || [];
          const out = parts.filter(p => !p.thought).map(p => p.text || '').join('');
          if (out) { console.log(`IA usada: Gemini ${model}`); return out; }
        }
        if (r.status === 404 || r.status === 400) sem.add(model);
        errors.push(`${model} -> HTTP ${r.status}: ${text.slice(0, 200)}`);
        console.warn(`Gemini ${model} falhou (HTTP ${r.status}); tentando outro modelo.`);
      } catch (e) {
        errors.push(`${model} -> ${e.name}: ${e.message}`);
        console.warn(`Gemini ${model} não respondeu (${e.name}); tentando outro modelo.`);
      }
    }
  }
  throw new Error(`Nenhum modelo Gemini funcionou:\n${errors.slice(-8).join('\n')}`);
}

export function parseJson(s) {
  const m = String(s).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('A IA não devolveu JSON.');
  return JSON.parse(m[0]);
}
