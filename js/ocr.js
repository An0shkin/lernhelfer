// Распознавание: фото / скриншот / PDF → картинки страниц + слова и блоки с координатами
import { detectRules, buildBlocks } from './layout.js';

const MAX_W = 1800;
const workers = {};
let curProgress = null;

function getWorker(onProgress, lang = 'de') {
  const code = lang === 'en' ? 'eng' : 'deu';
  curProgress = onProgress;
  if (!workers[code]) {
    workers[code] = window.Tesseract.createWorker(code, 1, {
      workerPath: './vendor/tjs/worker.min.js',
      corePath: './vendor/core',
      langPath: './vendor/tessdata',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => { if (curProgress && m.status === 'recognizing text') curProgress(m.progress); }
    }).then(async (w) => { await w.setParameters({ preserve_interword_spaces: '1' }); return w; });
  }
  return workers[code];
}

function canvasFrom(source, w, h) {
  const scale = Math.min(1, MAX_W / w);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export async function imageFileToCanvas(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const c = canvasFrom(bmp, bmp.width, bmp.height);
  bmp.close && bmp.close();
  return c;
}

let pdfjsP = null;
export function loadPdfjs() {
  if (!pdfjsP) pdfjsP = import('../vendor/pdfjs/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; return m; });
  return pdfjsP;
}
// шрифты берём свои (а не системные телефона) — иначе буквы на Android «съезжают»
export async function pdfDocument(file) {
  const pdfjs = await loadPdfjs();
  const base = new URL('../vendor/pdfjs/', import.meta.url).href;
  return pdfjs.getDocument({ data: await file.arrayBuffer(), standardFontDataUrl: base + 'standard_fonts/', cMapUrl: base + 'cmaps/', cMapPacked: true, useSystemFonts: false, disableFontFace: false }).promise;
}
// строки текстового слоя PDF: [{t,x,y,w,h}] в координатах отрисованной страницы
export async function pdfLines(page, vp) {
  const pdfjs = await loadPdfjs();
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const m = pdfjs.Util.transform(vp.transform, it.transform);
    const fs = Math.hypot(m[2], m[3]); if (fs < 2) continue;
    const width = (it.width || 0) * vp.scale || fs * 0.5 * it.str.length;
    const x = m[4], y = m[5] - fs * 0.86;
    // делим кусок на слова пропорционально числу букв
    const parts = it.str.split(/(\s+)/); const per = width / Math.max(1, it.str.length);
    let cx = x;
    for (const p of parts) {
      if (p && !/^\s+$/.test(p)) items.push({ t: p, x: cx, y, w: per * p.length, h: fs * 1.08, base: m[5], fs });
      cx += per * p.length;
    }
  }
  items.sort((a, b) => a.base - b.base || a.x - b.x);
  const lines = [];
  for (const o of items) {
    const ln = lines[lines.length - 1];
    if (ln && Math.abs(ln.base - o.base) < Math.max(ln.fs, o.fs) * 0.45) { ln.items.push(o); }
    else lines.push({ base: o.base, fs: o.fs, items: [o] });
  }
  return lines.map((l) => l.items.sort((a, b) => a.x - b.x));
}
// PDF открываем один раз и рендерим страницы по одной, чтобы не держать всё в памяти
export async function openPdf(file) {
  const doc = await pdfDocument(file);
  return {
    numPages: doc.numPages,
    async renderPage(i) {
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, MAX_W / vp1.width) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      // если в PDF есть текст — берём его вместо распознавания (быстро и без ошибок)
      try { const ls = await pdfLines(page, vp); if (ls.flat().map((o) => o.t).join('').length >= 30) c._lines = ls; } catch (e) { /* распознаем */ }
      page.cleanup();
      return c;
    }
  };
}

// поворот картинки на 90/180/270 градусов
function rotated(c, deg) {
  const r = document.createElement('canvas');
  const sw = deg === 90 || deg === 270;
  r.width = sw ? c.height : c.width; r.height = sw ? c.width : c.height;
  const x = r.getContext('2d', { willReadFrequently: true });
  x.translate(r.width / 2, r.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2);
  return r;
}
// пробное распознавание на уменьшенной копии: сколько «настоящих» слов нашлось
async function orientScore(c, lang) {
  const k = Math.min(1, 1000 / Math.max(c.width, c.height));
  const s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k);
  s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
  const w = await getWorker(null, lang);
  const { data } = await w.recognize(s, {}, { blocks: true });
  let n = 0;
  for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words) if (wd.confidence > 60 && /[A-Za-zÄÖÜäöüß]{3,}/.test(wd.text)) n++;
  return n;
}
// если фото снято боком или вверх ногами — поворачиваем так, чтобы текст читался
export async function fixOrientation(canvas, lang = 'de') {
  try {
    const base = await orientScore(canvas, lang);
    if (base >= 25) return canvas;
    let best = { deg: 0, n: base };
    const tries = canvas.width > canvas.height ? [90, 270, 180] : [270, 90, 180];
    for (const deg of tries) {
      const n = await orientScore(rotated(canvas, deg), lang);
      if (n > best.n) best = { deg, n };
      if (n >= 25) break;
    }
    return best.deg && best.n >= Math.max(8, base * 1.5) ? rotated(canvas, best.deg) : canvas;
  } catch (e) { console.warn('orient', e); return canvas; }
}

export async function analyzeCanvas(canvas, onProgress, lang = 'de') {
  if (!canvas._lines) canvas = await fixOrientation(canvas, lang);
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = (img[i] * 0.299 + img[i + 1] * 0.587 + img[i + 2] * 0.114) | 0;
  const rules = detectRules(gray, W, H);
  let lines;
  if (canvas._lines) lines = canvas._lines.map((l) => l.map(({ t, x, y, w, h }) => ({ t, x, y, w, h })));
  else {
    const worker = await getWorker(onProgress, lang);
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
      .map((l) => l.words.filter((w) => w.confidence > 20).map((w) => ({ t: w.text, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 })));
  }
  const res = buildBlocks(lines, rules, W, H);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
  return { w: W, h: H, blob, words: res.words, blocks: res.blocks.filter((b) => b.text.replace(/[^A-Za-zÄÖÜäöüßÀ-ÿ]/g, '').length >= 3) };
}
