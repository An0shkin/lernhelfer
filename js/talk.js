import { topicsForPrompt, cleanTopic } from './topics.js';
// Разговорный тренинг: запись голоса → WAV 16 кГц → Gemini проверяет речь и объясняет ошибки.
const LN = { de: 'German', en: 'English', ru: 'Russian', uk: 'Ukrainian' };

// ---------- запись ----------
let rec = null, stream = null, chunks = [];
export const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

export async function startRec() {
  stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
  rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.start(1000);
}

function releaseMic() { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; }

export function cancelRec() {
  if (rec && rec.state !== 'inactive') { rec.onstop = null; try { rec.stop(); } catch (e) { /* уже */ } }
  rec = null; chunks = []; releaseMic();
}

export function stopRec() {
  return new Promise((res, rej) => {
    if (!rec) return rej(new Error('norec'));
    const r = rec;
    r.onstop = () => { releaseMic(); const b = new Blob(chunks, { type: r.mimeType || 'audio/webm' }); rec = null; chunks = []; res(b); };
    try { r.stop(); } catch (e) { rej(e); }
  });
}

// любой формат записи → моно WAV 16 кГц (его Gemini понимает везде, и файл небольшой)
export async function toWavBase64(blob) {
  const buf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const audio = await new Promise((res, rej) => { const p = ac.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
  ac.close && ac.close();
  const rate = 16000, len = Math.max(1, Math.ceil(audio.duration * rate));
  const off = new OfflineAudioContext(1, len, rate);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  const pcm = out.getChannelData(0);
  const dv = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const s = Math.max(-1, Math.min(1, pcm[i])); dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  const bytes = new Uint8Array(dv.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { b64: btoa(bin), seconds: audio.duration };
}

// ---------- Gemini ----------
// Для проверки речи нужна модель посильнее, чем для подсказок. У Gemini 3.x «размышления» включены по умолчанию
// и тормозят ответ на минуты, поэтому просим минимальный уровень (thinkingLevel); у 2.5 — бюджет 0.
const MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash'];
const LIMIT = { 'gemini-flash-lite-latest': 30000 }; // быстрая модель: дольше 30 с не ждём
const THINK = [{ thinkingLevel: 'minimal' }, { thinkingBudget: 0 }, null];
const TIMEOUT = 50000; // дольше не ждём — пробуем следующую модель
let okModel = null, okThink = {};
export let lastInfo = { model: '', ms: 0 };
async function call(model, key, parts, think) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  const generationConfig = { maxOutputTokens: 4096, temperature: 0.2, responseMimeType: 'application/json' };
  if (think) generationConfig.thinkingConfig = think;
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), LIMIT[model] || TIMEOUT);
  try {
    const r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts }], generationConfig }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const err = new Error((j.error && j.error.message) || ('gemini ' + r.status)); err.status = r.status; throw err; }
    return ((j.candidates || [])[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  } catch (e) { if (e.name === 'AbortError') { const err = new Error('timeout'); err.status = 408; throw err; } throw e; }
  finally { clearTimeout(tm); }
}
async function ask(parts, key) {
  const chain = [...new Set([okModel, ...MODELS].filter(Boolean))];
  let last; const trace = [];
  const t0 = performance.now();
  for (const m of chain) {
    const variants = okThink[m] !== undefined ? [okThink[m]] : THINK;
    for (const th of variants) {
      try { const out = await call(m, key, parts, th); okModel = m; okThink[m] = th; lastInfo = { model: m, ms: performance.now() - t0 }; return out; }
      catch (e) {
        last = e; trace.push(m.replace('gemini-', '') + (th ? ' ' + JSON.stringify(th) : '') + ': ' + (e.status || '') + ' ' + String(e.message || '').slice(0, 140) + ' (' + Math.round((performance.now() - t0) / 1000) + ' с)');
        e.trace = trace;
        if (e.status === 429 || e.status === 401 || e.status === 403) throw e;
        if (e.status === 400 && th) { delete okThink[m]; continue; } // этот способ отключить размышления модель не знает — следующий
        break; // таймаут или сбой сервера — следующая модель
      }
    }
  }
  throw last;
}

const str = (v) => String(v ?? '').trim();
export async function checkSpeech({ b64, key, learn = 'de', native = 'ru', topic = '', prev = null }) {
  const L = LN[learn], N = LN[native];
  let prompt = `You are a friendly, precise ${L} teacher. The student (native language: ${N}, learning ${L}) tells a thought or a short story aloud${topic ? ` on the topic «${topic}»` : ''}. Listen to the audio carefully.\n` +
    'Return ONLY JSON, no markdown:\n' +
    '{"heard":"…","corrected":"…","errors":[{"wrong":"…","right":"…","why":"…","rule":"…","topic":"…","sentence":"…","tr":"…"}],"fixed":["…"],"feedback":"…"}\n' +
    `heard — exact transcript of what the student said in ${L}, WITH all their mistakes, do not fix anything. If there is no speech, "".\n` +
    `corrected — the same story in correct, natural ${L}: keep the student's meaning, words and level, change only what is wrong or sounds unnatural.\n` +
    'errors — each real mistake (grammar, word order, word choice, gender/case, verb forms; pronunciation only if it turned the word into a different word). Max 8, most important first. ' +
    '"wrong" — the fragment exactly as in heard; "right" — the corrected fragment exactly as in corrected; ' +
    `"why" — short explanation in ${N}, 1 sentence; "rule" — name of the grammar topic in ${N}, 1–3 words; ` +
    `"sentence" — the full corrected sentence that contains the fix; "tr" — translation of that sentence into ${N}.\n` +
    (learn === 'de' ? 'topic — the id of the grammar topic of this mistake. Choose EXACTLY ONE id from the list below, copied character by character. If no topic fits, use "other". Never invent ids. Classify the mistake that is really in the text; do not guess.\n' + topicsForPrompt() + '\n' : '') +
    `feedback — 1–2 short sentences in ${N}: what was good and the one main thing to practise.\n`;
  if (prev) {
    prompt += `\nThis is a REPEAT attempt of the same story. Target version from last time: «${prev.corrected}».\n` +
      `Mistakes last time (wrong → right): ${prev.errors.map((e) => `«${e.wrong}» → «${e.right}»`).join('; ') || 'none'}.\n` +
      '"fixed" — list of those corrected fragments ("right") that the student now said correctly. "errors" — only mistakes in THIS attempt. ' +
      'If the student changed or added content, that is fine — judge what they actually said.';
  } else prompt += '"fixed" — [].';
  const out = await ask([{ text: prompt }, { inlineData: { mimeType: 'audio/wav', data: b64 } }], key);
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('пустой ответ');
  const j = JSON.parse(m[0]);
  return {
    heard: str(j.heard), corrected: str(j.corrected), feedback: str(j.feedback),
    fixed: Array.isArray(j.fixed) ? j.fixed.map(str).filter(Boolean) : [],
    errors: (Array.isArray(j.errors) ? j.errors : []).map((e) => ({ wrong: str(e.wrong), right: str(e.right), why: str(e.why), rule: str(e.rule), topic: cleanTopic(e.topic), sentence: str(e.sentence), tr: str(e.tr) })).filter((e) => e.right || e.wrong).slice(0, 8)
  };
}

// ---------- продолжение разговора: вопрос текстом или голосом по своей истории ----------
export async function chatTurn({ key, learn = 'de', native = 'ru', topic = '', attempts = [], history = [], text = '', b64 = '' }) {
  const L = LN[learn], N = LN[native];
  const ctx = attempts.map((a, i) => `Attempt ${i + 1}: student said «${a.heard}» → correct version «${a.corrected}»; mistakes: ${a.errors.map((e) => `«${e.wrong}» → «${e.right}» (${e.rule})`).join('; ') || 'none'}`).join('\n');
  const hist = history.length ? 'Conversation so far:\n' + history.map((m) => (m.r === 'me' ? 'Student: ' : 'Teacher: ') + m.t).join('\n') + '\n\n' : '';
  const prompt = `You are the student's friendly, precise ${L} teacher (the student's native language: ${N}). The student just practised speaking ${L}${topic ? ` about «${topic}»` : ''} and now continues the conversation with you.\n${ctx}\n\n${hist}` +
    `The student now ${b64 ? 'says this (audio attached)' : 'writes'}:${text ? ' «' + text + '»' : ''}\n\n` +
    'Return ONLY JSON, no markdown: {"you":"…","reply":"…"}\n' +
    `you — exact transcript of the student's message (for audio: what was said, in whatever language; for text: the text itself).\n` +
    `reply — your answer. Rules: answer in ${N}, short and concrete (max about 120 words). Every ${L} phrase or example is written in ${L}. ` +
    `If asked how to say something differently → 2–3 variants, each with a one-line note on the difference (formal/casual, nuance). If asked for examples → 3 short examples with ${N} translation. ` +
    `If the student answers or continues the story in ${L}, first reply as a conversation partner in ${L} (1–2 simple sentences), then briefly point out their mistakes in ${N}. ` +
    'Plain text only: no markdown, no asterisks, no bullet symbols other than "–"; line breaks are fine.';
  const parts = [{ text: prompt }];
  if (b64) parts.push({ inlineData: { mimeType: 'audio/wav', data: b64 } });
  const out = await ask(parts, key);
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('пустой ответ');
  const j = JSON.parse(m[0]);
  return { you: str(j.you), reply: str(j.reply).replace(/\*\*/g, '').replace(/^\* /gm, '– ') };
}
