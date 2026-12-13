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
const POS_UK = { noun: 'іменник', verb: 'дієслово', adjective: 'прикметник', adverb: 'прислівник', preposition: 'прийменник', conjunction: 'сполучник', pronoun: 'займенник', article: 'артикль', interjection: 'вигук', abbreviation: 'скорочення', prefix: 'префікс', suffix: 'суфікс', particle: 'частка', number: 'числівник' };
export const posRu = (p, tl = 'ru') => (tl === 'uk' ? POS_UK[p] : POS_RU[p]) || p || '';

async function explainAny(sentence, word, key, model, sl, tl) {
  const ck = sl + tl + ':' + word + '|' + sentence;
  if (exCache.has(ck)) return exCache.get(ck);
  const stored = await db.kvGet('ex:' + ck).catch(() => null);
  if (stored) { exCache.set(ck, stored); return stored; }
  const L1 = tl === 'uk' ? { m: 'Зміст', w: 'Слово' } : { m: 'Смысл', w: 'Слово' };
  const prompt = `A learner reads a ${LN[sl]} text. Answer in ${LN[tl]} in exactly two lines, no intro, no markdown:\n` +
    `${L1.m}: what the fragment means, in simple words, max 25 words.\n` +
    `${L1.w}: where the word «${word}» comes from — its parts or roots and their meaning, one line (e.g. for German compounds: Sicherungsbereich = Sicherung (…) + Bereich (…); for English: origin/root).\n\nFragment: ${sentence}`;
  const out = (await geminiText(prompt, key, model, 170)).replace(/\*\*/g, '').trim();
  exCache.set(ck, out);
  db.kvSet('ex:' + ck, out).catch(() => {});
  return out;
}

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
// Слово в контексте предложения: начальная форма (с отделяемой приставкой / фразовый глагол) и перевод именно этого значения
const LN = { de: 'German', en: 'English', ru: 'Russian', uk: 'Ukrainian' };
const cxCache = new Map();
export async function wordInContext(word, sentence, key, model, sl = 'de', tl = 'ru') {
  const ck = 'cx:' + sl + tl + ':' + word + '|' + sentence;
  if (cxCache.has(ck)) return cxCache.get(ck);
  const stored = await db.kvGet(ck).catch(() => null);
  if (stored) { cxCache.set(ck, stored); return stored; }
  const prompt = `Text language: ${LN[sl]}. Word: «${word}». Sentence: «${sentence}».\n` +
    'Return ONLY compact JSON, no markdown: {"base":"…","tr":"…","pos":"…","note":"…"}\n' +
    `base — dictionary form of the word exactly as it is used in this sentence: ` +
    (sl === 'de' ? 'for verbs the infinitive INCLUDING a separable prefix that stands elsewhere in the sentence (e.g. "fängt … an" → "anfangen"); for nouns with article (e.g. "der Bereich"); reflexive verbs with "sich".\n' : 'for phrasal verbs include the particle even if it is separated (e.g. "turn the light off" → "turn off"); idioms in base form.\n') +
    `tr — ${LN[tl]} translation of exactly this meaning in this sentence, 1–4 words.\n` +
    `pos — part of speech in ${LN[tl]}.\n` +
    `note — very short hint in ${LN[tl]} only if the word here is part of a separable/phrasal verb or a fixed expression (e.g. "приставка an в конце предложения"), otherwise "".`;
  const out = await geminiText(prompt, key, model, 140);
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('пустой ответ');
  const j = JSON.parse(m[0]);
  const res = { base: String(j.base || '').trim(), tr: String(j.tr || '').trim(), pos: String(j.pos || '').trim(), note: String(j.note || '').trim() };
  cxCache.set(ck, res);
  db.kvSet(ck, res).catch(() => {});
  return res;
}

export async function explain(sentence, word, key, model, sl = 'de', tl = 'ru') {
  if (sl !== 'de' || tl !== 'ru') return explainAny(sentence, word, key, model, sl, tl);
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
