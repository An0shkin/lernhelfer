// Распознавание: фото / скриншот / PDF → картинки страниц + слова и блоки с координатами
import { detectRules, buildBlocks } from './layout.js';

const MAX_W = 1800;
let workerP = null;

function getWorker(onProgress) {
  if (!workerP) {
    workerP = window.Tesseract.createWorker('deu', 1, {
      workerPath: './vendor/tjs/worker.min.js',
      corePath: './vendor/core',
      langPath: './vendor/deu',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => { if (onProgress && m.status === 'recognizing text') onProgress(m.progress); }
    }).then(async (w) => { await w.setParameters({ preserve_interword_spaces: '1' }); return w; });
  }
  return workerP;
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
// PDF открываем один раз и рендерим страницы по одной, чтобы не держать всё в памяти
export async function openPdf(file) {
  if (!pdfjsP) pdfjsP = import('../vendor/pdfjs/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; return m; });
  const pdfjs = await pdfjsP;
  const base = new URL('../vendor/pdfjs/', import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), standardFontDataUrl: base + 'standard_fonts/' }).promise;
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
      page.cleanup();
      return c;
    }
  };
}

export async function analyzeCanvas(canvas, onProgress) {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = (img[i] * 0.299 + img[i + 1] * 0.587 + img[i + 2] * 0.114) | 0;
  const rules = detectRules(gray, W, H);
  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(canvas, {}, { blocks: true });
  const lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    .map((l) => l.words.filter((w) => w.confidence > 20).map((w) => ({ t: w.text, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 })));
  const res = buildBlocks(lines, rules, W, H);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
  return { w: W, h: H, blob, words: res.words, blocks: res.blocks.filter((b) => b.text.replace(/[^A-Za-zÄÖÜäöüß]/g, '').length >= 3) };
}
