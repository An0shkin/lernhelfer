// Журнал событий обучения: что человек переводил, что читал, в чём ошибался.
// Только локально (kv 'learnlog'), события короткие, без текста книг и без аудио.
// События: w — слово нажато; p — фрагмент/предложение переведено; r — страница прочитана; s — ошибка в разговоре.
import { db } from './db.js';

const KEY = 'learnlog', MAX = 3000;
let buf = null, timer = 0;

async function load() { if (!buf) buf = (await db.kvGet(KEY).catch(() => null)) || []; return buf; }
async function flush() { timer = 0; if (buf) await db.kvSet(KEY, buf.slice(-MAX)).catch(() => {}); }

export async function logEvent(ev) {
  const b = await load();
  b.push({ t: Date.now(), ...ev });
  if (b.length > MAX + 200) buf = b.slice(-MAX);
  if (!timer) timer = setTimeout(flush, 1500);
}
export const getLog = () => load();
export const flushNow = () => { clearTimeout(timer); return flush(); };

// ---- время чтения страницы (только пока вкладка видна) ----
let rd = null;
function visible() { return typeof document === 'undefined' || document.visibilityState === 'visible'; }
function tick() { if (rd && rd.since) { rd.ms += Date.now() - rd.since; rd.since = visible() ? Date.now() : 0; } else if (rd && visible()) rd.since = Date.now(); }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', tick);

export function readStart(meta) { readEnd(); rd = { ...meta, ms: 0, since: visible() ? Date.now() : 0, taps: 0 }; }
export const readTap = () => { if (rd) rd.taps++; };
// ms ограничен 5 минутами на страницу, чтобы забытый открытый экран не считался чтением
export function readEnd() {
  if (!rd) return;
  tick();
  const r = rd; rd = null;
  const ms = Math.min(r.ms, 300000);
  if (ms < 1500) return; // случайное пролистывание не считаем
  logEvent({ k: 'r', doc: r.doc, pg: r.pg, n: r.nf ? r.nf() : 0, aud: r.aud ? 1 : 0, ms, taps: r.taps, lang: r.lang });
}
