// Перевод: бесплатный Google-переводчик (без ключа). Запасной вариант — встроенный переводчик Chrome на компьютере.
import { db } from './db.js';

const mem = new Map();
let chromeTr = null;

async function viaGoogle(text, sl, tl, withDict) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + sl + '&tl=' + tl +
    '&dt=t' + (withDict ? '&dt=bd' : '') + '&q=' + encodeURIComponent(text);
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
  const r = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(tm));
  if (!r.ok) throw new Error('google ' + r.status);
  const j = await r.json();
  const tr = (j[0] || []).map((x) => x[0]).join('');
  const dict = withDict && Array.isArray(j[1]) ? j[1].map((e) => ({ pos: e[0], terms: (e[1] || []).slice(0, 5) })) : [];
  return { tr, dict };
}

async function viaChrome(text, sl, tl) {
  if (!('Translator' in self)) throw new Error('no translator');
  if (!chromeTr) chromeTr = await self.Translator.create({ sourceLanguage: sl, targetLanguage: tl });
  return { tr: await chromeTr.translate(text), dict: [] };
}

export async function translate(text, { sl = 'de', tl = 'ru', dict = false } = {}) {
  const t = text.trim();
  if (!t) return { tr: '', dict: [] };
  const key = sl + tl + (dict ? 'd' : '') + ':' + t;
  if (mem.has(key)) return mem.get(key);
  const cached = await db.kvGet('tr:' + key).catch(() => null);
  if (cached) { mem.set(key, cached); return cached; }
  let res;
  try { res = await viaGoogle(t, sl, tl, dict); }
  catch (e) { res = await viaChrome(t, sl, tl); }
  mem.set(key, res);
  db.kvSet('tr:' + key, res).catch(() => {});
  return res;
}

const POS_RU = { noun: 'существительное', verb: 'глагол', adjective: 'прилагательное', adverb: 'наречие', preposition: 'предлог', conjunction: 'союз', pronoun: 'местоимение', article: 'артикль', interjection: 'междометие', abbreviation: 'сокращение', prefix: 'приставка', suffix: 'суффикс', particle: 'частица', number: 'числительное' };
export const posRu = (p) => POS_RU[p] || p || '';

// Gemini (бесплатный ключ из Google AI Studio).
// Быстрый режим: модель Flash-Lite, «размышления» выключены, ответ ограничен по длине.
const FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];
async function callGemini(model, key, prompt, maxTokens, thinkingOff) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  const generationConfig = { maxOutputTokens: maxTokens, temperature: 0.3 };
  if (thinkingOff) generationConfig.thinkingConfig = { thinkingBudget: 0 };
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }) });
  const j = await r.json();
  if (!r.ok) { const err = new Error((j.error && j.error.message) || ('gemini ' + r.status)); err.status = r.status; throw err; }
  return ((j.candidates || [])[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
}
let workingModel = null;
export async function geminiText(prompt, key, model, maxTokens = 220) {
  if (!key) throw new Error('nokey');
  const chain = [...new Set([workingModel, model, ...FALLBACK_MODELS].filter(Boolean))];
  let last;
  for (const m of chain) {
    for (const off of [true, false]) {
      try { const out = await callGemini(m, key, prompt, maxTokens, off); workingModel = m; return out; }
      catch (e) {
        last = e;
        if (e.status === 429 || e.status === 401 || e.status === 403) throw e; // лимит или неверный ключ — другие модели не помогут
        if (!(e.status === 400 && off)) break; // 400 с выключенными «размышлениями» — пробуем ту же модель без этой настройки
      }
    }
  }
  throw last;
}

// «Объясни проще»: коротко + происхождение слова
const exCache = new Map();
export async function explain(sentence, word, key, model) {
  const ck = word + '|' + sentence;
  if (exCache.has(ck)) return exCache.get(ck);
  const stored = await db.kvGet('ex:' + ck).catch(() => null);
  if (stored) { exCache.set(ck, stored); return stored; }
  const prompt = 'Ученик профессии «информационная электроника» (Ausbildung, Германия) читает немецкий учебник. Ответь по-русски строго в две строки, без вступлений и markdown:\n' +
    'Смысл: что значит фрагмент, простыми словами, не больше 25 слов.\n' +
    'Слово: из каких немецких слов или корней сложено «' + word + '» и что они значат, в одну строку, например: Sicherungsbereich = Sicherung (защита, от sichern — защищать) + Bereich (область).\n\n' +
    'Фрагмент: ' + sentence;
  const out = (await geminiText(prompt, key, model, 160)).replace(/\*\*/g, '').trim();
  exCache.set(ck, out);
  db.kvSet('ex:' + ck, out).catch(() => {});
  return out;
}

// Естественный голос Gemini: модель возвращает звук PCM 24 кГц, 16 бит, моно
const audioCache = new Map();
let actx = null;
let curSrc = null;
export function stopGemini() { if (curSrc) { try { curSrc.stop(); } catch (e) { /* уже остановлен */ } curSrc = null; } }
export async function speakGemini(text, key, model, lang) {
  const cacheKey = lang + ':' + text;
  let pcm = audioCache.get(cacheKey);
  if (!pcm) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model || 'gemini-2.5-flash-preview-tts') + ':generateContent?key=' + encodeURIComponent(key);
    const say = (lang.startsWith('de') ? 'Sprich deutlich und natürlich: ' : 'Произнеси чётко и естественно: ') + text;
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      contents: [{ parts: [{ text: say }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } }
    }) });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || ('gemini tts ' + r.status));
    const part = ((j.candidates || [])[0]?.content?.parts || []).find((p) => p.inlineData);
    if (!part) throw new Error('no audio');
    const bin = atob(part.inlineData.data);
    pcm = new Int16Array(bin.length / 2);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16 >> 16;
    audioCache.set(cacheKey, pcm);
  }
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') await actx.resume();
  const buf = actx.createBuffer(1, pcm.length, 24000);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
  const src = actx.createBufferSource(); src.buffer = buf; src.connect(actx.destination);
  curSrc = src;
  await new Promise((res) => { src.onended = res; src.start(); });
  if (curSrc === src) curSrc = null;
}
