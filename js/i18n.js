// Язык интерфейса: русский (исходный), українська, English, Deutsch.
// Тексты интерфейса переводятся по словарю прямо в странице; учебные тексты и переводы не трогаются.
import { DICT } from './i18n-dict.js';

const IDX = { uk: 0, en: 1, de: 2 };
const CYR = /[А-Яа-яЁёІіЇїЄєҐґ]/;
const SKIP = '[translate="no"], .tpage, .pgi, .pop .box, .rsrc, .infobox, .big, .wl, .pairs, .options, script, style, textarea';
const ATTRS = ['aria-label', 'title', 'placeholder'];
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let lang = 'ru';
const exact = new Map();
let wild = [];

export const getLang = () => lang;
export function setLang(l) {
  lang = IDX[l] !== undefined ? l : 'ru';
  exact.clear(); wild = [];
  document.documentElement.lang = lang;
  if (lang === 'ru') return;
  for (const [k, v] of Object.entries(DICT)) {
    const tr = v[IDX[lang]];
    if (!tr) continue;
    if (k.includes('*')) wild.push({ re: new RegExp('^' + k.split('*').map(escRe).join('(.+?)') + '$', 's'), tr, n: k.length });
    else exact.set(k, tr);
  }
  wild.sort((a, b) => b.n - a.n);
}

export function t(s) {
  if (lang === 'ru' || !s || typeof s !== 'string' || !CYR.test(s)) return s;
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const core = m[2].replace(/\s+/g, ' ');
  let r = exact.get(core);
  if (r === undefined) {
    for (const w of wild) {
      const mm = core.match(w.re);
      if (mm) { let k = 1; r = w.tr.replace(/\*/g, () => t(mm[k++] ?? '')); break; }
    }
  }
  return r === undefined ? s : m[1] + r + m[3];
}

// меню слова (.pop) лежит внутри страницы, но это интерфейс — его переводим, кроме самого текста перевода
const POP_KEEP = '.pop [translate="no"], .pop .box, .pop .rsrc';
function skip(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el) return true;
  const c = el.closest(SKIP);
  if (!c) return false;
  const pop = el.closest('.pop');
  if (pop && c.contains(pop) && c !== pop) return !!el.closest(POP_KEEP);
  return true;
}
function doText(n) {
  const v = n.nodeValue;
  if (!v || !CYR.test(v)) return;
  if (skip(n)) return;
  const r = t(v);
  if (r !== v) n.nodeValue = r;
}
function doEl(el) {
  if (skip(el)) return;
  for (const a of ATTRS) { const v = el.getAttribute && el.getAttribute(a); if (v && CYR.test(v)) { const r = t(v); if (r !== v) el.setAttribute(a, r); } }
}
export function translateTree(root) {
  if (lang === 'ru' || !root) return;
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1) return;
  doEl(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP) && !n.querySelector('.pop') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let n;
  while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
}

let obs = null;
export function startObserver() {
  if (obs) return;
  obs = new MutationObserver((list) => {
    if (lang === 'ru') return;
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doEl(m.target);
      else m.addedNodes.forEach((n) => translateTree(n));
    }
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  // системные окна тоже по-нашему
  const c = window.confirm.bind(window), p = window.prompt.bind(window), a = window.alert.bind(window);
  window.confirm = (msg) => c(t(msg));
  window.prompt = (msg, def) => p(t(msg), def);
  window.alert = (msg) => a(t(msg));
}
