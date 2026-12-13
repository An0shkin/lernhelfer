// Немецкий словарь: артикль, множественное число, начальная форма существительных,
// разбор составных слов и сокращения. Данные существительных — Wiktionary (CC BY-SA, проект german-nouns).
let dataP = null, abbrP = null;
let lemmas = null, forms = null, lowerIdx = null;

async function load() {
  if (!dataP) dataP = fetch('./data/nouns.json').then((r) => r.json()).then((d) => {
    lemmas = d.l; forms = d.f; lowerIdx = new Map();
    lemmas.forEach((l, i) => { const k = l[0].toLowerCase(); if (!lowerIdx.has(k)) lowerIdx.set(k, i); });
  });
  if (!abbrP) abbrP = fetch('./data/abbr.json').then((r) => r.json());
  await dataP;
  return abbrP;
}
export const ready = () => load();

const ART = { m: 'der', f: 'die', n: 'das' };
const FUGEN = ['', 's', 'es', 'n', 'en', 'e', 'er'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function nounIndex(lower) {
  if (lowerIdx.has(lower)) return lowerIdx.get(lower);
  if (forms[lower] !== undefined) return forms[lower];
  return -1;
}

const JUNK = new Set(['tand', 'eiche', 'gen', 'ich', 'ung', 'ten', 'ern', 'tun', 'eil', 'eile', 'ion', 'ant', 'and', 'ens', 'ter', 'ger', 'bere', 'ere', 'rei', 'erei', 'tein', 'ehe', 'ach']);
const memo = new Map();
// разбор части слова только на известные существительные (с соединительными -s-, -n- и т. п.)
function splitKnown(lower, depth = 0) {
  const key = lower + '|' + depth;
  if (memo.has(key)) return memo.get(key);
  let best = null;
  for (const f of FUGEN) {
    if (f && !lower.endsWith(f)) continue;
    const stem = f ? lower.slice(0, -f.length) : lower;
    if (stem.length >= 3 && lowerIdx.has(stem) && !JUNK.has(stem)) { best = [stem]; break; }
  }
  if (!best && depth < 4 && lower.length >= 6) {
    for (let i = 3; i <= lower.length - 3; i++) {
      const head = lower.slice(0, i);
      if (!lowerIdx.has(head) || JUNK.has(head)) continue;
      const rest = splitKnown(lower.slice(i), depth + 1);
      if (rest && (!best || rest.length + 1 < best.length)) best = [head, ...rest];
    }
  }
  memo.set(key, best);
  return best;
}

// голова сложного слова: последняя часть (лемма или её форма), префикс — желательно из известных слов
function analyzeCompound(lower) {
  let best = null;
  for (let i = 3; i <= lower.length - 3; i++) {
    const tail = lower.slice(i);
    if (JUNK.has(tail)) continue;
    let hi = lowerIdx.has(tail) ? lowerIdx.get(tail) : (forms[tail] !== undefined ? forms[tail] : -1);
    if (hi < 0) continue;
    const prefix = lower.slice(0, i);
    const pp = splitKnown(prefix);
    const score = (pp ? pp.length : 12) + (lowerIdx.has(tail) ? 0 : 0.5) - tail.length * 0.02;
    if (!best || score < best.score) best = { score, prefix, pp, hi, known: !!pp };
  }
  return best;
}

const partsOf = (c) => {
  const head = lemmas[c.hi][0];
  const pre = c.pp ? c.pp.map((p) => ({ text: lemmas[lowerIdx.get(p)][0], known: true })) : [{ text: cap(c.prefix), known: false }];
  return [...pre, { text: head, known: true }];
};

export async function lookup(raw) {
  const abbr = await load();
  const trimmed = raw.trim();
  const ab = abbr[trimmed] || abbr[trimmed.replace(/[,;:!?)]+$/, '')] || abbr[trimmed.replace(/[^0-9A-Za-zÄÖÜäöüß.]/g, '')] || abbr[trimmed.replace(/[^0-9A-Za-zÄÖÜäöüß]/g, '')];
  let word = trimmed.replace(/\([^)]*\)?/g, '').replace(/^[^0-9A-Za-zÄÖÜäöüß]+|[^0-9A-Za-zÄÖÜäöüß-]+$/g, '').replace(/-$/, '');
  const res = { word, lemma: word, article: '', plural: '', parts: [], abbr: ab || null, isNoun: false };
  if (word.length < 2) return res;
  const segs = word.split('-').filter(Boolean);
  const last = segs[segs.length - 1];
  const lead = segs.length > 1 ? segs.slice(0, -1).join('-') + '-' : '';
  const isCap = /^[A-ZÄÖÜ]/.test(last) || (segs.length > 1 && /^[A-ZÄÖÜ]/.test(word));
  const lower = last.toLowerCase();
  const direct = nounIndex(lower);
  if (direct >= 0 && isCap) {
    const [l, g, pl] = lemmas[direct];
    Object.assign(res, { lemma: lead + l, article: ART[g] || '', plural: pl ? lead + pl : '', isNoun: true });
    const c = analyzeCompound(l.toLowerCase());
    if (c && c.known) res.parts = partsOf(c);
  } else if (isCap) {
    const c = analyzeCompound(lower);
    if (c) {
      const [hl, hg, hpl] = lemmas[c.hi];
      Object.assign(res, { lemma: lead + cap(c.prefix + hl.toLowerCase()), article: ART[hg] || '', plural: hpl ? lead + cap(c.prefix + hpl.toLowerCase()) : '', isNoun: true, parts: partsOf(c) });
    }
  }
  if (segs.length > 1 && !res.parts.length) res.parts = segs.map((s) => ({ text: s, known: true }));
  return res;
}
