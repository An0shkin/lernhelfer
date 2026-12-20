import { db, uid } from './db.js';
import { imageFileToCanvas, openPdf, analyzeCanvas } from './ocr.js';
import { translate, explain, posRu, speakGemini, stopGemini, geminiText, wordInContext } from './translate.js';
import { BookPlayer } from './player.js';
import { lookup, ready as dictReady } from './dict.js';
import { grade, newSrs, isNew, isDue, isLearned } from './srs.js';
import { parseBook, isBookFile, pdfInfo } from './books.js';
import * as notify from './notify.js';
import { setLang, startObserver, translateTree, t as trUi } from './i18n.js';
import * as talk from './talk.js';
import * as motion from './motion.js';
import { logEvent, readStart, readTap, readEnd } from './learn.js';
import { cloud, init as cloudInit, sync as cloudSync, fetchPageImage, signIn, signUp, resetPassword, setNewPassword, signOut, pending as cloudPending } from './cloud.js';

const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const $toast = document.getElementById('toast');

const S = {
  view: 'home', docs: [], cards: [],
  settings: { dir: 'de', geminiKey: '', model: 'gemini-flash-lite-latest', setSize: 150, tts: 'system', ttsModel: 'gemini-2.5-flash-preview-tts', voiceDe: '', voiceRu: '' },
  processing: {}, reader: null, game: null, wordsQuery: '',
  talk: { phase: 'idle', topic: '', attempts: [], saved: [], chat: [], chatPhase: 'idle', q: '', chatErr: '' }
};

// ---------- утилиты ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const pct = (v, t) => (v / t * 100).toFixed(4) + '%';
let toastT = 0;
function toast(msg) { $toast.textContent = msg; $toast.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $toast.classList.remove('on'), 2600); }
const words = (n) => { const m10 = n % 10, m100 = n % 100; return n + ' ' + (m10 === 1 && m100 !== 11 ? 'слово' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'слова' : 'слов'); };

const I = {
  cam: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  img: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9.5" r="1.5"/><path d="M20 15l-4.5-4.5L6 20"/></svg>',
  book: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h10"/></svg>',
  pdf: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  prev: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  chev: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9A9DB2" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  tr: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h12l-3-3"/><path d="M20 16H8l3 3"/></svg>',
  speak: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>',
  card: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M12 9v6M9 12h6"/></svg>',
  lines: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9"/></svg>',
  bulb: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  dots: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  navLib: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14"/></svg>',
  navHome: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/></svg>',
  navStudy: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4L2 9l10 5 10-5-10-5zM6 11.5V16c3 2.5 9 2.5 12 0v-4.5"/></svg>',
  phones: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/></svg>',
  play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  skipB: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 6v12a1 1 0 0 1-1.5.86L9.6 13.3a1.5 1.5 0 0 1 0-2.6l8.9-5.56A1 1 0 0 1 20 6z"/></svg>',
  skipF: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 6v12a1 1 0 0 0 1.5.86l8.9-5.56a1.5 1.5 0 0 0 0-2.6L5.5 5.14A1 1 0 0 0 4 6z"/></svg>',
  stop: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  navTalk: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  navWords: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg>'
};

// ---------- языки ----------
const uiLang = () => S.settings.ui || 'ru';
function setUiLang(l) { setLang(l); translateTree(document.body); }
// немецкий или английский — по частым словам
function guessLang(text) {
  const w = (text.toLowerCase().match(/[a-zäöüß]+/g) || []).slice(0, 3000);
  if (w.length < 30) return '';
  const DE = new Set(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'ich', 'sie', 'mit', 'auf', 'den', 'dem', 'zu', 'es', 'sich', 'von', 'auch', 'war']);
  const EN = new Set(['the', 'and', 'is', 'of', 'to', 'in', 'that', 'it', 'was', 'he', 'she', 'you', 'with', 'for', 'on', 'as', 'his', 'her', 'they', 'at']);
  let de = 0, en = 0; for (const x of w) { if (DE.has(x)) de++; if (EN.has(x)) en++; }
  return de > en * 1.3 ? 'de' : en > de * 1.3 ? 'en' : '';
}
const TTS = { de: 'de-DE', en: 'en-US', ru: 'ru-RU', uk: 'uk-UA' };
const learnL = () => S.settings.learn || 'de';
const nativeL = () => S.settings.native || 'ru';
const docLang = (d) => (d && d.lang) || 'de';
const cardLang = (c) => (c && c.lang) || 'de';
const cardTl = (c) => (c && c.tl) || 'ru';
const l2 = (x) => String(x || 'de').slice(0, 2).toLowerCase();
const trOpts = (doc) => ({ sl: docLang(doc), tl: nativeL() });

// ---------- голос ----------
let voices = [];
const loadVoices = () => { voices = speechSynthesis.getVoices(); };
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
const voicePref = (l) => { const v = S.settings.voices || {}; return v[l] !== undefined ? v[l] : l === 'de' ? S.settings.voiceDe : l === 'ru' ? S.settings.voiceRu : ''; };
function pickVoice(lang) {
  const pref = voicePref(l2(lang));
  const same = voices.filter((x) => x.lang && x.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  const rank = (v) => (/premium/i.test(v.name) ? 0 : /enhanced|verbessert|улучш|покращ/i.test(v.name) ? 1 : /siri/i.test(v.name) ? 2 : /natural|neural|google/i.test(v.name) ? 3 : 5);
  return same.find((v) => v.voiceURI === pref) || same.find((v) => v.name === pref) || [...same].sort((a, b) => rank(a) - rank(b))[0];
}
// остановить озвучку слова/фрагмента (чтение книги останавливается отдельно)
let player = null;
const wordAudio = new Audio();


function stopSpeak() {
  if (!(player && player.active && player.engine === 'system') && 'speechSynthesis' in window) speechSynthesis.cancel();
  stopGemini();
  try { wordAudio.pause(); } catch (e) { /* пусто */ }
}
async function speak(text, lang = 'de-DE') {
  if (!text) return;
  stopSpeak();
  if (player && player.playing) player.pause();
  if (S.settings.tts === 'gemini' && S.settings.geminiKey) {
    try { await speakGemini(text, S.settings.geminiKey, S.settings.ttsModel, lang); return; }
    catch (e) { console.warn(e); toast('Голос Gemini недоступен, читаю системным голосом'); }
  }
  return speakSystem(text, lang);
}
function speakSystem(text, lang = 'de-DE') {
  if (!('speechSynthesis' in window) || !text) return Promise.resolve();
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text.replace(/[\/\\|_*#~^=+<>\[\]{}]/g, ' '));
    u.lang = lang;
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = 0.95;
    u.onend = u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}

// ---------- данные ----------
async function loadAll() {
  S.docs = await db.all('docs');
  S.cards = await db.all('cards');
  const st = await db.kvGet('settings');
  if (st) Object.assign(S.settings, st);
  if (S.settings.model === 'gemini-flash-latest') S.settings.model = 'gemini-flash-lite-latest'; // быстрая модель по умолчанию
}
const saveSettings = () => db.kvSet('settings', S.settings);
const topics = () => [...new Set(S.docs.map((d) => d.topic).concat(S.cards.map((c) => c.topic)))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));

function setNoFor(topic) {
  const inTopic = S.cards.filter((c) => c.topic === topic);
  if (!inTopic.length) return 1;
  const maxSet = Math.max(...inTopic.map((c) => c.set || 1));
  const n = inTopic.filter((c) => (c.set || 1) === maxSet).length;
  return n >= (S.settings.setSize || 150) ? maxSet + 1 : maxSet;
}
function sets() {
  const map = new Map();
  for (const c of S.cards) {
    const key = c.topic + '|' + (c.set || 1);
    if (!map.has(key)) map.set(key, { key, topic: c.topic, n: c.set || 1, cards: [] });
    map.get(key).cards.push(c);
  }
  return [...map.values()].sort((a, b) => a.topic.localeCompare(b.topic, 'de') || a.n - b.n);
}
const setName = (s) => s.topic + ' ' + s.n;
const dueCount = (cards) => cards.filter((c) => isDue(c)).length;

// высота шапки нужна CSS: контент заходит под неё и размывается
function fitHead() { const h = $app.querySelector('.screen > .head'); $app.style.setProperty('--hd-h', (h ? h.offsetHeight : 0) + 'px'); }
new MutationObserver(() => requestAnimationFrame(fitHead)).observe($app, { childList: true });
addEventListener('resize', fitHead);

// ---------- навигация ----------
function go(view, params = {}, dir = 0) {
  closeModal();
  if (S.view === 'reader' && view !== 'reader') leaveReader();
  if (S.view === 'game' && view !== 'game') stopAutoplay();
  if (S.view === 'talk' && view !== 'talk') talkLeave();
  S.view = view;
  Object.assign(S, params);
  render();
  motion.kick(10);
  const sc = $app.firstElementChild;
  if (dir && sc && sc.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) sc.animate([{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
}
function render() {
  if (S.view === 'home') renderHome();
  else if (S.view === 'library') renderLibrary();
  else if (S.view === 'reader') renderReader();
  else if (S.view === 'study') renderStudy();
  else if (S.view === 'words') renderWords();
  else if (S.view === 'talk') renderTalk();
  else if (S.view === 'game') renderGame();
  else if (S.view === 'settings') renderSettings();
  else if (S.view === 'auth') renderAuth();
}
const EDGE = (c) => `<div class="edge ${c}" aria-hidden="true"><i></i><i></i><i></i></div>`;
const nav = (cur) => `${EDGE('top')}${EDGE('bot')}<div class="dock"><nav class="nav">
  <button data-act="nav" data-v="home" aria-label="Главная" ${cur === 'home' ? 'aria-current="page"' : ''}>${I.navHome}</button>
  <button data-act="nav" data-v="library" aria-label="Библиотека" ${cur === 'library' ? 'aria-current="page"' : ''}>${I.navLib}</button>
  <button data-act="nav" data-v="study" aria-label="Учёба" ${cur === 'study' ? 'aria-current="page"' : ''}>${I.navStudy}</button>
  <button data-act="nav" data-v="talk" aria-label="Разговор" ${cur === 'talk' ? 'aria-current="page"' : ''}>${I.navTalk}</button>
</nav><button class="fab" data-act="add-menu" aria-label="Добавить"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>`;
// свайп между вкладками
const TABS = ['home', 'library', 'study', 'talk'];
(() => {
  let sx = 0, sy = 0, st = 0, ok = false;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now();
    ok = e.touches.length === 1 && TABS.includes(S.view) && !$modal.innerHTML && !(e.target.closest && e.target.closest('input,select,textarea,[data-nodrag]'));
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!ok || (S._dragEnd && Date.now() - S._dragEnd < 600)) return; ok = false;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - st > 700) return;
    const i = TABS.indexOf(S.view) + (dx < 0 ? 1 : -1);
    if (i < 0 || i >= TABS.length) return;
    S._swiped = Date.now(); go(TABS[i], {}, dx < 0 ? 1 : -1);
  }, { passive: true });
})();

// ---------- модальные окна ----------
function openModal(html, cls = '') {
  $modal.innerHTML = `<div class="overlay ${cls}" data-act="modal-bg"><div class="sheet" role="dialog" aria-modal="true"><button class="sheet-x" data-act="modal-close" aria-label="Закрыть">×</button>${cls.includes('center') ? '' : '<div class="grab"></div>'}${html}</div></div>`;
}
function closeModal() { if ($modal.innerHTML) stopSpeak(); $modal.innerHTML = ''; }

// ============ ГЛАВНАЯ ============
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function markStudyDay() {
  const k = dayKey(), days = Array.isArray(S.settings.studyDays) ? S.settings.studyDays : [];
  if (days.includes(k)) return;
  S.settings.studyDays = [...days, k].slice(-120); saveSettings();
}
function streak() {
  const days = new Set(Array.isArray(S.settings.studyDays) ? S.settings.studyDays : []);
  const d = new Date(); if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // сегодня ещё можно успеть
  let n = 0; while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function renderHome() {
  const cards = S.cards, total = cards.length, learned = cards.filter(isLearned).length, due = dueCount(cards);
  const p = total ? Math.round(learned / total * 100) : 0, C = 276.46, h = new Date().getHours();
  const hello = h < 5 ? 'Доброй ночи!' : h < 12 ? 'Доброе утро!' : h < 18 ? 'Добрый день!' : 'Добрый вечер!';
  const ss = sets().map((s) => ({ s, due: dueCount(s.cards), nNew: s.cards.filter(isNew).length })).filter((x) => x.due || x.nNew);
  ss.sort((x, y) => y.due - x.due || y.nNew - x.nNew);
  const rec = ss[0];
  const bubble = !total ? 'Пока здесь пусто. Добавь первую страницу или книгу кнопкой «+», и начнём.'
    : due ? `${words(due)} ждут повторения. Потренируемся?` : rec ? 'Повторять сегодня нечего. Можно выучить новые слова.' : 'Всё выучено! Добавь новый документ, и будет что учить.';
  const sk = streak();
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="wrap" style="gap:0"><div class="headrow" style="align-items:flex-start"><div style="flex:1"><h1 style="margin:0;font-size:30px;letter-spacing:-.02em">${hello}</h1><div style="margin-top:5px;font-size:12.5px;color:#2A2745">${learnL() === 'en' ? 'Сегодня учим английский' : 'Сегодня учим немецкий'}</div></div>
        <div class="chip-big" title="Дней подряд">🔥 ${sk}</div><button class="icon-btn" data-act="nav" data-v="settings" aria-label="Настройки">${I.gear}</button></div></div></div>
    <div class="scroll"><div class="wrap" style="gap:16px">
      <div class="helper">
        <svg viewBox="0 0 400 600" aria-hidden="true"><use href="#helper"/></svg>
        <div class="bubble"><span>${bubble}</span>${due ? '<div class="row"><button class="btn" data-act="home-review">Да</button><button class="btn ghost" data-act="nav" data-v="library">Потом</button></div>' : ''}</div>
      </div>
      <div class="section glass-card level">
        <div class="ring-lg"><svg viewBox="0 0 104 104"><circle cx="52" cy="52" r="44" fill="none" stroke="#fff" stroke-width="12"/><circle cx="52" cy="52" r="44" fill="none" stroke="#6B4FD8" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${(C * (1 - p / 100)).toFixed(1)}"/></svg><b>${p}%</b></div>
        <div><div class="lab">Выучено слов</div><div class="big">${learned} из ${total}</div><div class="lab">Выучено = повторяется реже раза в неделю</div></div>
      </div>
      <div class="stats">
        <div class="section glass-card"><b>${due}</b><span>к повторению</span></div>
        <div class="section glass-card"><b>${sk}</b><span>дней подряд</span></div>
        <div class="section glass-card"><b>${S.docs.length}</b><span>документов</span></div>
      </div>
      ${rec ? `<div class="section glass-card"><div class="cap">Рекомендуем сегодня</div><div class="h2">${esc(setName(rec.s))}</div><div class="lab">${rec.due ? words(rec.due) + ' к повторению' : ''}${rec.due && rec.nNew ? ' · ' : ''}${rec.nNew ? words(rec.nNew) + ' новых' : ''}</div>
        <div style="margin-top:14px"><button class="btn" data-act="set" data-k="${esc(rec.s.key)}">Начать</button></div></div>` : ''}
    </div></div>${nav('home')}</div>`;
}

// ============ БИБЛИОТЕКА ============
// порядок: свои номера после перетаскивания, новые документы — сверху
const docKey = (d) => (typeof d.order === 'number' ? d.order : -d.created / 1e6);
function sortTopics(list) {
  const ord = Array.isArray(S.settings.topicOrder) ? S.settings.topicOrder : [];
  return list.sort((a, b) => { const ia = ord.indexOf(a), ib = ord.indexOf(b); if (ia >= 0 && ib >= 0) return ia - ib; if (ia >= 0) return -1; if (ib >= 0) return 1; return a.localeCompare(b, 'de'); });
}
async function placeDoc(id, topic, beforeId) {
  const d = S.docs.find((x) => x.id === id); if (!d) return;
  const list = S.docs.filter((x) => x.topic === topic && x !== d).sort((a, b) => docKey(a) - docKey(b));
  let at = beforeId ? list.findIndex((x) => x.id === beforeId) : list.length;
  if (at < 0) at = list.length;
  list.splice(at, 0, d);
  d.topic = topic;
  for (let i = 0; i < list.length; i++) { if (list[i].order !== i || list[i] === d) { list[i].order = i; await db.put('docs', list[i]); } }
}
async function moveTopic(t, beforeT) {
  const all = sortTopics([...new Set(S.docs.map((d) => d.topic))]).filter((x) => x !== t);
  let at = beforeT ? all.indexOf(beforeT) : all.length; if (at < 0) at = all.length;
  all.splice(at, 0, t);
  S.settings.topicOrder = all; await saveSettings();
}
async function groupDocs(dragId, targetId) {
  const a = S.docs.find((x) => x.id === dragId), b = S.docs.find((x) => x.id === targetId); if (!a || !b) return;
  const n = topics().filter((t) => /^Группа \d+$/.test(t)).length + 1;
  const name = (prompt('Название новой группы', 'Группа ' + n) || '').trim();
  if (!name) return;
  await placeDoc(b.id, name, null); await placeDoc(a.id, name, null);
  const ord = sortTopics([...new Set(S.docs.map((d) => d.topic))]).filter((x) => x !== name);
  const bi = ord.indexOf(b.topic); ord.splice(bi >= 0 ? bi : 0, 0, name);
  S.settings.topicOrder = ord; await saveSettings();
  toast('Создана группа «' + name + '»');
}

// перетаскивание в библиотеке: зажать документ (или заголовок темы) и потянуть
function setupLibDrag() {
  const sc = document.querySelector('.screen .scroll'); if (!sc) return;
  let st = null;
  const clearMarks = () => document.querySelectorAll('.drop-before,.drop-after,.drop-into').forEach((el) => el.classList.remove('drop-before', 'drop-after', 'drop-into'));
  const begin = () => {
    const src = st.el; const r = src.getBoundingClientRect();
    st.on = true; st.dy = st.y - r.top; st.dx = st.x - r.left;
    st.ghost = src.cloneNode(true); st.ghost.classList.add('drag-ghost'); st.ghost.style.width = r.width + 'px';
    document.body.appendChild(st.ghost); src.classList.add('dragging');
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* нет вибрации */ }
    move(st.x, st.y);
  };
  const move = (x, y) => {
    st.ghost.style.transform = `translate(${x - st.dx}px, ${y - st.dy}px)`;
    clearMarks(); st.target = null;
    const el = document.elementFromPoint(x, y); if (!el) return;
    if (st.kind === 'doc') {
      const row = el.closest('.docwrap'), head = el.closest('.sh');
      if (row && row !== st.el) {
        const r = row.getBoundingClientRect(), f = (y - r.top) / r.height;
        if (f < 0.28) { row.classList.add('drop-before'); st.target = { type: 'before', id: row.dataset.id }; }
        else if (f > 0.72) { row.classList.add('drop-after'); st.target = { type: 'after', id: row.dataset.id }; }
        else { row.classList.add('drop-into'); st.target = { type: 'into', id: row.dataset.id }; }
      } else if (head) { head.classList.add('drop-into'); st.target = { type: 'topic', topic: head.dataset.topic }; }
    } else {
      const sec = el.closest('section[data-topic]');
      if (sec && sec.dataset.topic !== st.topic) {
        const r = sec.getBoundingClientRect(), before = y < r.top + r.height / 2;
        sec.classList.add(before ? 'drop-before' : 'drop-after'); st.target = { topic: sec.dataset.topic, before };
      }
    }
    // автопрокрутка у краёв
    const sr = sc.getBoundingClientRect();
    st.auto = y < sr.top + 60 ? -12 : y > sr.bottom - 60 ? 12 : 0;
    if (st.auto && !st.autoT) st.autoT = setInterval(() => { if (st && st.auto) sc.scrollTop += st.auto; }, 16);
  };
  const end = async (cancel) => {
    const s0 = st; st = null; if (!s0) return;
    clearTimeout(s0.t); clearInterval(s0.autoT);
    if (!s0.on) return;
    S._dragEnd = Date.now();
    s0.ghost.remove(); s0.el.classList.remove('dragging'); clearMarks();
    const tg = s0.target; if (cancel || !tg) return;
    if (s0.kind === 'doc') {
      const id = s0.el.dataset.id;
      if (tg.type === 'into') await groupDocs(id, tg.id);
      else if (tg.type === 'topic') { const first = S.docs.filter((d) => d.topic === tg.topic).sort((a, b) => docKey(a) - docKey(b))[0]; await placeDoc(id, tg.topic, first && first.id); }
      else {
        const t = S.docs.find((d) => d.id === tg.id); if (!t) return;
        const list = S.docs.filter((d) => d.topic === t.topic && d.id !== id).sort((a, b) => docKey(a) - docKey(b));
        const k = list.findIndex((d) => d.id === tg.id);
        await placeDoc(id, t.topic, tg.type === 'before' ? tg.id : (list[k + 1] && list[k + 1].id));
      }
    } else {
      const all = sortTopics([...new Set(S.docs.map((d) => d.topic))]).filter((x) => x !== s0.topic);
      const k = all.indexOf(tg.topic);
      await moveTopic(s0.topic, tg.before ? tg.topic : all[k + 1]);
    }
    render();
  };
  sc.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || st) return;
    const el = e.target.closest('[data-drag]'); if (!el || e.target.closest('.icon-btn')) return;
    st = { el, kind: el.dataset.drag, topic: el.dataset.topic, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', on: false };
    if (!st.mouse) st.t = setTimeout(() => { if (st && !st.on) begin(); }, 380);
  });
  sc.addEventListener('pointermove', (e) => {
    if (!st) return;
    if (!st.on) {
      const d = Math.hypot(e.clientX - st.x, e.clientY - st.y);
      if (st.mouse && d > 6 && e.buttons === 1) { st.x = e.clientX; st.y = e.clientY; begin(); }
      else if (!st.mouse && d > 10) { clearTimeout(st.t); st = null; }
      return;
    }
    e.preventDefault(); move(e.clientX, e.clientY);
  });
  sc.addEventListener('touchmove', (e) => { if (st && st.on) e.preventDefault(); }, { passive: false });
  sc.addEventListener('pointerup', () => end(false));
  sc.addEventListener('pointercancel', () => end(!(st && st.on)));
  sc.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-drag]')) e.preventDefault(); });
}

function renderLibrary() {
  const byTopic = new Map();
  [...S.docs].sort((a, b) => docKey(a) - docKey(b)).forEach((d) => { if (!byTopic.has(d.topic)) byTopic.set(d.topic, []); byTopic.get(d.topic).push(d); });
  const sections = sortTopics([...byTopic.keys()]).map((t) => {
    const docs = byTopic.get(t);
    return `<section class="section" data-topic="${esc(t)}"><div class="sh" data-drag="topic" data-topic="${esc(t)}"><h2 style="display:flex;align-items:center;gap:4px">${esc(t)}<button class="icon-btn" data-act="topic-rename" data-t="${esc(t)}" aria-label="Переименовать тему" style="width:36px;height:36px;color:var(--muted)">✎</button></h2><span class="muted">${docs.length} ${docs.length === 1 ? 'документ' : docs.length < 5 ? 'документа' : 'документов'}</span></div>
      ${docs.map((d) => {
        const pr = S.processing[d.id];
        const saved = S.cards.filter((c) => c.docId === d.id).length;
        const tagCls = d.kind === 'pdf' ? 'pdf' : d.kind === 'book' ? 'book' : 'img';
        const sub = pr ? (d.kind === 'book' ? 'Открываю книгу…' + (pr.cur ? ' ' + Math.round(pr.cur * 100) + '%' : '') : `Распознаю: стр. ${pr.done + 1} из ${pr.total}`) : d.kind === 'book' ? `${d.author ? esc(d.author) + ' · ' : ''}стр. ${(d.lastPage || 0) + 1}/${d.pages}${saved ? ' · ' + words(saved) : ''}` : `${d.pages} стр. · ${words(saved)} сохранено`;
        return `<div class="docwrap" data-drag="doc" data-id="${d.id}" style="display:flex;align-items:center"><button class="docrow" data-act="open-doc" data-id="${d.id}">
          <div class="tag ${tagCls}">${d.kind === 'pdf' ? 'PDF' : d.kind === 'book' ? esc((d.fmt || 'BOOK').toUpperCase()) : 'IMG'}</div>
          <div style="flex:1;min-width:0"><div style="font-size:15px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.title)}</div>
          <div class="muted" style="margin-top:2px">${sub}</div>${pr ? `<div class="progress"><div style="width:${Math.round(((pr.done + pr.cur) / pr.total) * 100)}%"></div></div>` : ''}</div>${I.chev}</button>
          <button class="icon-btn" data-act="doc-menu" data-id="${d.id}" aria-label="Действия с документом" style="margin-right:8px">${I.dots}</button></div>`;
      }).join('')}</section>`;
  }).join('');
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="wrap" style="gap:0">
      <div class="headrow"><div style="flex:1"><div class="sub">Booky · <span translate="no">${BUILD}</span></div><h1>Библиотека</h1></div><button class="icon-btn" data-act="nav" data-v="settings" aria-label="Настройки">${I.gear}</button></div>
    </div></div>
    <div class="scroll"><div class="wrap">${sections ? sections + '<div class="muted" style="text-align:center;padding:4px 0 12px">Зажмите документ и перетащите: выше/ниже — порядок, на другой документ — новая группа, на заголовок — в эту тему.</div>' : ''}${sections ? '' : `<div class="empty">Здесь будут твои учебные материалы.<br>Сфотографируй страницу, добавь скриншот, PDF или электронную книгу (EPUB, FB2, TXT) — и читай с переводом.</div>`}
      <section class="section"><button class="docrow" data-act="nav" data-v="words" style="border-top:0"><span class="tag">${I.navWords}</span><span style="flex:1;min-width:0"><span style="display:block;font-weight:600">Словарь</span><span class="muted">Все сохранённые слова и предложения: ${S.cards.length}</span></span>${I.chev}</button></section></div></div>
    ${nav('library')}</div>`;
  setupLibDrag();
}

function openBookSheet(books) {
  const ts = topics();
  openModal(`<h3>${books.length === 1 ? 'Новая книга' : 'Новые книги: ' + books.length}</h3>
    <div style="display:flex;flex-direction:column;gap:12px">
      <label class="f">Тема (в неё попадут сохранённые слова)<select id="impTopic"><option value="__book" selected>По названию книги</option>${ts.map((t) => `<option>${esc(t)}</option>`).join('')}<option value="__new">+ Новая тема…</option></select></label>
      <label class="f" id="impNewWrap" style="display:none">Название темы<input type="text" id="impNew" placeholder="например, Krimi"></label>
      <div class="muted">${books.map((f) => esc(f.name)).join(', ')} · поддерживаются EPUB, FB2, FB2.ZIP, TXT и PDF с текстом</div>
      <button class="btn" data-act="book-go">Добавить</button>
    </div>`);
  S._books = books;
  const sel = document.getElementById('impTopic');
  sel.onchange = () => { document.getElementById('impNewWrap').style.display = sel.value === '__new' ? '' : 'none'; };
}
async function bookGo(sel, newName) {
  const files = S._books || [];
  if (sel == null) { sel = document.getElementById('impTopic').value; newName = (document.getElementById('impNew') || {}).value; }
  const fixed = sel === '__book' || sel === '__auto' ? '' : sel === '__new' ? ((newName || '').trim() || 'Книги') : sel;
  closeModal();
  for (const f of files) {
    const fmt = (f.name.match(/\.(fb2\.zip|fb2|epub|txt|zip|pdf)$/i) || [, 'txt'])[1].replace('.zip', '').toLowerCase();
    const doc = { id: uid(), title: f.name.replace(/\.[^.]+(\.zip)?$/i, ''), topic: fixed || 'Книги', kind: 'book', fmt, lang: learnL(), created: Date.now(), pages: 0, lastPage: 0 };
    S.docs.push(doc);
    S.processing[doc.id] = { done: 0, cur: 0, total: 1 };
    render();
    try {
      const book = await parseBook(f, (x) => { S.processing[doc.id] = { done: 0, cur: x, total: 1 }; if (S.view === 'library') throttleRender(); });
      doc.title = book.title.slice(0, 120); doc.author = book.author || '';
      doc.lang = guessLang(book.pages.slice(0, 3).flat().map((p) => p.text).join(' ')) || doc.lang;
      if (!fixed) doc.topic = book.title.length > 40 ? book.title.slice(0, 38).trim() + '…' : book.title;
      for (let i = 0; i < book.pages.length; i++) await db.put('pages', { id: doc.id + ':' + (i + 1), docId: doc.id, n: i + 1, kind: 'text', paras: book.pages[i] });
      doc.pages = book.pages.length;
      await db.put('docs', doc);
      toast('Книга добавлена: ' + doc.title + ' · ' + doc.pages + ' стр.');
    } catch (e) {
      console.warn(e);
      S.docs = S.docs.filter((d) => d !== doc);
      for (let i = 1; i <= 2000; i++) { if (!(await db.get('pages', doc.id + ':' + i))) break; await db.del('pages', doc.id + ':' + i); }
      toast('Не получилось открыть «' + f.name + '»: ' + e.message);
    }
    delete S.processing[doc.id];
    if (S.view === 'library') render();
  }
}

const isPdfFile = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
function openImportSheet(files) {
  const books = files.filter((f) => isBookFile(f) && !isPdfFile(f));
  if (books.length) { files = files.filter((f) => !books.includes(f)); openBookSheet(books); if (!files.length) return; toast('Книги и документы добавляются по отдельности: сначала книги'); return; }
  const ts = topics();
  const pdfs = files.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  const imgs = files.filter((f) => !pdfs.includes(f));
  const what = [imgs.length ? imgs.length + ' ' + (imgs.length === 1 ? 'изображение' : imgs.length < 5 ? 'изображения' : 'изображений') : '', pdfs.length ? pdfs.length + ' PDF' : ''].filter(Boolean).join(' и ');
  openModal(`<h3>Новый документ</h3>
    <div style="display:flex;flex-direction:column;gap:12px">
      <label class="f">Название<input type="text" id="impTitle" value="" placeholder="определится по тексту"></label>
      <label class="f">Тема<select id="impTopic"><option value="__auto" selected>Определить автоматически</option>${ts.map((t) => `<option>${esc(t)}</option>`).join('')}<option value="__new">+ Новая тема…</option></select></label>
      <label class="f" id="impNewWrap" style="display:none">Название темы<input type="text" id="impNew" placeholder="например, Elektrotechnik"></label>
      ${pdfs.length ? `<div class="f" role="radiogroup" aria-label="Как открыть PDF"><div style="font-size:14px;font-weight:500;margin-bottom:6px">Как открыть PDF</div>
        <label class="radio"><input type="radio" name="pdfMode" value="pages" checked> <span><b>Как страницы</b> — вёрстка как в оригинале, удобно для учебников и таблиц</span></label>
        <label class="radio"><input type="radio" name="pdfMode" value="book"> <span><b>Как книгу</b> — сплошной текст, удобно читать на телефоне, можно слушать</span></label>
        <div class="muted" id="pdfHint" style="margin-top:4px">Проверяю PDF…</div></div>` : ''}
      <div class="muted">${what} · текст распознается на этом устройстве${pdfs.length + (imgs.length ? 1 : 0) > 1 ? ' · каждый PDF станет отдельным документом' : ''}</div>
      <button class="btn" data-act="import-go">Добавить</button>
    </div>`);
  S._import = { pdfs, imgs };
  if (pdfs.length) pdfInfo(pdfs[0]).then((inf) => {
    const h = document.getElementById('pdfHint'); if (!h) return;
    if (inf.hasText && inf.pages > 30) { document.querySelector('input[name=pdfMode][value=book]').checked = true; h.textContent = inf.pages + ' стр., есть текст — это похоже на книгу, лучше открыть как книгу.'; }
    else if (inf.hasText) h.textContent = inf.pages + ' стр., есть текстовый слой — откроется быстро, без распознавания.';
    else { h.textContent = inf.pages + ' стр., это сканы — текст будет распознан. «Как книгу» для сканов недоступно.'; const b = document.querySelector('input[name=pdfMode][value=book]'); if (b) b.disabled = true; }
  }).catch(() => { const h = document.getElementById('pdfHint'); if (h) h.textContent = ''; });
  const sel = document.getElementById('impTopic');
  sel.onchange = () => { document.getElementById('impNewWrap').style.display = sel.value === '__new' ? '' : 'none'; };
}

async function importGo() {
  let { pdfs, imgs } = S._import || { pdfs: [], imgs: [] };
  const mode = (document.querySelector('input[name=pdfMode]:checked') || {}).value;
  const title = document.getElementById('impTitle').value.trim();
  const sel = document.getElementById('impTopic').value;
  const newName = document.getElementById('impNew').value;
  const auto = sel === '__auto';
  const topic = auto ? 'Новые документы' : sel === '__new' ? (newName.trim() || 'Без темы') : sel;
  if (mode === 'book' && pdfs.length) {
    S._books = pdfs; pdfs = [];
    const p = bookGo(sel, newName);
    if (!imgs.length) return p;
  }
  closeModal();
  const jobs = [];
  if (imgs.length) jobs.push({ files: imgs, kind: 'image', name: '' });
  pdfs.forEach((f) => jobs.push({ files: [f], kind: 'pdf', name: f.name.replace(/\.pdf$/i, '') }));
  for (const j of jobs) {
    const doc = { id: uid(), title: title || j.name || 'Распознаётся…', topic, kind: j.kind, lang: learnL(), created: Date.now(), pages: 0, autoTitle: !title && !j.name, autoTopic: auto };
    S.docs.push(doc); await db.put('docs', doc);
    processDoc(doc, j.files, j.kind);
  }
  render();
}

// заголовок страницы: самый крупный короткий блок в верхней части
function guessHeading(page) {
  const top = page.blocks.filter((b) => b.y < page.h * 0.3 && b.text.split(/\s+/).length >= 2 && b.text.split(/\s+/).length <= 10 && /[A-Za-zÄÖÜäöü]{4}/.test(b.text));
  let best = null;
  for (const b of top) {
    const ws = page.words.filter((w) => w.b === b.id && /[A-Za-zÄÖÜäöüß]{3}/.test(w.t));
    if (!ws.length) continue;
    const hs = ws.map((w) => w.h).sort((x, y) => x - y);
    const size = hs[Math.floor(hs.length / 2)];
    if (!best || size > best.size * 1.08 || (size > best.size * 0.92 && b.y < best.b.y)) best = { b, size };
  }
  return best ? best.b.text.replace(/^[\d.\s]+/, '').replace(/\s+/g, ' ').trim().slice(0, 70) : '';
}
async function autoName(doc, page) {
  const heading = guessHeading(page);
  if (doc.autoTitle && heading) doc.title = heading;
  if (doc.autoTitle && doc.title === 'Распознаётся…') doc.title = 'Документ ' + new Date().toLocaleDateString('ru-RU');
  if (doc.autoTopic) {
    const existing = topics().filter((t) => t !== 'Новые документы');
    const text = page.blocks.map((b) => b.text).join('\n');
    let topic = existing.find((t) => text.toLowerCase().includes(t.toLowerCase()));
    if (!topic && S.settings.geminiKey) {
      try {
        const ans = await geminiText('Это страница из учебника немецкой профессиональной подготовки (Ausbildung, информационная электроника). Назови тему (раздел), к которой она относится, 1–3 немецкими словами, например «Einbruchmeldetechnik» или «Grundlagen Elektrotechnik». ' + (existing.length ? 'Если подходит одна из уже существующих тем, верни её точно: ' + existing.join('; ') + '. ' : '') + 'Ответь только названием.\n\n' + text.slice(0, 2500), S.settings.geminiKey, S.settings.model);
        topic = ans.split('\n')[0].replace(/["«»*.]/g, '').trim().slice(0, 40);
      } catch (e) { console.warn(e); }
    }
    doc.topic = topic || heading || 'Без темы';
  }
  await db.put('docs', doc);
  if (doc.autoTopic || doc.autoTitle) toast('Тема: ' + doc.topic + ' · документ: ' + doc.title + ' (можно изменить ✎ и ⋯)');
}

async function processDoc(doc, files, kind) {
  try {
    let total, getCanvas;
    if (kind === 'pdf') { const pdf = await openPdf(files[0]); total = pdf.numPages; getCanvas = (i) => pdf.renderPage(i + 1); }
    else { total = files.length; getCanvas = (i) => imageFileToCanvas(files[i]); }
    S.processing[doc.id] = { done: 0, cur: 0, total };
    render();
    for (let i = 0; i < total; i++) {
      const canvas = await getCanvas(i);
      const r = await analyzeCanvas(canvas, (p) => { S.processing[doc.id].cur = p; if (S.view === 'library') throttleRender(); }, docLang(doc));
      const page = { id: doc.id + ':' + (i + 1), docId: doc.id, n: i + 1, w: r.w, h: r.h, blob: r.blob, words: r.words, blocks: r.blocks };
      await db.put('pages', page);
      doc.pages = i + 1; await db.put('docs', doc);
      if (i === 0 && (doc.autoTitle || doc.autoTopic)) await autoName(doc, page);
      S.processing[doc.id] = { done: i + 1, cur: 0, total };
      if (S.view === 'reader' && S.reader && S.reader.doc.id === doc.id) { S.reader.total = doc.pages; if (S.reader.idx === i) loadPage(i); else updateToolbar(); }
      if (S.view === 'library') render();
    }
    delete S.processing[doc.id];
    if (S.view === 'library') render();
    toast('Готово: «' + doc.title + '» распознан');
  } catch (e) {
    console.error(e);
    delete S.processing[doc.id];
    toast('Не удалось распознать: ' + (e.message || e));
    render();
  }
}
let rt = 0;
function throttleRender() { if (rt) return; rt = setTimeout(() => { rt = 0; if (S.view === 'library') render(); }, 400); }

function docMenu(id) {
  const d = S.docs.find((x) => x.id === id);
  openModal(`<h3>${esc(d.title)}</h3>
    <button class="menu-item" data-act="doc-rename" data-id="${id}"><span class="t">Переименовать</span></button>
    <button class="menu-item" data-act="doc-move" data-id="${id}"><span class="t">Переместить в другую тему</span></button>
    <div style="display:flex;gap:8px;margin:6px 0"><button class="btn ghost small" style="flex:1" data-act="doc-up" data-id="${id}">↑ Выше</button><button class="btn ghost small" style="flex:1" data-act="doc-down" data-id="${id}">↓ Ниже</button></div>
    <button class="menu-item" data-act="doc-delete" data-id="${id}"><span class="t" style="color:#C2412F">Удалить документ</span><span class="s">сохранённые слова останутся</span></button>`);
}

// ============ ЧТЕНИЕ ============
async function openDoc(id, pageIdx) {
  const doc = S.docs.find((d) => d.id === id);
  if (!doc) return;
  if (pageIdx == null) pageIdx = doc.kind === 'book' ? Math.min(doc.lastPage || 0, Math.max(0, doc.pages - 1)) : 0;
  S.reader = { doc, idx: pageIdx, total: doc.pages, page: null, url: null, zoom: 1, sel: -1, info: null, popTr: false, popEx: false, exText: '', sentRu: '' };
  go('reader');
}
function leaveReader() { readEnd(); stopSpeak(); if (player) player.stop(); if (S.reader && S.reader.url) URL.revokeObjectURL(S.reader.url); S.reader = null; }

function renderReader() {
  const R = S.reader;
  $app.innerHTML = `<div class="screen reader">
    <div class="rhead">
      <button class="icon-btn" data-act="nav" data-v="library" aria-label="Назад в библиотеку">${I.back}</button>
      <div class="title">${esc(R.doc.title)}</div>
      ${R.doc.kind === 'book' ? `<button class="icon-btn" data-act="pl-start" aria-label="Читать вслух" title="Читать вслух" style="color:var(--accent-ink)">${I.phones}</button>` : ''}
      <button class="pill" id="allBtn" data-act="tr-all">${I.tr}<span>Перевести страницу</span></button>
    </div>
    <div id="plbar"></div>
    <div class="viewport" id="vp"><div class="page" id="pg"></div></div>
    <div class="toolbar" id="tbar">
      <button class="tb" data-act="page" data-d="-1" aria-label="Предыдущая страница">${I.prev}</button>
      <div class="lbl" id="pgLbl"></div>
      <button class="tb" data-act="page" data-d="1" aria-label="Следующая страница">${I.next}</button>
      <div class="sep"></div>
      <button class="tb" data-act="zoom" data-d="-1" aria-label="Уменьшить">−</button>
      <div class="lbl" id="zLbl">100%</div>
      <button class="tb" data-act="zoom" data-d="1" aria-label="Увеличить">+</button>
    </div></div>`;
  setupGestures();
  drawPlayerBar();
  loadPage(R.idx);
}

async function loadPage(i) {
  const R = S.reader; if (!R) return;
  R.idx = i; R.sel = -1; R.info = null;
  updateToolbar();
  const pg = document.getElementById('pg');
  const page = await db.get('pages', R.doc.id + ':' + (i + 1));
  if (!S.reader || S.reader !== R || R.idx !== i) return;
  if (!page) { pg.innerHTML = `<div class="processing">Страница ${i + 1} ещё распознаётся…</div>`; pg.style.width = '100%'; return; }
  readStart({ doc: R.doc.id, pg: i + 1, nf: () => (S.reader && S.reader.page && S.reader.page.words ? S.reader.page.words.length : 0), lang: docLang(R.doc), aud: !!(player && player.playing) });
  if (page.kind === 'text') {
    R.page = page; prepText(page);
    if (R.doc.kind === 'book' && R.doc.lastPage !== i) { R.doc.lastPage = i; db.put('docs', R.doc); }
    drawPage(); document.getElementById('vp').scrollTo(0, 0);
    return;
  }
  if (!page.blob) {
    pg.innerHTML = `<div class="processing">Загружаю страницу из облака…</div>`; pg.style.width = '100%';
    try { await fetchPageImage(page); } catch (e) { pg.innerHTML = `<div class="processing">Не удалось загрузить страницу. Проверьте интернет и откройте её ещё раз.</div>`; return; }
    if (!S.reader || S.reader !== R || R.idx !== i) return;
  }
  R.page = page;
  if (R.url) URL.revokeObjectURL(R.url);
  R.url = URL.createObjectURL(page.blob);
  const hs = page.words.map((w) => w.h).sort((a, b) => a - b);
  R.fontPx = (hs[Math.floor(hs.length / 2)] || 18) * 0.82;
  drawPage();
  document.getElementById('vp').scrollTo(0, 0);
}

function savedForms() {
  const set = new Set();
  S.cards.forEach((c) => (c.forms || []).forEach((f) => set.add(f)));
  return set;
}
const norm = (t) => t.toLowerCase().replace(/^[^0-9a-zäöüß]+|[^0-9a-zäöüß]+$/g, '');

// текстовая страница книги: слова и абзацы как у распознанной страницы, но без координат
const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’\-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu;
function prepText(P) {
  const words = [];
  for (const para of P.paras) {
    para.toks = []; let last = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(para.text))) {
      if (m.index > last) para.toks.push(para.text.slice(last, m.index));
      para.toks.push(words.length);
      words.push({ t: m[0], full: m[0], b: para.id });
      last = m.index + m[0].length;
    }
    if (last < para.text.length) para.toks.push(para.text.slice(last));
    Object.defineProperty(para, 'toks', { enumerable: false, writable: true, value: para.toks });
  }
  Object.defineProperty(P, 'words', { enumerable: false, writable: true, configurable: true, value: words });
  Object.defineProperty(P, 'blocks', { enumerable: false, writable: true, configurable: true, value: P.paras });
}
function drawTextPage() {
  const R = S.reader, P = R.page;
  const pg = document.getElementById('pg');
  const forms = savedForms(), open = R.open || (R.open = {});
  pg.style.width = '100%';
  pg.innerHTML = `<div class="tpage" id="pgi" style="font-size:${(18 * R.zoom).toFixed(1)}px" lang="de">${P.paras.map((para) => {
    const body = para.toks.map((t) => typeof t === 'number' ? `<span class="tw" data-act="w" data-i="${t}" data-saved="${forms.has(norm(P.words[t].t))}" data-sel="${R.sel === t}">${esc(P.words[t].t)}</span>` : esc(t)).join('');
    return `<div class="tpara ${para.h ? 'th' : ''}"><p>${body}</p>${open[para.id] ? `<div class="tru" lang="ru">${para.ru ? esc(para.ru) : '…'}</div>` : ''}</div>`;
  }).join('')}<div id="popHost"></div></div>`;
  paintRange();
  paintPlayer();
  drawPop();
  const all = P.paras.every((b) => open[b.id]);
  const ab = document.getElementById('allBtn');
  if (ab) { ab.dataset.on = all; ab.querySelector('span').textContent = all ? 'Оригинал' : 'Перевести страницу'; }
}
async function togglePara(id) {
  const R = S.reader, P = R.page, para = P.paras.find((x) => x.id === id); if (!para) return;
  R.open[id] = !R.open[id];
  if (!R.open[id] || para.ru) return drawPage();
  R.loading = R.loading || {}; R.loading[id] = true; drawPage();
  try { para.ru = (await translate(para.text, trOpts(R.doc))).tr; db.put('pages', P); } catch (e) { R.open[id] = false; toast('Нет перевода: проверь интернет'); }
  delete R.loading[id];
  if (S.reader === R && R.page === P) drawPage();
}

function drawPage() {
  const R = S.reader, P = R.page; if (!P) return;
  if (P.kind === 'text') return drawTextPage();
  const vp = document.getElementById('vp'), pg = document.getElementById('pg');
  const GUT = 0;
  const pw = vp.clientWidth * R.zoom;
  const iw = pw - GUT, ih = iw * P.h / P.w;
  pg.style.width = pw + 'px';
  const forms = savedForms();
  const open = R.open || (R.open = {});
  const ovHtml = P.blocks.map((b, bi) => open[b.id] ? `<div class="ov" data-ov="${bi}" style="left:${pct(b.x - 3, P.w)};top:${pct(b.y - 2, P.h)};width:${pct(b.w + 6, P.w)};min-height:${pct(b.h + 4, P.h)}" lang="ru">${b.ru ? esc(b.ru) : '…'}</div>` : '').join('');
  // кнопки-переключатели в поле справа: одна на строку (блоки, стоящие рядом по высоте, — например ячейки строки таблицы)
  const groups = [];
  P.blocks.map((b, bi) => ({ b, bi })).sort((p, q) => p.b.y - q.b.y).forEach((it) => {
    const g = groups[groups.length - 1];
    if (g && it.b.y < g.y1 - 6) { g.items.push(it); g.y1 = Math.max(g.y1, it.b.y + it.b.h); }
    else groups.push({ y: it.b.y, y1: it.b.y + it.b.h, items: [it] });
  });
  R.groups = groups;
  let lastY = -100;
  const tgHtml = groups.map((g, gi) => {
    const y = g.y / P.h * ih;
    const top = Math.max(y, lastY + 30); lastY = top;
    const on = g.items.every((it) => open[it.b.id]);
    const loading = g.items.some((it) => R.loading && R.loading[it.b.id]);
    return `<button class="tg ${loading ? 'loading' : ''}" data-act="tg" data-g="${gi}" data-on="${on}" aria-label="Перевести этот блок" style="left:${iw + 5}px;top:${top}px">${I.tr}</button>`;
  }).join('');
  const wordsHtml = P.words.map((w, wi) => `<button class="hw" data-act="w" data-i="${wi}" data-saved="${forms.has(norm(w.full || w.t))}" data-sel="${R.sel === wi}" aria-label="${esc(w.t)}" style="left:${pct(w.x - 1, P.w)};top:${pct(w.y - 1, P.h)};width:${pct(w.w + 2, P.w)};height:${pct(w.h + 3, P.h)}"></button>`).join('');
  void tgHtml;
  pg.innerHTML = `<div class="pgi" id="pgi" style="position:relative;width:${iw}px;font-size:${(R.fontPx * iw / P.w).toFixed(2)}px"><img src="${R.url}" alt="Страница ${R.idx + 1}" draggable="false">${wordsHtml}${ovHtml}<div id="popHost"></div></div>`;
  paintRange();
  fitOverlays();
  drawPop();
  const all = P.blocks.length && P.blocks.every((b) => open[b.id]);
  const ab = document.getElementById('allBtn');
  ab.dataset.on = all; ab.querySelector('span').textContent = all ? 'Оригинал' : 'Перевести страницу';
}
function fitOverlays() {
  document.querySelectorAll('.ov').forEach((el) => {
    const want = el.offsetHeight; el.style.height = el.style.minHeight; el.style.minHeight = '';
    let fs = 1; el.style.fontSize = '1em';
    for (let k = 0; k < 12 && el.scrollHeight > el.clientHeight + 1 && fs > 0.55; k++) { fs -= 0.05; el.style.fontSize = fs + 'em'; }
    if (el.scrollHeight > el.clientHeight + 1) { el.style.height = 'auto'; }
    void want;
  });
}
function updateToolbar() {
  const R = S.reader; if (!R) return;
  const l = document.getElementById('pgLbl'); if (!l) return;
  l.textContent = 'стр. ' + (R.idx + 1) + (R.total ? ' / ' + R.total : '');
  const [p, n] = document.querySelectorAll('[data-act="page"]');
  p.disabled = R.idx <= 0; n.disabled = R.idx >= R.total - 1;
  document.getElementById('zLbl').textContent = Math.round(R.zoom * 100) + '%';
}
function goPage(d) {
  const R = S.reader; const i = R.idx + d;
  if (i < 0 || i >= R.total) return;
  R.open = {}; R.rng = null; loadPage(i);
}
function zoomTo(z, cx, cy) {
  const R = S.reader; if (!R || !R.page) return;
  const vp = document.getElementById('vp');
  z = Math.max(0.5, Math.min(4, z));
  const old = R.zoom; if (Math.abs(z - old) < 0.001) return;
  const px = (cx ?? vp.clientWidth / 2), py = (cy ?? vp.clientHeight / 2);
  const ax = (vp.scrollLeft + px) / old, ay = (vp.scrollTop + py) / old;
  R.zoom = z;
  drawPage();
  vp.scrollLeft = ax * z - px; vp.scrollTop = ay * z - py;
  updateToolbar();
}

function setupGestures() {
  const vp = document.getElementById('vp');
  const pts = new Map();
  let pinch = null, swipe = null, hold = null;
  const wordAt = (x, y) => { const el = document.elementFromPoint(x, y); const w = el && el.closest && el.closest('#pgi [data-act="w"]'); return w ? +w.dataset.i : -1; };
  const startSel = (i) => {
    const R = S.reader; if (!R) return;
    R.sel = -1; R.rng = { a: i, b: i }; swipe = null;
    const host = document.getElementById('popHost'); if (host) host.innerHTML = '';
    paintRange();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (err) { /* нет вибрации */ }
  };
  const selecting = () => S.reader && S.reader.rng && !S.reader.rng.done;
  // пока выделяем — страница не прокручивается
  vp.addEventListener('touchmove', (e) => { if (selecting()) e.preventDefault(); }, { passive: false });
  vp.addEventListener('contextmenu', (e) => e.preventDefault());
  vp.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    clearTimeout(hold && hold.t); hold = null;
    const wi = pts.size === 1 && e.target.closest && e.target.closest('#pgi [data-act="w"]') ? +e.target.closest('[data-act="w"]').dataset.i : -1;
    if (wi >= 0) {
      hold = { i: wi, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse' };
      if (!hold.mouse) hold.t = setTimeout(() => { if (hold && pts.size === 1) startSel(hold.i); }, 420);
    }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const r = vp.getBoundingClientRect();
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: S.reader.zoom, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top };
      swipe = null;
    } else if (pts.size === 1) swipe = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  vp.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (hold && !selecting()) {
      const moved = Math.hypot(e.clientX - hold.x, e.clientY - hold.y);
      if (hold.mouse && moved > 8 && e.buttons === 1) startSel(hold.i); // мышью — просто протянуть
      else if (!hold.mouse && moved > 10) { clearTimeout(hold.t); hold = null; } // палец поехал раньше — это прокрутка
    }
    if (selecting()) {
      const i = wordAt(e.clientX, e.clientY);
      if (i >= 0 && i !== S.reader.rng.b) { S.reader.rng.b = i; paintRange(); }
      e.preventDefault();
      return;
    }
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomTo(pinch.z * d / pinch.d, pinch.cx, pinch.cy);
      e.preventDefault();
    }
  }, { passive: false });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (hold) { clearTimeout(hold.t); hold = null; }
    if (selecting()) { S._swiped = Date.now(); swipe = null; finishRange(); return; }
    if (pts.size < 2) pinch = null;
    if (swipe && pts.size === 0) {
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      if (S.reader && S.reader.zoom <= 1.02 && Math.abs(dx) > 90 && Math.abs(dy) < 70 && Date.now() - swipe.t < 700) { S._swiped = Date.now(); goPage(dx < 0 ? 1 : -1); }
      swipe = null;
    }
  };
  vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
  vp.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); const r = vp.getBoundingClientRect(); zoomTo(S.reader.zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX - r.left, e.clientY - r.top); } }, { passive: false });
  // жесты Safari на iOS (pinch)
  let gz = 1;
  vp.addEventListener('gesturestart', (e) => { e.preventDefault(); gz = S.reader.zoom; });
  vp.addEventListener('gesturechange', (e) => { e.preventDefault(); zoomTo(gz * e.scale); });
  window.onresize = () => { if (S.view === 'reader') drawPage(); };
}

async function toggleGroup(gi) {
  const R = S.reader, P = R.page, g = R.groups[gi]; if (!g) return;
  const on = !g.items.every((it) => R.open[it.b.id]);
  g.items.forEach((it) => { R.open[it.b.id] = on; });
  if (!on) return drawPage();
  const todo = g.items.map((it) => it.b).filter((b) => !b.ru);
  R.loading = R.loading || {}; todo.forEach((b) => { R.loading[b.id] = true; });
  drawPage();
  let fail = false;
  await Promise.all(todo.map(async (b) => { try { b.ru = (await translate(b.text, trOpts(R.doc))).tr; } catch (e) { fail = true; R.open[b.id] = false; } delete R.loading[b.id]; }));
  if (fail) toast('Нет перевода: проверь интернет');
  if (todo.length) db.put('pages', P);
  if (S.reader === R && R.page === P) drawPage();
}
async function translateAll() {
  const R = S.reader, P = R.page; if (!P) return;
  const all = P.blocks.every((b) => R.open[b.id]);
  if (all) { R.open = {}; drawPage(); return; }
  P.blocks.forEach((b) => { R.open[b.id] = true; });
  drawPage();
  const todo = P.blocks.filter((b) => !b.ru);
  let k = 0;
  const worker = async () => { while (k < todo.length) { const b = todo[k++]; try { b.ru = (await translate(b.text, trOpts(R.doc))).tr; } catch (e) { b.ru = ''; } if (S.reader === R && R.page === P) drawPage(); } };
  await Promise.all([worker(), worker(), worker()]);
  db.put('pages', P);
}

// предложение, в котором стоит слово
function sentenceOf(P, w) {
  const b = P.blocks.find((x) => x.id === w.b);
  if (!b) return w.full || w.t;
  const parts = b.text.match(/[^.!?]+[.!?]*(?:\s+|$)/g) || [b.text];
  const target = (w.full || w.t).replace(/-$/, '');
  return (parts.find((p) => p.includes(target)) || parts.find((p) => p.includes(w.t)) || b.text).trim();
}

// ---------- слово в контексте: отделяемые приставки и фразовые глаголы ----------
const SEP_DE = new Set(['an', 'auf', 'aus', 'ab', 'bei', 'ein', 'fest', 'fort', 'her', 'hin', 'los', 'mit', 'nach', 'vor', 'weg', 'weiter', 'zu', 'zurück', 'zusammen', 'vorbei', 'heraus', 'herein', 'hinaus', 'herum', 'hoch', 'nieder', 'teil', 'statt', 'dar', 'bereit', 'frei', 'kennen', 'kaputt', 'um', 'wieder', 'hinzu', 'hervor', 'entgegen', 'voran', 'voraus', 'zurecht', 'klar', 'heim', 'herunter', 'hinunter', 'herauf', 'hinauf', 'herüber', 'durch']);
const STOP_DE = new Set('der die das den dem des ein eine einen einem einer eines ich du er sie es wir ihr man mich dich sich uns euch ihn ihm ihnen mir dir nicht auch noch schon nur sehr dann denn doch ja nein und oder aber wenn dass weil ob als wie so hier da dort heute morgen jetzt immer nie oft mit von zu in im am an auf aus bei nach vor für über unter um durch gegen ohne bis seit zum zur vom ins beim kein keine mein dein sein unser dieser diese dieses jeder alle viel mehr was wer wo wann warum gestern bald nun gern'.split(' '));
const PART_EN = new Set(['up', 'off', 'out', 'down', 'in', 'on', 'away', 'back', 'over', 'around', 'through', 'along', 'about', 'forward', 'apart', 'aside']);
const EN_VERBS = new Set('back blew blow break breaking breaks bring bringing brings broke brought call called calling calls calm came carried carries carry carrying check checked checking checks clean clear close come comes coming count cross cut cuts cutting did does done drop eat end fall falling falls fell figure figured figures figuring fill filled filling fills find finding finds fit found gave get gets getting give given gives giving go goes going gone got gotten grew grow growing grown grows hand handed hang held hold holding holds hurry join keep keeping keeps kept kick knock lay let lets letting lie lock log look looked looking looks made make makes making mess move pass pay pick picked picking picks plug point pointed pointing points print pull pulled pulling pulls put puts putting ran read ring rule run running runs sat send sending sends sent set sets setting settle shake shakes shaking shook show showed showing shown shows shut sign sit sits sitting slow sort sorted sorting sorts speak speaking speaks split spoke spoken stand standing stands start started starting starts stay stayed step stepped stepping steps stood sum switch switched switches switching take taken takes taking tear think thinking thinks thought threw throw throwing thrown throws tidy took tore torn tried tries try trying turn turned turning turns wake wakes waking wash washed washes washing watch watched watches watching wear wearing wears went wipe woke wore work worked working works worn wrap write writes writing written wrote zip'.split(' '));
const STOP_EN = new Set('the a an i you he she it we they me him her us them my your his its our their this that these those and or but if to of in on at by for with from as is are was were be been not no very so too then there here what who which'.split(' '));
const wclean = (t) => String(t || '').replace(/[^\p{L}\p{N}'’-]/gu, '').replace(/-$/, '');
const PUNCT = /[.,;:!?()–—"„“”»«]/;
function clauseOf(P, i) {
  const w = P.words[i]; if (!w) return [i];
  let groups = [], cur = [];
  if (P.kind === 'text') {
    const para = P.paras.find((x) => x.id === w.b);
    for (const t of (para && para.toks) || []) {
      if (typeof t === 'number') cur.push(t);
      else if (PUNCT.test(t) && cur.length) { groups.push(cur); cur = []; }
    }
  } else {
    P.words.forEach((x, j) => { if (x.b !== w.b) return; if (/^[(„"«]/.test(x.t) && cur.length) { groups.push(cur); cur = []; } cur.push(j); if (/[.,;:!?)"“»]$/.test(x.t)) { groups.push(cur); cur = []; } });
  }
  if (cur.length) groups.push(cur);
  return groups.find((g) => g.includes(i)) || [i];
}
function phraseFor(P, i, lang) {
  const cl = clauseOf(P, i), k = cl.indexOf(i);
  if (cl.length < 2 || k < 0) return null;
  const W = (j) => wclean(P.words[j].full && j === i ? P.words[j].full : P.words[j].t), lc = (j) => W(j).toLowerCase();
  if (lang === 'de') {
    const lastJ = cl[cl.length - 1], last = lc(lastJ);
    if (!SEP_DE.has(last) || cl.length < 3) return null;
    const verbOk = (j, pos) => { const x = W(j); return x && !STOP_DE.has(x.toLowerCase()) && (pos === 0 || !/^\p{Lu}/u.test(x)) && x.length > 1; };
    let verbJ = -1;
    if (i !== lastJ && k <= 2 && verbOk(i, k)) verbJ = i;
    else if (i === lastJ) { for (const pos of [1, 0, 2]) { const j = cl[pos]; if (j != null && j !== i && verbOk(j, pos)) { verbJ = j; break; } } }
    if (verbJ < 0) return null;
    return { verb: W(verbJ), particle: last, phrase: W(verbJ) + ' ' + last, display: W(verbJ) + ' … ' + last, kind: 'sep' };
  }
  if (lang === 'en') {
    const mk = (j, p, d) => ({ verb: W(j), particle: p, phrase: W(j) + ' ' + p, display: d === 1 ? W(j) + ' ' + p : W(j) + ' … ' + p, kind: 'phrasal' });
    // слово → частица после него (рядом — любое слово, через 1–2 слова — только известный глагол)
    if (!STOP_EN.has(lc(i)) && !PART_EN.has(lc(i))) for (let d = 1; d <= 3 && k + d < cl.length; d++) { const p = lc(cl[k + d]); if (PART_EN.has(p) && (d === 1 || EN_VERBS.has(lc(i)))) return mk(i, p, d); }
    // частица → ищем глагол перед ней
    if (PART_EN.has(lc(i)) && k > 0) {
      for (let d = 1; d <= 3 && k - d >= 0; d++) { const j = cl[k - d]; if (EN_VERBS.has(lc(j))) return mk(j, lc(i), d); }
    }
  }
  return null;
}
const plainLk = (raw) => { const w = wclean(raw); return { word: w, lemma: w, article: '', plural: '', parts: [{ text: w, known: true }], abbr: null, isNoun: false }; };

async function pickWord(i) {
  const R = S.reader;
  if (S._swiped && Date.now() - S._swiped < 400) return;
  if (R.rng) { R.rng = null; }
  stopSpeak();
  if (R.sel === i) { R.sel = -1; drawPage(); return; }
  R.sel = i; R.info = null; R.popTr = false; R.popEx = false; R.exText = ''; R.sentRu = '';
  drawPage();
  const w = R.page.words[i];
  const raw = (w.full || w.t).replace(/[„“"»«]/g, '');
  const lang = docLang(R.doc), o = trOpts(R.doc);
  const lk = lang === 'de' ? await lookup(raw) : plainLk(raw);
  const base = lk.isNoun ? lk.lemma : lk.word;
  logEvent({ k: 'w', w: String(base || raw).toLowerCase(), lang, doc: R.doc.id, pg: R.idx + 1 }); readTap();
  const sentence = sentenceOf(R.page, w);
  const ph = phraseFor(R.page, i, lang);
  let tr = { tr: '', dict: [] };
  try { tr = await translate(base, { ...o, dict: true }); } catch (e) { tr = { tr: '—', dict: [], err: true }; }
  if (ph) { try { ph.tr = (await translate(ph.phrase, o)).tr; } catch (e) { ph.tr = ''; } }
  if (R.sel !== i || S.reader !== R) return;
  const useCtx = S.settings.geminiKey && S.settings.ctxGemini !== false;
  R.info = { lk, tr, sentence, raw, ph, ctxLoading: !!useCtx };
  drawPop();
  if (useCtx) {
    try { R.info.ctx = await wordInContext(wclean(raw), sentence, S.settings.geminiKey, S.settings.model, o.sl, o.tl); } catch (e) { console.warn('ctx', e); }
    if (R.sel !== i || S.reader !== R || !R.info) return;
    R.info.ctxLoading = false;
    drawPop();
  }
}

// ---------- чтение книги вслух ----------
function ensurePlayer() {
  if (player) return player;
  player = new BookPlayer({
    loadPage: async (i) => {
      const R = S.reader;
      if (R && R.page && R.idx === i && R.page.kind === 'text' && player && player.doc && player.doc.id === R.doc.id) return R.page;
      const page = await db.get('pages', player.doc.id + ':' + (i + 1));
      if (page && page.kind === 'text') prepText(page);
      return page;
    },
    showPage: (i) => { const R = S.reader; if (R && R.doc.id === player.doc.id && R.idx !== i) { R.open = {}; R.rng = null; R.sel = -1; loadPage(i); } },
    highlight: (pg, sent, word) => { player.hl = sent ? { pg, lo: sent.lo, hi: sent.hi, w: word } : null; paintPlayer(true); },
    onState: () => drawPlayerBar(),
    meta: () => ({ title: player.doc.title, author: player.doc.author }),
    total: () => player.doc.pages,
    lang: () => docLang(player.doc),
    systemVoice: (lang) => pickVoice(lang),
    toast,
  });
  return player;
}
function paintPlayer(scroll) {
  const R = S.reader; if (!R || !player) return;
  const h = player.active && player.doc && player.doc.id === R.doc.id && player.hl && player.hl.pg === R.idx ? player.hl : null;
  document.querySelectorAll('#pgi .tw').forEach((el) => {
    const i = +el.dataset.i, cur = h && i >= h.lo && i <= h.hi ? (i === h.w ? 'w' : 's') : '';
    if ((el.dataset.cur || '') !== cur) { if (cur) el.dataset.cur = cur; else delete el.dataset.cur; }
  });
  if (scroll && h) {
    const el = document.querySelector(`#pgi .tw[data-i="${h.w >= 0 ? h.w : h.lo}"]`), vp = document.getElementById('vp');
    if (el && vp) { const r = el.getBoundingClientRect(), v = vp.getBoundingClientRect(); if (r.top < v.top + 60 || r.bottom > v.bottom - 140) vp.scrollTo({ top: vp.scrollTop + r.top - v.top - v.height * 0.3, behavior: 'smooth' }); }
  }
}
function drawPlayerBar() {
  const host = document.getElementById('plbar'); if (!host) return;
  const R = S.reader;
  if (!player || !player.active || !R || player.doc.id !== R.doc.id) { host.innerHTML = ''; return; }
  host.innerHTML = `<div class="plbar" role="group" aria-label="Чтение вслух">
    <button class="pb" data-act="pl-prev" aria-label="Предыдущее предложение">${I.skipB}</button>
    <button class="pb main" data-act="pl-toggle" aria-label="${player.playing ? 'Пауза' : 'Продолжить'}">${player.playing ? I.pause : I.play}</button>
    <button class="pb" data-act="pl-next" aria-label="Следующее предложение">${I.skipF}</button>
    <button class="pb rate" data-act="pl-rate" aria-label="Скорость">${String(player.rate).replace('.', ',')}×</button>
    <button class="pb" data-act="pl-stop" aria-label="Остановить">${I.stop}</button>
    <button class="pb" data-act="pl-set" aria-label="Голос и скорость">${I.gear}</button>
    ${player.status ? `<div class="plst">${esc(player.status)}</div>` : ''}
  </div>`;
}
function playerSheet() {
  if (!player) return;
  const l = player.lang || 'de';
  openModal(`<h3>Голос чтения</h3><div style="display:flex;flex-direction:column;gap:12px">
    <label class="f">Голос устройства (${LNAME[l].toLowerCase()})<select data-set="voices.${l}">${voiceOptions(l, voicePref(l))}</select></label>
    <div><div style="font-size:14px;font-weight:500;margin-bottom:6px">Скорость</div><div class="speeds">${[0.75, 0.9, 1, 1.15, 1.25, 1.5].map((r) => `<button class="hr" data-act="pl-speed" data-r="${r}" aria-pressed="${player.rate === r}">${String(r).replace('.', ',')}×</button>`).join('')}</div></div>
    <div class="muted">Новый голос включается сразу, с текущего предложения. Чтение работает только при включённом экране.</div>
  </div>`, 'center');
}
async function startReading(fromWord = -1) {
  const R = S.reader; if (!R || R.doc.kind !== 'book') return;
  stopSpeak();
  const p = ensurePlayer();
  p.doc = R.doc;
  R.sel = -1; R.rng = null; drawPage();
  await p.start(R.idx, fromWord);
}

// ---------- выделение фрагмента: зажать слово и провести пальцем ----------
function rangeText(P, a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  let out = '', prevB = null;
  for (let i = lo; i <= hi; i++) {
    const w = P.words[i];
    const t = (w.full && w.full !== w.t && i === hi ? w.full : w.t);
    if (out && out.endsWith('-') && prevB === w.b) out = out.slice(0, -1) + t; // перенос по слогам
    else out += (out ? (prevB !== null && prevB !== w.b ? '\n' : ' ') : '') + t;
    prevB = w.b;
  }
  if (P.kind === 'text') { // в книге берём исходный кусок текста вместе со знаками препинания
    const para = P.paras.find((x) => x.id === P.words[lo].b);
    if (para && P.words[hi].b === para.id) {
      const toks = para.toks; let s = '', on = false;
      for (const t of toks) { if (t === lo) on = true; if (on) s += typeof t === 'number' ? P.words[t].t : t; if (t === hi) break; }
      if (s) out = s;
    }
  }
  return out.replace(/[ \t]+/g, ' ').trim();
}
function paintRange() {
  const R = S.reader; if (!R) return;
  const r = R.rng, lo = r ? Math.min(r.a, r.b) : -1, hi = r ? Math.max(r.a, r.b) : -2;
  document.querySelectorAll('#pgi [data-act="w"]').forEach((el) => { const i = +el.dataset.i; const on = i >= lo && i <= hi; if ((el.dataset.rng === 'true') !== on) el.dataset.rng = on; });
}
function popPos(P, i) {
  if (P.kind === 'text') {
    const span = document.querySelector(`.tw[data-i="${i}"]`), box = document.getElementById('pgi');
    if (!span || !box) return '';
    const sr = span.getBoundingClientRect(), br = box.getBoundingClientRect();
    const vp = document.getElementById('vp').getBoundingClientRect();
    const up = sr.top - vp.top > vp.height * 0.55;
    return `left:min(${Math.max(0, sr.left - br.left)}px, calc(100% - 298px));top:${up ? sr.top - br.top - 6 : sr.bottom - br.top + 6}px;${up ? 'transform:translateY(-100%);' : ''}`;
  }
  const w = P.words[i], below = w.y < P.h * 0.5;
  return `left:min(${pct(w.x, P.w)}, calc(100% - 298px));top:${below ? pct(w.y + w.h + 6, P.h) : pct(w.y - 6, P.h)};${below ? '' : 'transform:translateY(-100%);'}`;
}
function drawRangePop(host) {
  const R = S.reader, P = R.page, r = R.rng;
  const lo = Math.min(r.a, r.b), hi = Math.max(r.a, r.b);
  const anchor = P.kind === 'text' ? hi : (P.words[hi].y < P.h * 0.5 ? hi : lo);
  const saved = S.cards.find((c) => c.type === 'sentence' && c.de === r.text);
  host.innerHTML = `<div class="pop" style="${popPos(P, anchor)}" lang="ru">
    <div class="ph" style="display:block"><div class="rsrc" lang="de">${esc(r.text)}</div></div>
    <div class="box" translate="no">${r.ru ? esc(r.ru) : r.err ? esc(r.err) : 'перевожу…'}</div>
    <div style="padding-top:4px">
      <button class="pa" data-act="rng-save" ${r.ru ? '' : 'disabled'}>${I.lines}${saved ? 'Сохранено в карточки ✓' : 'Сохранить как карточку'}</button>
      <div style="display:flex;gap:4px;border-top:1px solid var(--dark2);margin-top:4px;padding-top:4px">
        <button class="pa c" data-act="rng-speak">${I.speak}Озвучить</button>
        <button class="pa c" data-act="rng-close" aria-label="Закрыть" style="width:44px;flex:none;font-size:18px">×</button>
      </div></div></div>`;
}
async function finishRange() {
  const R = S.reader, P = R.page, r = R.rng; if (!r) return;
  r.done = true; r.text = rangeText(P, r.a, r.b); r.ru = ''; r.err = '';
  logEvent({ k: 'p', len: r.text.length, lang: docLang(R.doc), doc: R.doc.id, pg: R.idx + 1 }); readTap();
  R.sel = -1;
  drawPage();
  try { r.ru = (await translate(r.text, trOpts(R.doc))).tr; } catch (e) { r.err = 'Нет перевода: проверь интернет'; }
  if (S.reader === R && R.rng === r) drawPop();
}
function clearRange() { stopSpeak(); const R = S.reader; if (R && R.rng) { R.rng = null; paintRange(); drawPop(); } }
async function saveRange() {
  const R = S.reader, r = R.rng; if (!r || !r.ru) return;
  const ex = S.cards.find((c) => c.type === 'sentence' && c.de === r.text);
  if (ex) { await db.del('cards', ex.id); S.cards = S.cards.filter((c) => c !== ex); toast('Удалено из карточек'); return drawPop(); }
  const card = { id: uid(), type: 'sentence', lang: docLang(R.doc), tl: nativeL(), de: r.text, ru: r.ru, forms: [], sentence: r.text, docId: R.doc.id, pageN: R.idx + 1, topic: R.doc.topic, set: setNoFor(R.doc.topic), created: Date.now(), srs: newSrs() };
  S.cards.push(card); await db.put('cards', card);
  toast('Сохранено в «' + card.topic + ' ' + card.set + '»'); drawPop();
}

function drawPop() {
  const host = document.getElementById('popHost'); if (!host) return;
  const R = S.reader, P = R.page;
  if (R.rng && R.rng.done) return drawRangePop(host);
  if (R.sel < 0) { host.innerHTML = ''; return; }
  const w = P.words[R.sel], info = R.info;
  const posStyle = popPos(P, R.sel);
  if (!posStyle) return;
  const ctx = info && info.ctx, ph = info && info.ph;
  const head = info ? (ctx && ctx.base ? ctx.base : ph ? ph.display : (info.lk.article ? info.lk.article + ' ' : '') + (info.lk.isNoun ? info.lk.lemma : info.lk.word)) : (w.full || w.t);
  const ru = info ? (ctx && ctx.tr ? ctx.tr : ph && ph.tr ? ph.tr : info.lk.abbr ? info.lk.abbr.ru : info.tr.tr) : 'перевожу…';
  const note = info ? (ctx && ctx.note ? ctx.note : ph && !ctx ? (ph.kind === 'sep' ? 'отделяемая приставка «' + ph.particle + '» в конце предложения' : 'фразовый глагол') : '') : '';
  const single = info && (ctx || ph) && info.tr.tr && info.tr.tr !== ru ? info.tr.tr : '';
  const savedW = info && findWordCard(info);
  const savedS = info && S.cards.find((c) => c.type === 'sentence' && c.de === info.sentence);
  host.innerHTML = `<div class="pop" style="${posStyle}" lang="ru">
    <div class="ph"><b lang="${docLang(R.doc)}" translate="no">${esc(head)}</b><span translate="no">${esc(ru)}</span></div>
    ${note || (info && info.ctxLoading) || single ? `<div class="pnote">${note ? `<span${ctx && ctx.note ? ' translate="no"' : ''}>${esc(note)}</span>` : ''}${single ? `<span class="muted2">${note ? ' · ' : ''}${esc(wclean(info.raw))} = <span translate="no">${esc(single)}</span></span>` : ''}${info && info.ctxLoading ? `<span class="muted2">${note || single ? ' · ' : ''}уточняю по контексту…</span>` : ''}</div>` : ''}
    ${R.popTr ? `<div class="box">${R.sentRu ? esc(R.sentRu) : 'перевожу…'}</div>` : ''}
    ${R.popEx ? `<div class="box ex" style="white-space:pre-line">${R.exText ? esc(R.exText).replace(/^(Смысл|Зміст|Слово):/gm, '<b>$1:</b>') : 'думаю…'}</div>` : ''}
    <div style="padding-top:4px">
      <button class="pa" data-act="pop-saveword" ${info ? '' : 'disabled'}>${I.card}${savedW ? 'Слово сохранено ✓' : 'Сохранить слово как карточку'}</button>
      <button class="pa" data-act="pop-savesent" ${info ? '' : 'disabled'}>${I.lines}${savedS ? 'Предложение сохранено ✓' : 'Сохранить предложение'}</button>
      <button class="pa" data-act="pop-tr">${I.tr}Перевести предложение</button>
      <button class="pa" data-act="pop-ex">${I.bulb}Объяснить проще</button>
      ${R.doc.kind === 'book' ? `<button class="pa" data-act="pl-here">${I.phones}Читать вслух отсюда</button>` : ''}
      <div style="display:flex;gap:4px;border-top:1px solid var(--dark2);margin-top:4px;padding-top:4px">
        <button class="pa c" data-act="pop-speak">${I.speak}Озвучить</button>
        <button class="pa c" data-act="pop-more" ${info ? '' : 'disabled'}>Подробнее</button>
        <button class="pa c" data-act="pop-close" aria-label="Закрыть меню" style="width:44px;flex:none;font-size:18px">×</button>
      </div></div></div>`;
}
function findWordCard(info) {
  const lemma = (info.ctx && info.ctx.base ? info.ctx.base.replace(/^(der|die|das)\s+/i, '') : info.ph ? info.ph.display : info.lk.isNoun ? info.lk.lemma : info.lk.word).toLowerCase();
  return S.cards.find((c) => c.type === 'word' && c.lemma && c.lemma.toLowerCase() === lemma);
}

async function saveWord() {
  const R = S.reader, info = R.info; if (!info) return;
  const ex = findWordCard(info);
  if (ex) { await db.del('cards', ex.id); S.cards = S.cards.filter((c) => c !== ex); toast('Карточка удалена'); drawPage(); return; }
  const lk = info.lk, ctx = info.ctx, ph = info.ph, tl = nativeL();
  let lemma = lk.isNoun ? lk.lemma : lk.word, article = lk.article, de = (lk.article ? lk.article + ' ' : '') + lemma;
  let ru = lk.abbr ? lk.abbr.ru : info.tr.tr, pos = (info.tr.dict && info.tr.dict[0]) ? posRu(info.tr.dict[0].pos, tl) : (lk.isNoun ? posRu('noun', tl) : '');
  if (ctx && ctx.base) { de = ctx.base; ru = ctx.tr || ru; pos = ctx.pos || pos; const m = ctx.base.match(/^(der|die|das)\s+(.+)$/i); if (m) { article = m[1].toLowerCase(); lemma = m[2]; } else { article = ''; lemma = ctx.base; } }
  else if (ph) { de = ph.display; lemma = ph.display; article = ''; ru = ph.tr || ru; pos = posRu('verb', tl); }
  const card = {
    id: uid(), type: 'word', lemma, article, plural: ctx || ph ? '' : lk.plural, lang: docLang(R.doc), tl,
    de, ru,
    alt: (info.tr.dict || []).flatMap((d) => d.terms).filter((t) => t && t !== ru).slice(0, 4),
    pos,
    parts: lk.parts.map((p) => p.text), abbr: lk.abbr ? lk.abbr.full : '',
    sentence: info.sentence, forms: [...new Set([norm(info.raw), norm(lemma), lk.plural ? norm(lk.plural) : ''])].filter(Boolean),
    docId: R.doc.id, pageN: R.idx + 1, topic: R.doc.topic, set: setNoFor(R.doc.topic), created: Date.now(), srs: newSrs()
  };
  S.cards.push(card); await db.put('cards', card);
  toast('Сохранено в «' + card.topic + ' ' + card.set + '»');
  drawPage();
}
async function saveSentence() {
  const R = S.reader, info = R.info; if (!info) return;
  const ex = S.cards.find((c) => c.type === 'sentence' && c.de === info.sentence);
  if (ex) { await db.del('cards', ex.id); S.cards = S.cards.filter((c) => c !== ex); toast('Предложение удалено из карточек'); drawPop(); return; }
  let ru = R.sentRu;
  if (!ru) { try { ru = (await translate(info.sentence, trOpts(R.doc))).tr; } catch (e) { toast('Нет перевода: проверь интернет'); return; } }
  const card = { id: uid(), type: 'sentence', lang: docLang(R.doc), tl: nativeL(), de: info.sentence, ru, forms: [], sentence: info.sentence, docId: R.doc.id, pageN: R.idx + 1, topic: R.doc.topic, set: setNoFor(R.doc.topic), created: Date.now(), srs: newSrs() };
  S.cards.push(card); await db.put('cards', card);
  toast('Предложение сохранено'); drawPop();
}
async function popTranslate() {
  const R = S.reader; R.popTr = !R.popTr; drawPop();
  if (R.popTr && !R.sentRu) {
    const s = R.info ? R.info.sentence : sentenceOf(R.page, R.page.words[R.sel]);
    try { R.sentRu = (await translate(s, trOpts(R.doc))).tr; } catch (e) { R.sentRu = 'Нет перевода: проверь интернет'; }
    drawPop();
  }
}
async function popExplain() {
  const R = S.reader; R.popEx = !R.popEx; drawPop();
  if (R.popEx && !R.exText) {
    const s = R.info ? R.info.sentence : sentenceOf(R.page, R.page.words[R.sel]);
    if (!S.settings.geminiKey) { R.exText = 'Нужен бесплатный ключ Gemini: Библиотека → ⚙︎ Настройки.'; drawPop(); return; }
    const word = R.info ? (R.info.lk.isNoun ? R.info.lk.lemma : R.info.lk.word) : (R.page.words[R.sel].full || R.page.words[R.sel].t);
    try { R.exText = await explain(s, word, S.settings.geminiKey, S.settings.model, docLang(R.doc), nativeL()); } catch (e) { R.exText = 'Не получилось: ' + e.message; }
    drawPop();
  }
}
function wordSheet() {
  const R = S.reader, info = R.info; if (!info) return;
  const lk = info.lk;
  const head = (lk.article ? lk.article + ' ' : '') + (lk.isNoun ? lk.lemma : lk.word);
  const saved = findWordCard(info);
  const dict = (info.tr.dict || []).map((d) => `<div style="margin-top:6px"><span class="muted">${esc(posRu(d.pos))}:</span> ${esc(d.terms.join(', '))}</div>`).join('');
  openModal(`<div class="wordsheet" lang="ru">
    <div style="display:flex;align-items:flex-start;gap:8px"><div style="flex:1;min-width:0">
      <div class="kind">${esc([lk.abbr ? 'сокращение' : '', lk.isNoun ? 'существительное' : '', lk.parts.length > 1 ? 'составное' : ''].filter(Boolean).join(' · ') || 'слово')}</div>
      <div class="head" lang="de">${esc(head)}</div></div>
      <button class="icon-btn" data-act="say" data-t="${esc(lk.isNoun ? (lk.article + ' ' + lk.lemma) : lk.word)}" data-lang="${TTS[docLang(S.reader && S.reader.doc)]}" aria-label="Озвучить" style="background:var(--accent-soft);color:var(--accent-ink)">${I.speak}</button></div>
    ${lk.plural ? `<div class="muted" style="margin-top:4px">мн. ч.: die ${esc(lk.plural)}</div>` : ''}
    <div style="font-size:18px;font-weight:500;margin-top:10px">${esc(lk.abbr ? lk.abbr.ru : info.tr.tr)}</div>
    ${lk.abbr ? `<div class="infobox">Полностью: <b lang="de">${esc(lk.abbr.full)}</b></div>` : ''}
    ${lk.parts.length > 1 ? `<div class="chips">${lk.parts.map((p) => `<span class="chip ${p.known ? '' : 'unk'}" lang="de">${esc(p.text)}</span>`).join('<span class="muted" style="align-self:center">+</span>')}</div>` : ''}
    ${dict ? `<div class="infobox">${dict}</div>` : ''}
    <div class="infobox" lang="de"><span class="muted" lang="ru">В тексте:</span> ${esc(info.sentence)}</div>
    <button class="btn" data-act="pop-saveword" style="width:100%;margin-top:14px">${saved ? 'Сохранено в набор ✓' : 'Сохранить карточку'}</button>
  </div>`, 'side');
}

// ============ УЧЁБА ============
function ring(p) {
  const C = 163.4;
  return `<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="#E2F2D8" stroke-width="7"/><circle cx="32" cy="32" r="26" fill="none" stroke="#5BAE2E" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C * p / 100).toFixed(1)} ${C}" transform="rotate(-90 32 32)"/></svg>`;
}
function renderStudy() {
  const ss = sets();
  const de = S.settings.dir === 'de';
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="wrap" style="gap:0"><h1>Учёба</h1>
      <button class="dirbtn" data-act="dir" translate="no"><span>${de ? NAT_NAME[learnL()] : NAT_NAME[nativeL()]}</span>${I.tr}<span>${de ? NAT_NAME[nativeL()] : NAT_NAME[learnL()]}</span></button>
      <div class="muted" style="text-align:center;margin-top:6px">Показывать слово на этом языке и спрашивать перевод</div></div></div>
    <div class="scroll"><div class="wrap" style="gap:10px">
      ${ss.length ? ss.map((s) => {
        const learned = s.cards.filter(isLearned).length, due = dueCount(s.cards), p = Math.round(learned / s.cards.length * 100);
        return `<button class="setbtn" data-act="set" data-k="${esc(s.key)}"><div style="flex:1;min-width:0"><div class="muted">${words(s.cards.length)}</div><div style="font-size:17px;font-weight:600;margin-top:2px">${esc(setName(s))}</div></div>
          <div class="ring">${ring(p)}<div class="pct">${p}%</div>${due ? `<div class="badge">${due}</div>` : ''}</div></button>`;
      }).join('') : `<div class="empty">Пока нет сохранённых слов.<br>Открой документ в Библиотеке, нажми на слово и выбери «Сохранить слово как карточку».</div>`}
      ${ss.length ? `<button class="btn dark" data-act="exam-pick" style="margin-top:4px">Режим экзамена</button>` : ''}
    </div></div>${nav('study')}</div>`;
}
function setMenu(key) {
  const s = sets().find((x) => x.key === key); if (!s) return;
  const nNew = s.cards.filter(isNew).length, nDue = dueCount(s.cards), nL = s.cards.filter(isLearned).length;
  openModal(`<div class="muted" style="margin-bottom:4px">${esc(setName(s))}</div>
    <button class="menu-item" data-act="play" data-m="learn" data-k="${esc(key)}"><span style="color:#5BAE2E;font-size:22px">▶</span><span><span class="t" style="display:block">Учить</span><span class="s">${words(nNew)} новых</span></span></button>
    <button class="menu-item" data-act="play" data-m="review" data-k="${esc(key)}"><span style="color:#E29A1F;font-size:22px">↻</span><span><span class="t" style="display:block">Повторить</span><span class="s">${nDue ? 'сегодня ' + words(nDue) : 'на сегодня всё повторено'}</span></span></button>
    <button class="menu-item" data-act="play" data-m="check" data-k="${esc(key)}"><span style="color:#D4B41C;font-size:22px">✓</span><span><span class="t" style="display:block">Проверить выученные</span><span class="s">${words(nL)}</span></span></button>
    <button class="menu-item" data-act="play" data-m="list" data-k="${esc(key)}"><span style="font-size:22px">☰</span><span class="t">Обзор слов</span></button>
    <button class="menu-item" data-act="games" data-k="${esc(key)}"><span style="color:#5B6BD6;font-size:22px">◆</span><span class="t">Одной игрой</span></button>
    <button class="menu-item" data-act="play" data-m="auto" data-k="${esc(key)}"><span style="font-size:22px">♪</span><span><span class="t" style="display:block">Автопроигрывание</span><span class="s">слово, пауза, перевод — для дороги</span></span></button>`, 'center');
}
function gamesMenu(key) {
  openModal(`<div class="muted" style="margin-bottom:4px">Одной игрой</div>
    <button class="menu-item" data-act="play" data-m="pairs" data-k="${esc(key)}"><span class="t">Создай пару</span></button>
    <button class="menu-item" data-act="play" data-m="guess" data-k="${esc(key)}"><span class="t">Догадайся</span></button>
    <button class="menu-item" data-act="play" data-m="recall" data-k="${esc(key)}"><span class="t">Вспомни</span></button>
    <button class="menu-item" data-act="play" data-m="artikel" data-k="${esc(key)}"><span class="t">der / die / das</span></button>
    <button class="menu-item" data-act="set" data-k="${esc(key)}"><span class="s">← Назад</span></button>`, 'center');
}
function examPick() {
  const ss = sets();
  openModal(`<h3>Режим экзамена</h3><div class="muted" style="margin-bottom:8px">Выбери наборы: проверка без подсказок, в конце — результат и список ошибок.</div>
    ${ss.map((s) => `<label class="menu-item" style="cursor:pointer"><input type="checkbox" class="exs" value="${esc(s.key)}" checked style="width:22px;height:22px"><span class="t">${esc(setName(s))}</span><span class="s" style="margin-left:auto">${s.cards.length}</span></label>`).join('')}
    <button class="btn" data-act="exam-go" style="width:100%;margin-top:12px">Начать</button>`, 'center');
}

const front = (c) => (S.settings.dir === 'de' ? c.de : c.ru);
const backOf = (c) => (S.settings.dir === 'de' ? c.ru : c.de);

function play(mode, key, cardsOverride) {
  const s = key ? sets().find((x) => x.key === key) : null;
  let pool = cardsOverride || (s ? s.cards : []);
  const title = s ? setName(s) : 'Экзамен';
  let q;
  if (mode === 'learn') q = pool.filter(isNew).slice(0, 15);
  else if (mode === 'review') q = shuffle(pool.filter((c) => isDue(c)));
  else if (mode === 'check') q = shuffle(pool.filter(isLearned)).slice(0, 25);
  else if (mode === 'recall') q = shuffle(pool).slice(0, 20);
  else if (mode === 'artikel') q = shuffle(pool.filter((c) => c.article && cardLang(c) === 'de')).slice(0, 20);
  else if (mode === 'pairs') q = shuffle(pool.filter((c) => c.type === 'word')).slice(0, 25);
  else if (mode === 'guess' || mode === 'exam') q = shuffle(pool).slice(0, mode === 'exam' ? 40 : 20);
  else q = pool;
  if (mode !== 'list' && !q.length) { toast(mode === 'review' ? 'На сегодня всё повторено' : mode === 'learn' ? 'Новых слов нет' : mode === 'artikel' ? 'В наборе нет существительных с артиклем' : 'Здесь пока нечего тренировать'); return; }
  if (mode === 'pairs' && q.length < 2) { toast('Для игры нужно хотя бы 2 слова'); return; }
  S.game = { mode, key, title, q, i: 0, pool, flipped: false, errors: [], right: 0, round: null, answered: null };
  if (mode === 'pairs') newPairsRound();
  go('game');
  if (mode === 'auto') runAutoplay();
}

async function applyGrade(card, g) {
  card.srs = grade(card.srs, g);
  markStudyDay();
  await db.put('cards', card);
}

function renderGame() {
  const G = S.game;
  const total = G.mode === 'pairs' ? G.q.length : G.q.length;
  const done = G.mode === 'pairs' ? (G.doneCount || 0) : G.i;
  const titles = { learn: 'Учить', review: 'Повторить', check: 'Проверить выученные', list: 'Обзор слов', pairs: 'Создай пару', guess: 'Догадайся', recall: 'Вспомни', artikel: 'der / die / das', exam: 'Экзамен', auto: 'Автопроигрывание' };
  const top = `<div class="rhead"><button class="icon-btn" data-act="game-exit" aria-label="Назад">${I.back}</button><div class="title">${titles[G.mode]} · ${esc(G.title)}</div>${G.mode !== 'list' ? `<div class="muted" style="padding-right:8px">${Math.min(done, total)} / ${total}</div>` : ''}</div>
    ${G.mode !== 'list' ? `<div class="gbar"><div style="width:${total ? done / total * 100 : 0}%"></div></div>` : ''}`;
  let body = '';
  if (G.mode === 'list') {
    body = `<div class="scroll"><div class="wrap"><div class="section wordlist">${G.pool.map((c) => {
      const lv = Math.min(1, (c.srs?.interval || 0) / 21);
      return `<div class="wl"><span class="bar"><i style="height:${lv * 100}%"></i></span><div style="flex:1;min-width:0"><div lang="de" style="font-weight:500">${esc(c.de)}</div><div class="muted">${esc(c.ru)}</div></div><button class="icon-btn" data-act="say" data-t="${esc(c.de)}" data-lang="${TTS[cardLang(c)]}" aria-label="Озвучить">${I.speak}</button></div>`;
    }).join('')}</div></div></div>`;
  } else if (G.i >= G.q.length && G.mode !== 'pairs' || G.mode === 'pairs' && G.finished) {
    const wrong = G.errors;
    body = `<div class="flash"><div class="flashcard"><div class="big">${G.mode === 'exam' ? Math.round(G.right / G.q.length * 100) + '%' : 'Готово!'}</div>
      <div class="small">${G.mode === 'exam' || G.mode === 'guess' || G.mode === 'artikel' ? 'Правильно: ' + G.right + ' из ' + G.q.length : 'Пройдено: ' + words(G.q.length)}</div>
      ${wrong.length ? `<div style="text-align:left;width:100%;margin-top:8px"><div class="muted">Ошибки:</div>${wrong.map((c) => `<div style="margin-top:4px"><b lang="de">${esc(c.de)}</b> — ${esc(c.ru)}</div>`).join('')}</div>` : ''}
      </div><button class="btn" data-act="game-exit" style="min-width:200px">Готово</button></div>`;
  } else if (G.mode === 'learn' || G.mode === 'review' || G.mode === 'check' || G.mode === 'recall') {
    const c = G.q[G.i];
    body = `<div class="flash"><button class="flashcard" data-act="flip">
      <div class="big" lang="${S.settings.dir === 'de' ? 'de' : 'ru'}">${esc(front(c))}</div>
      ${G.flipped ? `<div translate="no" style="font-size:20px;font-weight:500" lang="${S.settings.dir === 'de' ? 'ru' : 'de'}">${esc(backOf(c))}</div>${c.plural ? `<div class="small" lang="de">мн. ч.: die ${esc(c.plural)}</div>` : ''}${c.type === 'word' && c.sentence ? `<div class="small" lang="de" style="font-style:italic">${esc(c.sentence)}</div>` : ''}` : '<div class="small">нажми, чтобы перевернуть</div>'}
    </button>
    <button class="icon-btn" data-act="say" data-t="${esc(c.de)}" data-lang="${TTS[cardLang(c)]}" aria-label="Озвучить" style="background:#fff">${I.speak}</button>
    ${G.flipped ? `<div class="grades"><button class="g0" data-act="g" data-g="0">Не помню</button><button class="g1" data-act="g" data-g="1">Трудно</button><button class="g2" data-act="g" data-g="2">Помню</button><button class="g3" data-act="g" data-g="3">Легко</button></div>` : `<button class="btn" data-act="flip" style="min-width:220px">Показать ответ</button>`}</div>`;
  } else if (G.mode === 'guess' || G.mode === 'exam') {
    const c = G.q[G.i];
    if (!G.opts) {
      const others = shuffle(G.pool.filter((x) => x.id !== c.id && backOf(x) !== backOf(c))).slice(0, 3);
      G.opts = shuffle([c, ...others]);
    }
    body = `<div class="flash"><div class="flashcard" style="min-height:160px"><div class="big">${esc(front(c))}</div></div>
      <div class="options">${G.opts.map((o) => {
        const st = G.answered ? (o.id === c.id ? 'ok' : (G.answered === o.id ? 'bad' : '')) : '';
        return `<button data-act="opt" data-id="${o.id}" data-st="${st}" ${G.answered ? 'disabled' : ''}>${esc(backOf(o))}</button>`;
      }).join('')}</div>
      ${G.answered ? `<button class="btn" data-act="next" style="min-width:220px">Дальше</button>` : ''}</div>`;
  } else if (G.mode === 'artikel') {
    const c = G.q[G.i];
    const bare = c.lemma || c.de.replace(/^(der|die|das)\s+/, '');
    body = `<div class="flash"><div class="flashcard" style="min-height:160px"><div class="big" lang="de">___ ${esc(bare)}</div><div class="small">${esc(c.ru)}</div></div>
      <div class="grades" style="grid-template-columns:repeat(3,minmax(0,1fr))">${['der', 'die', 'das'].map((a) => {
        const st = G.answered ? (a === c.article ? 'g2' : (G.answered === a ? 'g0' : '')) : 'g3';
        return `<button class="${st}" data-act="art" data-a="${a}" ${G.answered ? 'disabled' : ''} style="font-size:20px">${a}</button>`;
      }).join('')}</div>
      ${G.answered ? `<button class="btn" data-act="next" style="min-width:220px">Дальше</button>` : ''}</div>`;
  } else if (G.mode === 'pairs') {
    const R = G.round;
    body = `<div class="pairs">${R.cells.map((cell, k) => `<button class="pc" data-act="pc" data-k="${k}" data-st="${cell.st}" lang="${cell.side === 'de' ? 'de' : 'ru'}">${esc(cell.text)}</button>`).join('')}</div>`;
  } else if (G.mode === 'auto') {
    const c = G.q[G.i];
    body = `<div class="flash"><div class="flashcard"><div class="big" lang="de">${esc(c.de)}</div><div translate="no" style="font-size:20px">${G.showRu ? esc(c.ru) : '&nbsp;'}</div></div>
      <button class="btn dark" data-act="game-exit" style="min-width:200px">Стоп</button></div>`;
  }
  $app.innerHTML = `<div class="screen game">${top}${body}</div>`;
}

function newPairsRound() {
  const G = S.game;
  const start = G.roundStart || 0;
  const batch = G.q.slice(start, start + 5);
  if (!batch.length) { G.finished = true; return; }
  const left = batch.map((c) => ({ id: c.id, side: 'de', text: c.de }));
  const right = shuffle(batch.map((c) => ({ id: c.id, side: 'ru', text: c.ru })));
  const cells = [];
  left.forEach((l, k) => { cells.push({ ...l, st: '' }); cells.push({ ...right[k], st: '' }); });
  G.round = { cells, sel: -1, bad: {}, ok: 0, size: batch.length };
  G.roundStart = start + 5;
}
async function tapPair(k) {
  const G = S.game, R = G.round, cell = R.cells[k];
  if (cell.st === 'ok') return;
  R.cells.forEach((c) => { if (c.st === 'bad') c.st = ''; });
  if (R.sel < 0 || R.cells[R.sel].side === cell.side) { if (R.sel >= 0) R.cells[R.sel].st = ''; R.sel = k; cell.st = 'sel'; renderGame(); return; }
  const other = R.cells[R.sel];
  if (other.id === cell.id) {
    other.st = cell.st = 'ok'; R.ok++; G.doneCount = (G.doneCount || 0) + 1;
    const card = G.q.find((c) => c.id === cell.id);
    if (!R.bad[cell.id]) { G.right++; await applyGrade(card, 2); } else { await applyGrade(card, 0); if (!G.errors.includes(card)) G.errors.push(card); }
  } else {
    other.st = cell.st = 'bad'; R.bad[other.id] = R.bad[cell.id] = true;
  }
  R.sel = -1;
  renderGame();
  if (R.ok === R.size) setTimeout(() => { newPairsRound(); renderGame(); }, 500);
}

let autoStop = false;
async function runAutoplay() {
  autoStop = false;
  const G = S.game;
  while (!autoStop && S.game === G) {
    if (G.i >= G.q.length) G.i = 0;
    const c = G.q[G.i]; G.showRu = false; renderGame();
    await speak(c.de, TTS[cardLang(c)]); if (autoStop) break;
    await new Promise((r) => setTimeout(r, 1500)); if (autoStop) break;
    G.showRu = true; renderGame();
    await speak(c.ru, TTS[cardTl(c)]); if (autoStop) break;
    await new Promise((r) => setTimeout(r, 1800));
    G.i++;
  }
}
function stopAutoplay() { autoStop = true; if ('speechSynthesis' in window) speechSynthesis.cancel(); }

// ============ РАЗГОВОР ============
// Рассказываешь вслух → Gemini расшифровывает, исправляет и объясняет → пробуешь ещё раз → карточки из ошибок
const TALK_TOPICS = ['Мой день', 'Работа и учёба', 'Выходные', 'Планы на будущее', 'Любимая еда', 'Путешествие'];
const BUILD = 'v20.3'; // метка версии: видно, что открыта свежая сборка
const TALK_MAX = 180; // секунд записи
let talkTimer = 0;
function fmtSec(t) { t = Math.max(0, Math.floor(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
// подсветка фрагментов в тексте (без пересечений)
function markFrags(text, frags, cls) {
  const marks = [];
  const low = text.toLowerCase();
  for (const f of frags) {
    if (!f) continue;
    let from = 0, at = -1;
    while ((at = low.indexOf(f.toLowerCase(), from)) >= 0) {
      if (!marks.some((m) => at < m.b && at + f.length > m.a)) { marks.push({ a: at, b: at + f.length }); break; }
      from = at + 1;
    }
  }
  marks.sort((x, y) => x.a - y.a);
  let out = '', pos = 0;
  for (const m of marks) { out += esc(text.slice(pos, m.a)) + `<mark class="${cls}">${esc(text.slice(m.a, m.b))}</mark>`; pos = m.b; }
  return out + esc(text.slice(pos));
}
function talkAttemptHtml(at, n, last) {
  const L = learnL();
  const errs = at.errors;
  return `<div class="talk-att">
    ${at.feedback ? `<div class="talk-fb" translate="no">${esc(at.feedback)}</div>` : ''}${at.sec ? `<div class="muted" translate="no" style="margin-top:6px">Проверено за ${at.sec} с · ${esc(at.model || '')}</div>` : ''}
    ${at.fixed && at.fixed.length ? `<div class="talk-fixed">${at.fixed.map((f) => `<span class="chip ok" lang="${L}">✓ ${esc(f)}</span>`).join('')}</div>` : ''}
    <div class="talk-lbl">Что прозвучало</div>
    <div class="talk-txt" lang="${L}">${at.heard ? markFrags(at.heard, errs.map((e) => e.wrong), 'bad') : '<span class="muted">Речь не распознана. Попробуй говорить ближе к микрофону.</span>'}</div>
    ${at.corrected ? `<div class="talk-lbl" style="display:flex;align-items:center;justify-content:space-between">Как правильно<button class="icon-btn" data-act="say" data-t="${esc(at.corrected)}" data-lang="${TTS[L]}" aria-label="Озвучить" style="width:36px;height:36px;margin:-8px -6px -8px 0">${I.speak}</button></div>
    <div class="talk-txt good" lang="${L}">${markFrags(at.corrected, errs.map((e) => e.right), 'ok')}</div>` : ''}
    ${errs.length ? `<div class="talk-lbl">Ошибки: ${errs.length}</div>${errs.map((e) => `<div class="talk-err"><div lang="${L}"><s>${esc(e.wrong)}</s> → <b>${esc(e.right)}</b></div><div class="muted" translate="no">${e.rule ? `<b>${esc(e.rule)}.</b> ` : ''}${esc(e.why)}</div></div>`).join('')}` : (at.heard ? '<div class="talk-lbl" style="color:var(--green-ink)">Ошибок нет — отлично!</div>' : '')}
  </div>`;
}
function renderTalk() {
  const T = S.talk, key = S.settings.geminiKey;
  const n = T.attempts.length, last = T.attempts[n - 1];
  const pending = talkPendingCards().length;
  let body;
  if (!key) {
    body = `<div class="empty">Для разговорного тренинга нужен бесплатный ключ Gemini.<br>Его можно получить в Google AI Studio и вставить в настройках.</div><button class="btn" data-act="nav" data-v="settings">Открыть настройки</button>`;
  } else if (!talk.canRecord()) {
    body = `<div class="empty">Этот браузер не умеет записывать звук. Открой приложение в Chrome или Safari.</div>`;
  } else {
    const intro = !n ? `<section class="section" style="padding:14px 16px">
        <div style="font-weight:600;margin-bottom:4px">Расскажи что-нибудь вслух</div>
        <div class="muted">Мысль, историю или как прошёл день — как получится. ИИ исправит ошибки и объяснит их, потом попробуешь рассказать ещё раз.</div>
        <label class="f" style="margin-top:12px">О чём расскажешь? (необязательно)<input type="text" id="talkTopic" value="${esc(T.topic)}" placeholder="например, Мой день"></label>
        <div class="chips">${TALK_TOPICS.map((t) => `<button class="chip" data-act="talk-topic" data-t="${esc(t)}" style="border:0">${esc(t)}</button>`).join('')}</div>
      </section>` : '';
    const prev = T.attempts.slice(0, -1).map((at, i) => `<details class="section talk-old"><summary>Попытка ${i + 1} · ошибок: ${at.errors.length}</summary>${talkAttemptHtml(at, i + 1, false)}</details>`).reverse().join('');
    const res = last ? `<section class="section" style="padding:14px 16px"><h2 style="margin-bottom:6px">Попытка ${n}${T.topic ? ' · ' + esc(T.topic) : ''}</h2>${talkAttemptHtml(last, n, true)}
        <div class="row2" style="margin-top:14px">${pending ? `<button class="btn ghost small" data-act="talk-save">Карточки из ошибок: ${pending}</button>` : (T.saved.length ? `<button class="btn ghost small" disabled>Карточки сохранены ✓</button>` : '')}<button class="btn ghost small" data-act="talk-new">Новая история</button></div>
      </section>${prev}` : '';
    const rec = T.phase === 'rec', busy = T.phase === 'busy';
    const label = rec ? `Говори… <span id="talkSec">${fmtSec((Date.now() - T.recStart) / 1000)}</span> · нажми, чтобы закончить` : busy ? 'Слушаю и проверяю…' : n ? 'Расскажи то же самое ещё раз' : 'Нажми и говори';
    const micBox = `<div class="talk-mic-box"><button class="talk-mic" data-act="talk-mic" data-st="${T.phase}" ${busy ? 'disabled' : ''} aria-label="${rec ? 'Закончить запись' : 'Начать запись'}">${busy ? '<span class="spin"></span>' : rec ? '<span class="sq"></span>' : I.navTalk}</button><div class="muted" style="text-align:center">${label}</div>${T.err ? `<div class="talk-errmsg">${esc(T.err)}</div>${T.trace ? `<pre class="talk-trace" translate="no">${esc(T.trace)}</pre>` : ''}` : ''}</div>`;
    body = n ? micBox + res + chatHtml() : intro + micBox;
  }
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="wrap" style="gap:0"><div class="sub">Тренинг речи · ${LNAME[learnL()]}</div><h1>Разговор</h1></div></div>
    <div class="scroll"><div class="wrap">${body}</div></div>
    ${nav('talk')}</div>`;
  const inp = document.getElementById('talkTopic');
  if (inp) inp.oninput = () => { T.topic = inp.value; };
  const cq = document.getElementById('talkQ');
  if (cq) { cq.oninput = () => { T.q = cq.value; }; cq.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); chatSend(); } }; }
}
// ---- продолжение разговора с учителем ----
const CHAT_Q = ['Как сказать по-другому?', 'Приведи примеры', 'Объясни ошибки подробнее'];
let chatTimer = 0;
const ICON_SEND = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const chatMsgHtml = (m) => `<div class="chat-m ${m.r}" translate="no">${esc(m.t)}</div>`;
function chatMicIcon(ph) { return ph === 'rec' ? '<span class="sq"></span>' : I.navTalk; }
function chatHtml() {
  const T = S.talk, off = T.chatPhase === 'busy';
  return `<section class="section" style="padding:14px 16px" id="talkChatSec">
    <h2 style="margin-bottom:4px">Спросить учителя</h2>
    <div class="muted">Уточни момент, попроси сказать по-другому или привести примеры — можно писать или говорить.</div>
    ${T.chat.length ? '' : `<div class="chips" id="talkChips">${CHAT_Q.map((q) => `<button class="chip" data-act="chat-q" data-t="${esc(q)}" style="border:0">${esc(q)}</button>`).join('')}</div>`}
    <div id="talkChat">${T.chat.map(chatMsgHtml).join('')}${off ? '<div class="chat-m ai wait" translate="no">…</div>' : ''}</div>
    <div class="talk-errmsg" id="talkChatErr" style="text-align:left;margin-top:8px">${esc(T.chatErr)}</div>
    <div class="chat-in"><input type="text" id="talkQ" value="${esc(T.q)}" placeholder="Вопрос или продолжение…" enterkeyhint="send" autocomplete="off" ${off ? 'disabled' : ''}>
      <button class="icon-btn chat-mic" data-act="chat-mic" data-st="${T.chatPhase}" aria-label="Сказать голосом" ${off ? 'disabled' : ''}>${chatMicIcon(T.chatPhase)}</button>
      <button class="icon-btn chat-send" data-act="chat-send" aria-label="Отправить" ${off ? 'disabled' : ''}>${ICON_SEND}</button></div>
  </section>`;
}
function chatUpdate() {
  const T = S.talk, box = document.getElementById('talkChat'); if (!box) return;
  const off = T.chatPhase === 'busy';
  box.innerHTML = T.chat.map(chatMsgHtml).join('') + (off ? '<div class="chat-m ai wait" translate="no">…</div>' : '');
  const chips = document.getElementById('talkChips'); if (chips && T.chat.length) chips.remove();
  const mic = document.querySelector('.chat-mic'); if (mic) { mic.dataset.st = T.chatPhase; mic.innerHTML = chatMicIcon(T.chatPhase); mic.disabled = off; mic.setAttribute('aria-label', T.chatPhase === 'rec' ? 'Остановить запись' : 'Сказать голосом'); }
  const send = document.querySelector('.chat-send'); if (send) send.disabled = off;
  const q = document.getElementById('talkQ'); if (q) { q.disabled = off; if (!off && !T.chatErr && T.chatPhase === 'idle' && document.activeElement !== q && !T.q) q.value = ''; }
  const er = document.getElementById('talkChatErr'); if (er) er.textContent = T.chatErr || '';
  const last = box.lastElementChild; if (last) last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function talkErrText(e) {
  return e.message === 'short' ? 'Слишком коротко — скажи чуть больше.' : e.status === 429 ? 'Лимит Gemini исчерпан. Подожди минуту и попробуй снова.' : e.status === 400 || e.status === 403 ? 'Gemini не принял запрос. Проверь ключ в настройках.' : 'Учитель не смог ответить. Проверь интернет и попробуй ещё раз.';
}
async function chatAsk(text, b64) {
  const T = S.talk;
  if (T.chatPhase === 'busy' || !T.attempts.length) return;
  if (T.phase !== 'idle') return toast('Сначала закончи основную запись');
  T.chatErr = '';
  const msg = { r: 'me', t: text || '🎤 …' };
  const hist = T.chat.slice(-8);
  T.chat.push(msg); T.chatPhase = 'busy'; chatUpdate();
  try {
    const r = await talk.chatTurn({ key: S.settings.geminiKey, learn: learnL(), native: nativeL(), topic: T.topic.trim(), attempts: T.attempts, history: hist, text, b64 });
    if (b64) msg.t = r.you || '🎤 (не распознано)';
    T.chat.push({ r: 'ai', t: r.reply || '…' });
  } catch (e) {
    console.warn(e);
    T.chat.pop(); T.chatErr = talkErrText(e);
    if (!b64) { T.q = text; const q = document.getElementById('talkQ'); if (q) q.value = text; } // вопрос не теряем
  }
  T.chatPhase = 'idle'; chatUpdate();
}
function chatSend() {
  const q = document.getElementById('talkQ'); if (!q) return;
  const text = q.value.trim(); if (!text) return;
  q.value = ''; S.talk.q = '';
  chatAsk(text);
}
async function chatMic() {
  const T = S.talk;
  if (T.chatPhase === 'busy') return;
  if (T.phase !== 'idle') return toast('Сначала закончи основную запись');
  if (T.chatPhase !== 'rec') {
    T.chatErr = ''; stopSpeak(); if (player && player.playing) player.pause();
    try { await talk.startRec(); } catch (e) { T.chatErr = 'Нет доступа к микрофону. Разреши его в настройках браузера.'; return chatUpdate(); }
    T.chatPhase = 'rec'; clearTimeout(chatTimer);
    chatTimer = setTimeout(() => { if (S.talk.chatPhase === 'rec') chatMic(); }, 90000);
    return chatUpdate();
  }
  clearTimeout(chatTimer);
  T.chatPhase = 'busy'; chatUpdate();
  try {
    const blob = await talk.stopRec();
    const { b64, seconds } = await talk.toWavBase64(blob);
    if (seconds < 0.8) throw new Error('short');
    T.chatPhase = 'idle';
    return chatAsk('', b64);
  } catch (e) {
    console.warn(e); T.chatErr = talkErrText(e); T.chatPhase = 'idle'; chatUpdate();
  }
}
function talkLeave() { clearInterval(talkTimer); clearTimeout(chatTimer); const T = S.talk; if (T.phase === 'rec' || T.chatPhase === 'rec') { talk.cancelRec(); T.phase = 'idle'; if (T.chatPhase === 'rec') T.chatPhase = 'idle'; } }
async function talkMic() {
  const T = S.talk;
  if (T.phase === 'busy') return;
  if (T.chatPhase !== 'idle' && T.phase !== 'rec') return toast('Сначала закончи вопрос учителю');
  if (T.phase !== 'rec') {
    T.err = ''; T.trace = '';
    stopSpeak(); if (player && player.playing) player.pause();
    try { await talk.startRec(); }
    catch (e) { T.err = 'Нет доступа к микрофону. Разреши его в настройках браузера.'; return renderTalk(); }
    T.phase = 'rec'; T.recStart = Date.now();
    clearInterval(talkTimer);
    talkTimer = setInterval(() => {
      const sec = (Date.now() - T.recStart) / 1000;
      const el = document.getElementById('talkSec'); if (el) el.textContent = fmtSec(sec);
      if (sec >= TALK_MAX) talkMic();
    }, 500);
    return renderTalk();
  }
  clearInterval(talkTimer);
  T.phase = 'busy'; renderTalk();
  try {
    const blob = await talk.stopRec();
    const { b64, seconds } = await talk.toWavBase64(blob);
    if (seconds < 1.5) throw new Error('short');
    const prev = T.attempts[T.attempts.length - 1] || null;
    const at = await talk.checkSpeech({ b64, key: S.settings.geminiKey, learn: learnL(), native: nativeL(), topic: T.topic.trim(), prev });
    at.at = Date.now(); at.sec = Math.round(talk.lastInfo.ms / 1000); at.model = talk.lastInfo.model;
    T.attempts.push(at);
    await talkLog();
    if (T.attempts.length >= 2) await talkSaveCards(false); // после повторной попытки — карточки сами
  } catch (e) {
    console.warn(e);
    T.err = e.message === 'short' ? 'Слишком коротко — расскажи хотя бы пару предложений.' : e.status === 429 ? 'Лимит Gemini исчерпан. Подожди минуту и попробуй снова.' : e.status === 400 || e.status === 403 ? 'Gemini не принял запрос. Проверь ключ в настройках.' : 'Не получилось проверить запись. Проверь интернет и попробуй ещё раз.';
    T.trace = (e.trace || [String(e.message || e)]).join('\n');
  }
  T.phase = 'idle';
  if (S.view === 'talk') renderTalk();
}
// ошибки всех попыток, которых ещё нет среди карточек
function talkPendingCards() {
  const seen = new Set(S.cards.map((c) => c.de));
  const out = [];
  for (const at of S.talk.attempts) for (const e of at.errors) {
    const de = e.sentence || e.right;
    if (!de || !e.tr || seen.has(de)) continue;
    seen.add(de); out.push(e);
  }
  return out;
}
async function talkSaveCards(manual) {
  const list = talkPendingCards();
  if (!list.length) { if (manual) toast('Новых ошибок для карточек нет'); return; }
  const topic = 'Разговор';
  for (const e of list) {
    const de = e.sentence || e.right;
    const card = { id: uid(), type: 'sentence', lang: learnL(), tl: nativeL(), de, ru: e.tr, note: (e.wrong ? '✗ ' + e.wrong + ' → ✓ ' + e.right + '. ' : '') + (e.rule ? e.rule + ': ' : '') + e.why, forms: [], sentence: de, topic, set: setNoFor(topic), created: Date.now(), srs: newSrs(), src: 'talk' };
    S.cards.push(card); await db.put('cards', card);
    S.talk.saved.push(card.id);
  }
  toast('Карточки из ошибок: ' + list.length + ' → «' + topic + '»');
  if (S.view === 'talk') renderTalk();
}
// журнал занятий — пригодится для недельного отчёта
async function talkLog() {
  const T = S.talk, at = T.attempts[T.attempts.length - 1];
  const log = (await db.kvGet('talklog').catch(() => null)) || [];
  log.push({ d: at.at, topic: T.topic.trim(), n: T.attempts.length, lang: learnL(), sec: 0, errors: at.errors.map((e) => ({ rule: e.rule, topic: e.topic, wrong: e.wrong, right: e.right })) });
  await db.kvSet('talklog', log.slice(-300)).catch(() => {});
  at.errors.forEach((e) => logEvent({ k: 's', tp: e.topic || 'other', n: T.attempts.length, lang: learnL() }));
  if (at.fixed && at.fixed.length) logEvent({ k: 'f', n: at.fixed.length, lang: learnL() });
}

// ============ СЛОВАРЬ ============
function renderWords() {
  const q = S.wordsQuery.trim().toLowerCase();
  const list = [...S.cards].sort((a, b) => b.created - a.created).filter((c) => !q || c.de.toLowerCase().includes(q) || (c.ru || '').toLowerCase().includes(q));
  $app.innerHTML = `<div class="screen">
    <div class="head"><div class="wrap" style="gap:10px"><div class="headrow"><button class="icon-btn" data-act="nav" data-v="library" aria-label="Назад в библиотеку" style="margin-left:-10px">${I.back}</button><h1>Словарь</h1></div><input type="search" id="wq" placeholder="Поиск по-немецки или по-русски" value="${esc(S.wordsQuery)}"></div></div>
    <div class="scroll"><div class="wrap">${list.length ? `<div class="section wordlist">${list.map((c) => `<button class="wl" data-act="card" data-id="${c.id}"><div style="flex:1;min-width:0"><div lang="de" style="font-weight:500">${esc(c.de)}</div><div class="muted">${esc(c.ru)} · ${esc(c.topic)} ${c.set}</div></div>${I.chev}</button>`).join('')}</div>` : `<div class="empty">${q ? 'Ничего не найдено' : 'Сохранённые слова и предложения появятся здесь.'}</div>`}</div></div>
    ${nav('library')}</div>`;
  const inp = document.getElementById('wq');
  inp.oninput = () => { S.wordsQuery = inp.value; const pos = inp.selectionStart; renderWords(); const n = document.getElementById('wq'); n.focus(); n.setSelectionRange(pos, pos); };
}
function cardSheet(id) {
  const c = S.cards.find((x) => x.id === id); if (!c) return;
  const doc = S.docs.find((d) => d.id === c.docId);
  openModal(`<div class="wordsheet" lang="ru"><div style="display:flex;gap:8px;align-items:flex-start"><div style="flex:1;min-width:0"><div class="kind">${esc(c.type === 'sentence' ? 'предложение' : (c.pos || 'слово'))} · ${esc(c.topic)} ${c.set}</div><div class="head" lang="de" style="font-size:${c.type === 'sentence' ? 17 : 22}px">${esc(c.de)}</div></div>
    <button class="icon-btn" data-act="say" data-t="${esc(c.de)}" data-lang="${TTS[cardLang(c)]}" aria-label="Озвучить" style="background:var(--accent-soft);color:var(--accent-ink)">${I.speak}</button></div>
    ${c.plural ? `<div class="muted" style="margin-top:4px">мн. ч.: die ${esc(c.plural)}</div>` : ''}
    <div translate="no" style="font-size:17px;font-weight:500;margin-top:10px">${esc(c.ru)}</div>
    ${c.alt && c.alt.length ? `<div class="muted" style="margin-top:4px">также: ${esc(c.alt.join(', '))}</div>` : ''}
    ${c.abbr ? `<div class="infobox">Полностью: <b lang="de">${esc(c.abbr)}</b></div>` : ''}
    ${c.parts && c.parts.length > 1 ? `<div class="chips">${c.parts.map((p) => `<span class="chip" lang="de">${esc(p)}</span>`).join('<span class="muted" style="align-self:center">+</span>')}</div>` : ''}
    ${c.type === 'word' && c.sentence ? `<div class="infobox" lang="de">${esc(c.sentence)}</div>` : ''}
    ${c.note ? `<div class="infobox" translate="no">${esc(c.note)}</div>` : ''}
    <div class="muted" style="margin-top:10px">${c.srs && c.srs.last ? 'Следующее повторение: ' + new Date(c.srs.due).toLocaleDateString('ru-RU') : 'Ещё не изучалось'}</div>
    <div class="row2" style="margin-top:14px">${doc ? `<button class="btn ghost small" data-act="goto-src" data-id="${c.id}">Открыть в документе</button>` : ''}<button class="btn ghost small" data-act="card-del" data-id="${c.id}" style="color:#C2412F;border-color:#E9B0A6">Удалить</button></div></div>`);
}

// ============ НАСТРОЙКИ ============
// Голоса устройства: показываем все, различаем по voiceURI (на Android у нескольких голосов бывает одинаковое имя)
function voiceOptions(lang, cur) {
  if ('speechSynthesis' in window) voices = speechSynthesis.getVoices();
  const LC3 = { de: 'deu', en: 'eng', ru: 'rus', uk: 'ukr' };
  const list = voices.filter((v) => { const c = (v.lang || '').toLowerCase().replace('_', '-'); return c.startsWith(lang) || c.startsWith(LC3[lang]) || /^(deutsch|german)/i.test(v.name) && lang === 'de'; });
  const auto = pickVoice(TTS[lang] || lang);
  const dup = (v) => list.filter((x) => x.name === v.name).length > 1;
  const label = (v, i) => v.name + (dup(v) ? ' · ' + (v.voiceURI && v.voiceURI !== v.name ? v.voiceURI : '№' + (i + 1)) : '') + (v.localService === false ? ' · онлайн' : '');
  const selected = list.find((v) => v.voiceURI === cur) || list.find((v) => v.name === cur);
  return `<option value="">Автоматически${auto ? ' (' + esc(auto.name) + ')' : ''}</option>` + list.map((v, i) => `<option value="${esc(v.voiceURI || v.name)}" ${v === selected ? 'selected' : ''}>${esc(label(v, i))}</option>`).join('') + `<option disabled>— подходящих голосов: ${list.length}, всего в браузере: ${voices.length} —</option>`;
}
const VOICE_SAMPLE = { de: 'Guten Tag! So klingt diese Stimme.', en: 'Hello! This is how this voice sounds.', ru: 'Здравствуйте! Так звучит этот голос.', uk: 'Добрий день! Так звучить цей голос.' };
const LNAME = { de: 'Немецкий', en: 'Английский', ru: 'Русский', uk: 'Українська' };
const NAT_NAME = { de: 'Deutsch', en: 'English', ru: 'Русский', uk: 'Українська' };

// ---------- анимация фона: настройки ----------
function motionMode() { const m = S.settings.motion; return m === 'eco' || m === 'off' || m === 'full' ? m : 'auto'; }
function motionHtml() {
  const cur = motionMode(), eff = cur === 'auto' ? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'full') : cur;
  const st = motion.sensorStatus();
  const sens = eff !== 'full' ? '' : st === 'needs-permission' ? '<button class="btn ghost small" data-act="motion-perm">Включить движение телефона</button><div class="muted">Встряхните телефон — фон ускорится. На iPhone нужно разрешение.</div>'
    : st === 'unsupported' ? '<div class="muted">Датчиков движения на этом устройстве нет — фон реагирует на нажатия и переходы.</div>'
    : '<div class="muted">Встряхните телефон или резко качните влево-вправо — фон ускорится. Нажатия и переходы между экранами тоже его ускоряют.</div>';
  return `<div class="motion-seg">${[['full', 'Полная'], ['eco', 'Эконом'], ['off', 'Выкл']].map(([v, n]) => `<button class="btn ${eff === v ? '' : 'ghost'} small" data-act="motion-set" data-v="${v}" type="button">${n}</button>`).join('')}</div>
    <div class="muted">«Эконом» — меньше пятен и кадров, экономит заряд. «Выкл» — спокойный неподвижный фон.</div>${sens}`;
}
function geminiHelp() {
  openModal(`<h3>Как получить ключ Gemini</h3><div class="keyhelp">
    <div class="muted">Ключ бесплатный и нужен для «Объяснить проще», перевода по контексту, разговора и голоса Gemini.</div>
    <a class="big" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Открыть Google AI Studio ↗</a>
    <ol>
      <li>Нажмите кнопку выше (откроется страница aistudio.google.com/apikey).</li>
      <li>Войдите своим Google-аккаунтом и примите условия, если их покажут.</li>
      <li>Нажмите «Create API key» («Создать ключ API»). Если спросят проект, выберите любой или создайте новый.</li>
      <li>Скопируйте появившийся ключ: он длинный и обычно начинается с «AIza».</li>
      <li>Вернитесь сюда, вставьте ключ в поле «Ключ Gemini API». Сохранение происходит само.</li>
    </ol>
    <div class="warn">Никому не показывайте ключ и не публикуйте его. Если ключ попал в чужие руки, удалите его на той же странице и создайте новый.</div>
    <button class="btn" data-act="modal-close" type="button">Понятно</button></div>`, 'center');
}
const opt = (v, cur, label) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
const sec = (title, body, id) => `<section class="section st-sec"${id ? ` id="${id}"` : ''}><h2>${title}</h2>${body}</section>`;
function renderSettings() {
  const st = S.settings, L = learnL(), N = nativeL();

  $app.innerHTML = `<div class="screen"><div class="rhead"><button class="icon-btn" data-act="nav" data-v="home" aria-label="Назад">${I.back}</button><div class="title">Настройки</div></div>
    <div class="scroll"><div class="wrap">
      <div class="muted" style="text-align:center;margin:-4px 0 2px">Изменения сохраняются сразу</div>
      ${sec('Язык', `
        <label class="f">Язык меню<select data-set="ui">${opt('ru', uiLang(), 'Русский')}${opt('uk', uiLang(), 'Українська')}${opt('en', uiLang(), 'English')}${opt('de', uiLang(), 'Deutsch')}</select></label>
        <label class="f">Изучаю<select data-set="learn">${opt('de', L, 'Немецкий')}${opt('en', L, 'Английский')}</select></label>
        <div class="muted">Для новых фото и PDF. Язык книги определяется сам.</div>
        <label class="f">Переводить на<select data-set="native">${opt('ru', N, 'Русский')}${opt('uk', N, 'Українська')}</select></label>`)}
      ${sec('Перевод и ИИ-помощник', `
        <label class="tgl"><input type="checkbox" data-set="ctxGemini" ${st.ctxGemini !== false ? 'checked' : ''}><span>Переводить слово с учётом всего предложения (Gemini)<small>Видит отделяемые приставки, фразовые глаголы и устойчивые выражения. Без ключа приложение само ищет приставку в конце предложения.</small></span></label>
        <label class="f">Ключ Gemini API<input type="password" data-set="geminiKey" value="${esc(st.geminiKey)}" autocomplete="off" placeholder="бесплатно: aistudio.google.com → Get API key"></label>
        <button class="linkinfo" data-act="gemini-help" type="button">ⓘ Как получить ключ: пошаговая инструкция</button>
        <div class="muted">${cloud.user ? 'Ключ хранится в вашем аккаунте и появится на всех ваших устройствах.' : 'Ключ хранится только на этом устройстве.'} Нужен для «Объяснить проще», перевода по контексту и голоса Gemini.</div>
        <details class="adv"><summary>Модель</summary><label class="f">Модель Gemini<input type="text" data-set="model" value="${esc(st.model)}"></label></details>`)}
      ${sec('Анимация фона', motionHtml())}
      ${sec('Озвучка слов и фрагментов', `
        <label class="f">Голос<select data-set="tts">${opt('system', st.tts || 'system', 'Голос устройства (бесплатно, без интернета)')}${opt('gemini', st.tts, 'Gemini — самый естественный (нужен ключ, есть лимит)')}</select></label>
        ${st.tts === 'gemini' ? '' : `
        <label class="f">Голос устройства: ${LNAME[L].toLowerCase()}<select data-set="voices.${L}">${voiceOptions(L, voicePref(L))}</select></label>
        <label class="f">Голос устройства: ${LNAME[N].toLowerCase()}<select data-set="voices.${N}">${voiceOptions(N, voicePref(N))}</select></label>
        <div class="muted">Лучше звучат голоса с пометкой Premium или Enhanced. На Mac: Системные настройки → Универсальный доступ → Устная речь → Системный голос → Управлять голосами.</div>`}
        <button class="btn ghost small" data-act="tts-test">Проверить голос</button>`)}
      ${sec('Чтение книг вслух', `<div class="muted">Книги читает голос устройства — тот, что выбран выше (для языка книги). Его можно сменить и во время чтения кнопкой ⚙ в плеере. Читает только при включённом экране.</div>`)}
      ${sec('Учёба', `<label class="f">Слов в наборе (новый набор начинается автоматически)<select data-set="setSize" data-num="1">${[100, 150, 200].map((n) => opt(String(n), String(st.setSize), String(n))).join('')}</select></label>`)}
      <section class="section st-sec" id="notifySec">${notifyHtml()}</section>
      ${sec('Аккаунт и синхронизация', cloud.user ? `<div>Вы вошли как <b translate="no">${esc(cloud.user.email)}</b></div>
        <div class="muted" id="syncSt">${syncText()}</div>
        <div class="row2"><button class="btn ghost small" data-act="sync">Синхронизировать</button><button class="btn ghost small" data-act="logout">Выйти</button></div>` : `<div class="muted">Вы не вошли: слова и документы хранятся только на этом устройстве. Войдите, чтобы они были одинаковыми на телефоне, планшете и компьютере.</div>
        <button class="btn" data-act="nav" data-v="auth">Войти или создать аккаунт</button>`)}
      ${sec('Резервная копия', `<div class="muted">Можно дополнительно сохранить слова файлом: скачать здесь и при необходимости загрузить обратно.</div>
        <div class="row2"><button class="btn ghost small" data-act="export">Скачать слова</button><button class="btn ghost small" data-act="pick" data-input="fileBackup">Загрузить файл</button></div>`)}
      <div class="muted" style="text-align:center">Данные существительных: Wiktionary (CC BY-SA). Распознавание текста: Tesseract.</div>
    </div></div></div>`;
  updateNotifySec();
}
// автосохранение настроек: любое поле с data-set
async function settingChanged(el) {
  const path = el.dataset.set.split('.');
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.num) v = +v;
  if (path[0] === 'geminiKey' || path[0] === 'model') v = String(v).trim();
  if (path[0] === 'model' && !v) v = 'gemini-flash-lite-latest';
  if (path.length === 2) { S.settings[path[0]] = { ...(S.settings[path[0]] || {}), [path[1]]: v }; }
  else S.settings[path[0]] = v;
  await saveSettings();
  if (path[0] === 'ui') { setUiLang(v); return S.view === 'auth' ? renderAuth() : renderSettings(); }
  if (path[0] === 'tts') return renderSettings();
  if (path[0] === 'voices' && !(player && player.active && player.playing)) { stopSpeak(); speakSystem(VOICE_SAMPLE[path[1]] || VOICE_SAMPLE.de, TTS[path[1]] || 'de-DE'); } // пробный звук нового голоса
  if (path[0] === 'voices' && player && player.active) player.applyVoice();
  if (el.type !== 'password' && el.type !== 'text') toast('Сохранено');
}
let setT = 0;
document.addEventListener('change', (e) => { const sp = e.target.closest && e.target.closest('input[data-showpw]'); if (sp) { const f = document.getElementById(sp.dataset.showpw); if (f) f.type = sp.checked ? 'text' : 'password'; } });
document.addEventListener('change', (e) => { const el = e.target.closest && e.target.closest('[data-set]'); if (el) settingChanged(el); });
document.addEventListener('input', (e) => { const el = e.target.closest && e.target.closest('input[data-set]'); if (el && (el.type === 'text' || el.type === 'password')) { clearTimeout(setT); setT = setTimeout(() => settingChanged(el), 600); } });

// ---------- напоминания ----------
const nTimes = () => (Array.isArray(S.settings.notifyTimes) && S.settings.notifyTimes.length ? S.settings.notifyTimes : notify.DEFAULT_TIMES);
function notifyHtml() {
  const on = S._notifyOn;
  let body;
  if (!cloud.user) body = '<div class="muted">Напоминания приходят только с аккаунтом: войдите или создайте его в разделе ниже.</div>';
  else if (notify.isIOS() && !notify.standalone()) body = '<div class="muted" style="line-height:1.5">На iPhone и iPad уведомления работают только в приложении с экрана «Домой». В Safari нажмите «Поделиться» → «На экран „Домой“», откройте Lernhelfer оттуда и включите напоминания здесь.</div>';
  else if (!notify.supported()) body = '<div class="muted">Этот браузер не умеет показывать уведомления. Попробуйте Chrome или Safari.</div>';
  else {
    const t = nTimes();
    body = `<div class="muted">${on ? 'Включены. Приходят в выбранные часы, если есть что учить или повторять.' : 'Несколько раз в день — сколько слов сегодня повторить и сколько новых выучить.'}</div>
      <div class="hours" role="group" aria-label="Часы напоминаний">${[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].map((h) => `<button class="hr" data-act="n-hour" data-h="${h}" aria-pressed="${t.includes(h)}">${h}:00</button>`).join('')}</div>
      ${on ? `<div class="row2"><button class="btn ghost small" data-act="n-test">Проверить</button><button class="btn ghost small" data-act="n-off">Выключить</button></div>` : `<button class="btn" data-act="n-on">Включить напоминания</button>`}`;
  }
  return `<h2>Напоминания</h2>${body}`;
}
async function updateNotifySec() { S._notifyOn = await notify.isOn().catch(() => false); const el = document.getElementById('notifySec'); if (el) el.innerHTML = notifyHtml(); }

// ============ события ============
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  // открыто меню слова или фрагмента: первое касание по странице вне меню только закрывает его
  if (S.view === 'reader' && S.reader && (S.reader.sel >= 0 || (S.reader.rng && S.reader.rng.done)) && e.target.closest('#vp') && !e.target.closest('.pop, #modal') && !(S._swiped && Date.now() - S._swiped < 400)) {
    if (S.reader.sel >= 0) { stopSpeak(); S.reader.sel = -1; drawPage(); }
    if (S.reader.rng) clearRange();
    return;
  }
  if (S.view === 'reader' && S.reader && !e.target.closest('.pop, .hw, .tw, #modal') && !(S._swiped && Date.now() - S._swiped < 400)) {
    if (S.reader.sel >= 0) { stopSpeak(); S.reader.sel = -1; drawPage(); }
    if (S.reader.rng) clearRange();
  }
  if (!el) return;
  if (S._dragEnd && Date.now() - S._dragEnd < 400) return;
  const a = el.dataset.act, R = S.reader, G = S.game;
  if (a === 'modal-bg') { if (e.target === el) closeModal(); return; }
  if (a === 'modal-close') return closeModal();
  if (a === 'gemini-help') return geminiHelp();
  if (a === 'home-review') { const x = sets().map((s) => ({ s, d: dueCount(s.cards) })).sort((p, q) => q.d - p.d)[0]; return x && x.d ? play('review', x.s.key) : go('study'); }
  if (a === 'add-menu') return openModal(`<h3>Добавить</h3>
    <button class="menu-item" data-act="add-pick" data-input="fileCamera">${I.cam}<span><span class="t">Сфотографировать страницу</span><br><span class="s">Откроется камера</span></span></button>
    <button class="menu-item" data-act="add-pick" data-input="fileAny">${I.img}<span><span class="t">Фото или PDF</span><br><span class="s">Из галереи или файлов</span></span></button>
    <button class="menu-item" data-act="add-pick" data-input="fileBook">${I.book}<span><span class="t">Книга</span><br><span class="s">EPUB, FB2, TXT или PDF с текстом</span></span></button>`);
  if (a === 'add-pick') { const id = el.dataset.input; closeModal(); if (S.view !== 'library') go('library'); return document.getElementById(id).click(); }
  if (a === 'motion-set') { S.settings.motion = el.dataset.v; motion.setMode(el.dataset.v); await saveSettings(); return renderSettings(); }
  if (a === 'motion-perm') { await motion.askPermission(); return renderSettings(); }
  if (a === 'nav') return go(el.dataset.v);
  if (a === 'pick') return document.getElementById(el.dataset.input).click();
  if (a === 'import-go') return importGo();
  if (a === 'open-doc') { if (S.processing[el.dataset.id] && !S.docs.find((d) => d.id === el.dataset.id).pages) return toast('Документ ещё распознаётся'); return openDoc(el.dataset.id); }
  if (a === 'doc-menu') return docMenu(el.dataset.id);
  if (a === 'topic-rename') {
    const old = el.dataset.t; const t = (prompt('Название темы', old) || '').trim();
    if (!t || t === old) return;
    if (Array.isArray(S.settings.topicOrder)) { S.settings.topicOrder = S.settings.topicOrder.map((x) => (x === old ? t : x)); await saveSettings(); }
    for (const d of S.docs.filter((x) => x.topic === old)) { d.topic = t; await db.put('docs', d); }
    for (const c of S.cards.filter((x) => x.topic === old)) { c.topic = t; await db.put('cards', c); }
    return render();
  }
  if (a === 'doc-rename') { const d = S.docs.find((x) => x.id === el.dataset.id); const t = prompt('Новое название', d.title); if (t) { d.title = t.trim(); await db.put('docs', d); } closeModal(); return render(); }
  if (a === 'doc-move') {
    const d = S.docs.find((x) => x.id === el.dataset.id);
    return openModal(`<h3>Переместить «${esc(d.title)}»</h3>${sortTopics(topics()).filter((t) => t !== d.topic).map((t) => `<button class="menu-item" data-act="doc-move-to" data-id="${d.id}" data-t="${esc(t)}"><span class="t">${esc(t)}</span></button>`).join('')}<button class="menu-item" data-act="doc-move-new" data-id="${d.id}"><span class="t">+ Новая тема…</span></button>`);
  }
  if (a === 'doc-up' || a === 'doc-down') {
    const d = S.docs.find((x) => x.id === el.dataset.id);
    const list = S.docs.filter((x) => x.topic === d.topic).sort((p, q) => docKey(p) - docKey(q));
    const k = list.indexOf(d), j = a === 'doc-up' ? k - 1 : k + 2;
    if ((a === 'doc-up' && k === 0) || (a === 'doc-down' && k === list.length - 1)) return toast(a === 'doc-up' ? 'Уже первый' : 'Уже последний');
    await placeDoc(d.id, d.topic, list[j] ? list[j].id : null); closeModal(); return render();
  }
  if (a === 'doc-move-to') { await placeDoc(el.dataset.id, el.dataset.t, null); closeModal(); return render(); }
  if (a === 'doc-move-new') { const t = (prompt('Название новой темы') || '').trim(); if (t) await placeDoc(el.dataset.id, t, null); closeModal(); return render(); }
  if (a === 'doc-delete') {
    const d = S.docs.find((x) => x.id === el.dataset.id);
    if (!confirm('Удалить «' + d.title + '»? Сохранённые слова останутся в наборах.')) return;
    for (let i = 1; i <= d.pages; i++) await db.del('pages', d.id + ':' + i);
    await db.del('docs', d.id); S.docs = S.docs.filter((x) => x !== d); closeModal(); return render();
  }
  // чтение
  if (a === 'page') return goPage(+el.dataset.d);
  if (a === 'zoom') { const steps = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5, 2, 3, 4]; const z = R.zoom; const nz = +el.dataset.d > 0 ? (steps.find((s) => s > z + 0.01) || 4) : ([...steps].reverse().find((s) => s < z - 0.01) || 0.5); return zoomTo(nz); }
  if (a === 'tg') return toggleGroup(+el.dataset.g);
  if (a === 'pl-start') { if (player && player.active && player.doc.id === R.doc.id) return player.toggle(); return startReading(); }
  if (a === 'pl-here') return startReading(R.sel);
  if (a === 'pl-toggle') return player && player.toggle();
  if (a === 'pl-prev') return player && player.prev();
  if (a === 'pl-next') return player && player.next();
  if (a === 'pl-stop') { if (player) player.stop(); return; }
  if (a === 'pl-set') return playerSheet();
  if (a === 'pl-speed') { if (player) player.setRate(+el.dataset.r); return playerSheet(); }
  if (a === 'pl-rate') { const rs = [0.75, 1, 1.25, 1.5]; return player && player.setRate(rs[(rs.indexOf(player.rate) + 1) % rs.length]); }
  if (a === 'rng-save') return saveRange();
  if (a === 'rng-speak') return R && R.rng && speak(R.rng.text, TTS[docLang(R.doc)]);
  if (a === 'rng-close') return clearRange();
  if (a === 'book-go') return bookGo();
  if (a === 'tr-all') return translateAll();
  if (a === 'w') return pickWord(+el.dataset.i);
  if (a === 'pop-close') { stopSpeak(); R.sel = -1; return drawPage(); }
  if (a === 'pop-saveword') { await saveWord(); if ($modal.innerHTML) wordSheet(); return; }
  if (a === 'pop-savesent') return saveSentence();
  if (a === 'pop-tr') return popTranslate();
  if (a === 'pop-ex') return popExplain();
  if (a === 'pop-speak') { const w = R.page.words[R.sel]; const ctx = R.info && R.info.ctx; return speak(ctx && ctx.base ? ctx.base : R.info && R.info.lk.isNoun ? R.info.lk.article + ' ' + R.info.lk.lemma : (w.full || w.t), TTS[docLang(R.doc)]); }
  if (a === 'pop-more') return wordSheet();
  if (a === 'say') return speak(el.dataset.t, el.dataset.lang || 'de-DE');
  // разговор
  if (a === 'talk-mic') return talkMic();
  if (a === 'talk-topic') { S.talk.topic = el.dataset.t; return renderTalk(); }
  if (a === 'talk-save') return talkSaveCards(true);
  if (a === 'chat-mic') return chatMic();
  if (a === 'chat-send') return chatSend();
  if (a === 'chat-q') return chatAsk(trUi(el.dataset.t));
  if (a === 'talk-new') { if (S.talk.attempts.length && !confirm('Начать новую историю? Текущая останется в истории занятий.')) return; S.talk = { phase: 'idle', topic: '', attempts: [], saved: [], chat: [], chatPhase: 'idle', q: '', chatErr: '' }; return renderTalk(); }
  // учёба
  if (a === 'dir') { S.settings.dir = S.settings.dir === 'de' ? 'ru' : 'de'; saveSettings(); return renderStudy(); }
  if (a === 'set') return setMenu(el.dataset.k);
  if (a === 'games') return gamesMenu(el.dataset.k);
  if (a === 'play') { closeModal(); return play(el.dataset.m, el.dataset.k); }
  if (a === 'exam-pick') return examPick();
  if (a === 'exam-go') { const keys = [...document.querySelectorAll('.exs:checked')].map((x) => x.value); const pool = sets().filter((s) => keys.includes(s.key)).flatMap((s) => s.cards); closeModal(); if (pool.length < 2) return toast('Выбери наборы со словами'); return play('exam', null, pool); }
  if (a === 'game-exit') { stopAutoplay(); return go('study'); }
  if (a === 'flip') { G.flipped = !G.flipped; return renderGame(); }
  if (a === 'g') { const c = G.q[G.i]; const g = +el.dataset.g; await applyGrade(c, g); if (g === 0) { G.errors.push(c); if (G.mode === 'learn' || G.mode === 'review') G.q.push(c); } G.i++; G.flipped = false; return renderGame(); }
  if (a === 'opt') { const c = G.q[G.i]; G.answered = el.dataset.id; const ok = el.dataset.id === c.id; if (ok) G.right++; else G.errors.push(c); await applyGrade(c, ok ? 2 : 0); return renderGame(); }
  if (a === 'art') { const c = G.q[G.i]; G.answered = el.dataset.a; const ok = el.dataset.a === c.article; if (ok) G.right++; else G.errors.push(c); await applyGrade(c, ok ? 2 : 0); return renderGame(); }
  if (a === 'next') { G.i++; G.answered = null; G.opts = null; return renderGame(); }
  if (a === 'pc') return tapPair(+el.dataset.k);
  // словарь
  if (a === 'card') return cardSheet(el.dataset.id);
  if (a === 'card-del') { if (!confirm('Удалить карточку?')) return; await db.del('cards', el.dataset.id); S.cards = S.cards.filter((c) => c.id !== el.dataset.id); closeModal(); return render(); }
  if (a === 'goto-src') { const c = S.cards.find((x) => x.id === el.dataset.id); closeModal(); return openDoc(c.docId, (c.pageN || 1) - 1); }
  // настройки
  if (a === 'tts-test') { const L = learnL(); return speak(L === 'en' ? 'the circuit breaker' : 'der Sicherungsbereich', TTS[L]); }
  if (a === 'n-hour') {
    const h = +el.dataset.h, t = [...nTimes()];
    const next = t.includes(h) ? t.filter((x) => x !== h) : [...t, h].sort((x, y) => x - y);
    if (!next.length) return toast('Оставьте хотя бы один час');
    S.settings.notifyTimes = next; await saveSettings(); updateNotifySec();
    if (S._notifyOn) notify.refresh(next).then(() => toast('Время напоминаний сохранено'));
    return;
  }
  if (a === 'n-on') { el.disabled = true; try { await notify.enable(nTimes()); toast('Напоминания включены'); } catch (err) { toast(err.message); } return updateNotifySec(); }
  if (a === 'n-off') { await notify.disable().catch(() => {}); toast('Напоминания выключены'); return updateNotifySec(); }
  if (a === 'n-test') { el.disabled = true; try { await notify.test(); toast('Отправлено — уведомление придёт через несколько секунд'); } catch (err) { toast('Не получилось: ' + err.message); } el.disabled = false; return; }
  if (a === 'sync') { await cloudSync(); return toast(cloud.status === 'idle' ? 'Синхронизировано' : syncText()); }
  if (a === 'logout') { if (!confirm('Выйти из аккаунта? Слова и документы останутся в облаке, а с этого устройства будут удалены.')) return; if (await signOut()) { S.docs = []; S.cards = []; S.settings.geminiKey = ''; go('auth'); } return; }
  if (a === 'auth-tab') { S.authMode = el.dataset.m; return renderAuth(); }
  if (a === 'auth-go') return authSubmit();
  if (a === 'auth-forgot') {
    const email = document.getElementById('auEmail').value.trim();
    if (!email) return authMsg('Сначала впишите почту, на неё придёт ссылка для нового пароля.');
    try { await resetPassword(email); authMsg('Письмо отправлено. Откройте ссылку из письма на этом устройстве.', true); } catch (err) { authMsg(err.message); }
    return;
  }
  if (a === 'auth-guest') { await db.kvSet('guest', true, true); return go('home'); }
  if (a === 'newpw-save') {
    const pw = document.getElementById('npw').value;
    try { await setNewPassword(pw); closeModal(); toast('Новый пароль сохранён'); } catch (err) { document.getElementById('npwMsg').textContent = err.message; }
    return;
  }
  if (a === 'export') {
    const blob = new Blob([JSON.stringify({ app: 'lernhelfer', v: 1, exported: new Date().toISOString(), cards: S.cards }, null, 1)], { type: 'application/json' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'lernhelfer-slova-' + new Date().toISOString().slice(0, 10) + '.json'; link.click();
    return;
  }
});

function onFiles(input) {
  input.addEventListener('change', () => {
    const files = [...input.files]; input.value = '';
    if (files.length) openImportSheet(files);
  });
}
onFiles(document.getElementById('fileCamera'));
onFiles(document.getElementById('fileAny'));
document.getElementById('fileBook').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) openBookSheet(files); });
document.getElementById('fileBackup').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    let added = 0;
    for (const c of data.cards || []) { if (!S.cards.find((x) => x.id === c.id)) { S.cards.push(c); await db.put('cards', c); added++; } }
    toast('Добавлено карточек: ' + added); render();
  } catch (err) { toast('Не удалось прочитать файл'); }
});
document.addEventListener('keydown', (e) => {
  if (S.view !== 'reader') return;
  if (e.key === 'ArrowRight') goPage(1);
  if (e.key === 'ArrowLeft') goPage(-1);
  if (e.key === 'Escape' && S.reader) { closeModal(); S.reader.sel = -1; drawPage(); }
});

// ============ ВХОД ============
function renderAuth() {
  const m = S.authMode || 'in';
  $app.innerHTML = `<div class="screen"><div class="scroll"><div class="wrap auth">
    <svg class="auth-logo" viewBox="0 0 400 600" aria-hidden="true"><use href="#helper"/></svg>
    <h1>Booky</h1>
    <div class="muted" style="text-align:center">Войдите, чтобы слова, наборы и документы были одинаковыми на всех ваших устройствах.</div>
    <div class="seg" role="tablist"><button data-act="auth-tab" data-m="in" ${m === 'in' ? 'aria-selected="true"' : ''}>Вход</button><button data-act="auth-tab" data-m="up" ${m === 'up' ? 'aria-selected="true"' : ''}>Новый аккаунт</button></div>
    <form id="auForm" class="auth-form" onsubmit="return false">
      <label class="f">Почта<input type="email" id="auEmail" autocomplete="email" inputmode="email" value="${esc(S.authEmail || '')}" required></label>
      <label class="f">Пароль${m === 'up' ? ' (минимум 6 символов)' : ''}<input type="password" id="auPw" autocomplete="${m === 'up' ? 'new-password' : 'current-password'}" required></label>
      <label class="pw-show"><input type="checkbox" data-showpw="auPw"><span>Показать пароль</span></label>
      <div id="auMsg" class="auth-msg" role="status"></div>
      <button class="btn" data-act="auth-go" type="submit">${m === 'up' ? 'Создать аккаунт' : 'Войти'}</button>
      ${m === 'in' ? '<button class="linkbtn" data-act="auth-forgot" type="button">Забыли пароль?</button>' : ''}
    </form>
    <button class="linkbtn muted" data-act="auth-guest">Продолжить без аккаунта</button>
    <select class="langpick" data-set="ui" aria-label="Язык меню" translate="no">${[['ru', 'Русский'], ['uk', 'Українська'], ['en', 'English'], ['de', 'Deutsch']].map(([v, n]) => `<option value="${v}" ${uiLang() === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
  </div></div></div>`;
}
function authMsg(t, ok) { const el = document.getElementById('auMsg'); if (el) { el.textContent = t; el.classList.toggle('ok', !!ok); } }
async function authSubmit() {
  const email = document.getElementById('auEmail').value.trim(), pw = document.getElementById('auPw').value;
  S.authEmail = email;
  if (!email || !pw) return authMsg('Впишите почту и пароль.');
  const btn = document.querySelector('[data-act="auth-go"]'); btn.disabled = true; authMsg('Подождите…', true);
  try {
    if (S.authMode === 'up') {
      const r = await signUp(email, pw);
      if (r.confirm) { btn.disabled = false; return authMsg('Почти готово: мы отправили письмо на ' + email + '. Откройте его и нажмите ссылку, потом войдите здесь.', true); }
    } else await signIn(email, pw);
    await db.kvDel('guest');
    await loadAll();
    toast('Вы вошли. Синхронизация…');
    go('home');
  } catch (err) { btn.disabled = false; authMsg(err.message); }
}
function syncText() {
  const st = cloud.status, n = cloudPending();
  if (st === 'syncing') return 'Синхронизация…';
  if (st === 'offline') return 'Нет интернета — изменения отправятся позже' + (n ? ' (' + n + ')' : '');
  if (st === 'error') return 'Ошибка синхронизации: ' + cloud.error;
  if (cloud.lastSync) return 'Синхронизировано в ' + new Date(cloud.lastSync).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return 'Ожидает синхронизации';
}
function mergeList(cur, fresh, keep = () => false) {
  const m = new Map(cur.map((o) => [o.id, o]));
  return fresh.map((f) => { const o = m.get(f.id); if (!o) return f; if (keep(o)) return o; Object.keys(o).forEach((k) => { if (!(k in f)) delete o[k]; }); return Object.assign(o, f); });
}
async function onPulled(changed) {
  if (changed.has('kv')) { const st = await db.kvGet('settings'); if (st) { const was = uiLang(); Object.assign(S.settings, st); if (uiLang() !== was) { setUiLang(uiLang()); render(); } } }
  if (changed.has('docs')) S.docs = mergeList(S.docs, await db.all('docs'), (d) => S.processing[d.id] && S.processing[d.id].done < S.processing[d.id].total);
  if (changed.has('cards')) S.cards = mergeList(S.cards, await db.all('cards'));
  if (['library', 'study', 'words'].includes(S.view) && !$modal.innerHTML) render();
}
function onRecovery() {
  openModal(`<h3>Новый пароль</h3><label class="f">Придумайте новый пароль<input type="password" id="npw" autocomplete="new-password"></label><label class="pw-show"><input type="checkbox" data-showpw="npw"><span>Показать пароль</span></label><div id="npwMsg" class="auth-msg"></div><button class="btn" data-act="newpw-save" style="width:100%;margin-top:12px">Сохранить</button>`, 'center');
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopSpeak(); });

// ---------- старт ----------
(async () => {
  await loadAll();
  let user = null;
  try { user = await cloudInit({ onPulled, onRecovery, beforeSignOut: () => notify.disable(), onStatus: () => { const el = document.getElementById('syncSt'); if (el) el.textContent = syncText(); } }); } catch (e) { console.warn('cloud', e); }
  if (user) await loadAll();
  else if (!(await db.kvGet('guest'))) S.view = 'auth';
  setLang(uiLang()); startObserver();
  motion.init(S.settings.motion);
  if (location.hash === '#study' && S.view !== 'auth') { S.view = 'study'; history.replaceState(null, '', location.pathname); }
  notify.isOn().then((on) => { S._notifyOn = on; if (on) notify.refresh(nTimes()); }).catch(() => {});
  render();
  dictReady().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const had = !!navigator.serviceWorker.controller;
    // вышла новая версия: приложение обновляется само, но не прерывает чтение, запись и игры
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !['reader', 'game'].includes(S.view) && S.talk.phase === 'idle' && !(player && player.active)) location.reload(); });
    navigator.serviceWorker.register('./sw.js').then((r) => r.update()).catch(() => {});
  }
  // документы, которые не успели распознаться (закрыли приложение), помечаем
  S.docs.filter((d) => !d.pages).forEach((d) => { d.title = d.title.endsWith(' (не распознан)') ? d.title : d.title + ' (не распознан)'; });
})();
