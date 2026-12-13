// Разметка страницы: находим линии таблиц и собираем слова OCR в смысловые блоки
// (абзацы, пункты списка, ячейки таблицы). Чистые функции — без DOM.

// gray: Uint8Array яркостей (0 — чёрный), w×h
export function detectRules(gray, w, h) {
  const dark = (x, y) => gray[y * w + x] < 110;
  const minV = Math.max(40, Math.round(h * 0.03));
  const minH = Math.max(60, Math.round(w * 0.12));
  const vx = [];
  for (let x = 0; x < w; x++) {
    let run = 0, best = 0, start = 0, bs = 0;
    for (let y = 0; y < h; y++) {
      if (dark(x, y)) { if (run === 0) start = y; run++; if (run > best) { best = run; bs = start; } } else run = 0;
    }
    if (best >= minV) vx.push({ x, y0: bs, y1: bs + best });
  }
  const hy = [];
  for (let y = 0; y < h; y++) {
    let run = 0, best = 0, start = 0, bs = 0;
    for (let x = 0; x < w; x++) {
      if (dark(x, y)) { if (run === 0) start = x; run++; if (run > best) { best = run; bs = start; } } else run = 0;
    }
    if (best >= minH) hy.push({ y, x0: bs, x1: bs + best });
  }
  const merge = (arr, key) => {
    const out = [];
    for (const r of arr) {
      const last = out[out.length - 1];
      if (last && r[key] - last.to <= 3) { last.to = r[key]; last.items.push(r); } else out.push({ from: r[key], to: r[key], items: [r] });
    }
    return out;
  };
  const v = merge(vx, 'x').map((g) => ({ x: (g.from + g.to) / 2, y0: Math.min(...g.items.map((i) => i.y0)), y1: Math.max(...g.items.map((i) => i.y1)) }));
  const hz = merge(hy, 'y').map((g) => ({ y: (g.from + g.to) / 2, x0: Math.min(...g.items.map((i) => i.x0)), x1: Math.max(...g.items.map((i) => i.x1)) }));
  return { v, h: hz };
}

const BULLETS = new Set(['m', '=', '■', '•', '▪', '●', '-', '–', '—', '*', 'u', 'n', '|', '[']);
const isJunk = (t) => !/[0-9A-Za-zÄÖÜäöüß]/.test(t);

// lines: [[{t, x, y, w, h}], ...] — строки OCR (слова в пикселях исходного изображения)
export function buildBlocks(lines, rules, W, H) {
  const clean = (o) => ({ ...o, t: o.t.replace(/^[\[\]|]+|[\[\]|]+$/g, '') });
  const keep = (o) => o.t && !/^[=|_~\[\]—–-]{1,}$/.test(o.t) && !/^[_—–=~-]{3,}/.test(o.t) && o.w > 1 && o.h > 4;
  const L = lines.map((ln) => ln.map(clean).filter(keep)).filter((ln) => ln.length);
  if (!L.length) return { words: [], blocks: [] };
  const vr = rules.v || [];
  const cellOf = (o) => {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    let left = -1, right = W + 1;
    for (const r of vr) {
      if (cy < r.y0 || cy > r.y1) continue;
      if (r.x <= cx && r.x > left) left = r.x;
      if (r.x > cx && r.x < right) right = r.x;
    }
    return [left, right];
  };
  const medH = median(L.flat().map((o) => o.h));
  // режем строку OCR на сегменты по линиям таблицы и большим пробелам
  const rows = [];
  for (const ln of L) {
    ln.sort((p, q) => p.x - q.x);
    let seg = null;
    for (const o of ln) {
      const [cl, cr] = cellOf(o);
      if (seg && seg.cl === cl && seg.cr === cr && o.x - seg.x1 < medH * 2.6) { seg.items.push(o); seg.x1 = o.x + o.w; }
      else { seg = { cl, cr, x1: o.x + o.w, items: [o] }; rows.push(seg); }
    }
  }
  rows.forEach((r) => {
    r.items.sort((a, b) => a.x - b.x);
    r.y0 = Math.min(...r.items.map((i) => i.y)); r.y1 = Math.max(...r.items.map((i) => i.y + i.h));
    r.x0 = r.items[0].x; r.x1 = Math.max(...r.items.map((i) => i.x + i.w));
    const first = r.items[0];
    r.bullet = r.items.length > 1 && (BULLETS.has(first.t) || /^[■•▪●]$/.test(first.t));
    if (r.bullet) { r.items.shift(); r.x0 = r.items[0].x; }
    r.text = r.items.map((i) => i.t).join(' ');
  });

  const hr = rules.h || [];
  const ruleBetween = (a, b) => hr.some((l) => l.y > a.y1 - 2 && l.y < b.y0 + 2 && l.x0 < Math.max(a.x1, b.x1) && l.x1 > Math.min(a.x0, b.x0));

  // блоки: соседние строки одной ячейки без большого зазора и без линии между ними
  rows.sort((a, b) => a.cl - b.cl || a.y0 - b.y0);
  const blocks = [];
  let cur = null;
  for (const r of rows) {
    let join = false;
    if (cur && cur.cl === r.cl && cur.cr === r.cr) {
      const last = cur.rows[cur.rows.length - 1];
      const gap = r.y0 - last.y1;
      const lineH = last.y1 - last.y0;
      const widthRef = Math.max(...cur.rows.map((x) => x.x1)) - cur.x0;
      const lastShort = (last.x1 - cur.x0) < widthRef * 0.72;
      const endsSentence = /[.:!?]$/.test(last.text);
      const isBold = false;
      join = gap < lineH * 0.75 && !ruleBetween(last, r) && !r.bullet && !(lastShort && endsSentence) && Math.abs(r.x0 - last.x0) < medH * 2.5 && !isBold;
      if (join && last.bullet === false && cur.rows[0].bullet && r.x0 < cur.rows[0].x0 - medH) join = false;
    }
    if (join) cur.rows.push(r);
    else { cur = { cl: r.cl, cr: r.cr, x0: r.x0, rows: [r] }; blocks.push(cur); }
  }

  const out = blocks.map((b, i) => {
    const x0 = Math.min(...b.rows.map((r) => r.x0)), y0 = Math.min(...b.rows.map((r) => r.y0));
    const x1 = Math.max(...b.rows.map((r) => r.x1)), y1 = Math.max(...b.rows.map((r) => r.y1));
    let text = '';
    b.rows.forEach((r) => {
      if (text.endsWith('-') && /^[a-zäöüß]/.test(r.text)) text = text.slice(0, -1) + r.text;
      else text += (text ? ' ' : '') + r.text;
    });
    const o = { id: 'b' + i, x: x0, y: y0, w: x1 - x0, h: y1 - y0, text, bullet: b.rows[0].bullet };
    b.out = o;
    return o;
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  out.forEach((b, i) => { b.id = 'b' + i; });

  // слова со ссылкой на блок; склеиваем перенос «Schalteinrich-» + «tungen»
  const outWords = [];
  blocks.forEach((b) => {
    const blk = b.out;
    const rowsW = b.rows.map((r) => r.items);
    rowsW.forEach((items, ri) => items.forEach((it, wi) => {
      let full = it.t;
      if (wi === items.length - 1 && /[a-zäöüßA-ZÄÖÜ]-$/.test(full) && rowsW[ri + 1]) {
        const nx = rowsW[ri + 1][0];
        if (nx && /^[a-zäöüß]/.test(nx.t)) full = full.slice(0, -1) + nx.t;
      }
      outWords.push({ t: it.t, full, x: it.x, y: it.y, w: it.w, h: it.h, b: blk ? blk.id : null });
    }));
  });
  return { words: outWords, blocks: out };
}

function median(a) { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 16; }
