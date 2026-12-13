// Электронные книги: TXT, FB2, FB2.ZIP, EPUB → абзацы → страницы для чтения.
// Всё разбирается на устройстве, книга никуда не отправляется (кроме вашего облака при синхронизации).

export const BOOK_RE = /\.(txt|fb2|fb2\.zip|epub|zip)$/i;
export const isBookFile = (f) => BOOK_RE.test(f.name) || /epub|fictionbook|text\/plain/i.test(f.type || '');
const PAGE_CHARS = 1600;

let zipLib = null;
function loadZip() {
  if (window.fflate) return Promise.resolve(window.fflate);
  if (!zipLib) zipLib = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './vendor/fflate/fflate.min.js';
    s.onload = () => res(window.fflate); s.onerror = () => rej(new Error('Не удалось загрузить распаковщик'));
    document.head.appendChild(s);
  });
  return zipLib;
}
async function unzip(buf) {
  const ff = await loadZip();
  return ff.unzipSync(new Uint8Array(buf));
}

// ---------- кодировки ----------
function decodeText(bytes, hint) {
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes);
  if (hint && !/utf-?8/i.test(hint)) { try { return new TextDecoder(hint).decode(bytes); } catch (e) { /* дальше */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* не UTF-8 */ }
  // однобайтная: кириллица (1251) или западноевропейская (1252)
  let hi = 0, letters = 0;
  const n = Math.min(bytes.length, 200000);
  for (let i = 0; i < n; i++) { const b = bytes[i]; if (b >= 0xC0) hi++; if (b >= 0x41 && b <= 0x7A) letters++; }
  return new TextDecoder(hi > letters * 0.5 ? 'windows-1251' : 'windows-1252').decode(bytes);
}

// ---------- TXT ----------
function parseTxt(text, name) {
  text = text.replace(/\r\n?/g, '\n');
  let chunks = text.split(/\n\s*\n/);
  const lines = text.split('\n').filter((l) => l.trim());
  // книги без пустых строк: каждая строка — абзац
  if (chunks.length < Math.max(3, lines.length / 12)) chunks = lines;
  const paras = chunks.map((c) => c.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim()).filter(Boolean)
    .map((t) => ({ text: t, h: t.length < 60 && !/[.,;:!?…»"“]$/.test(t) && /^(kapitel|teil|buch|глава|часть|chapter|\d+\.?$|[IVXLC]+\.?$)/i.test(t) }));
  return { title: name, author: '', paras };
}

// ---------- FB2 ----------
function fb2Encoding(bytes) {
  const head = new TextDecoder('ascii').decode(bytes.subarray(0, 200));
  const m = head.match(/encoding=["']([\w-]+)["']/i);
  return m ? m[1] : '';
}
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
function parseFb2(xmlText, name) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length && !doc.getElementsByTagName('body').length) throw new Error('Файл FB2 повреждён');
  const q = (el, tag) => el.getElementsByTagName(tag)[0];
  const ti = q(doc, 'title-info');
  const title = clean(ti && q(ti, 'book-title') && q(ti, 'book-title').textContent) || name;
  let author = '';
  const au = ti && q(ti, 'author');
  if (au) author = clean(['first-name', 'last-name'].map((t) => q(au, t) ? q(au, t).textContent : '').join(' '));
  const paras = [];
  const walk = (el, inTitle) => {
    for (const ch of el.children) {
      const t = ch.localName;
      if (t === 'binary' || t === 'image') continue;
      if (t === 'title' || t === 'subtitle') { const txt = clean(ch.textContent); if (txt) paras.push({ text: txt, h: true }); continue; }
      if (t === 'p' || t === 'v' || t === 'text-author') { const txt = clean(ch.textContent); if (txt) paras.push({ text: txt, h: inTitle }); continue; }
      if (t === 'empty-line') continue;
      walk(ch, inTitle);
    }
  };
  const bodies = [...doc.getElementsByTagName('body')];
  bodies.filter((b) => !/notes|comments/i.test(b.getAttribute('name') || '')).forEach((b) => walk(b, false));
  return { title, author, paras };
}

// ---------- EPUB ----------
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'dt', 'dd', 'figcaption', 'td', 'th']);
function htmlParas(html, paras) {
  let d = new DOMParser().parseFromString(html, 'application/xhtml+xml');
  if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(html, 'text/html');
  const body = d.body || d.getElementsByTagName('body')[0] || d.documentElement;
  const walk = (el) => {
    for (const ch of el.children) {
      const t = (ch.localName || '').toLowerCase();
      if (['script', 'style', 'svg', 'img', 'nav', 'head', 'rt'].includes(t)) continue;
      const hasBlockKids = [...ch.children].some((c) => BLOCK.has((c.localName || '').toLowerCase()) || (c.localName || '').toLowerCase() === 'div');
      if (BLOCK.has(t) && !hasBlockKids) { const txt = clean(ch.textContent); if (txt) paras.push({ text: txt, h: /^h[1-6]$/.test(t) }); continue; }
      if (t === 'div' && !hasBlockKids) { const txt = clean(ch.textContent); if (txt) paras.push({ text: txt, h: false }); continue; }
      walk(ch);
    }
  };
  if (body) walk(body);
}
function resolvePath(base, rel) {
  const parts = (base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '').concat(decodeURIComponent(rel.split('#')[0])).split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}
function parseEpub(files, name) {
  const txt = (p) => files[p] ? new TextDecoder('utf-8').decode(files[p]) : null;
  const enc = txt('META-INF/encryption.xml');
  if (enc && /EncryptedData/.test(enc) && !/obfuscation|font/i.test(enc)) throw new Error('Эта книга защищена (DRM) и не открывается в других программах');
  const cont = txt('META-INF/container.xml');
  if (!cont) throw new Error('Файл EPUB повреждён');
  const opfPath = (cont.match(/full-path=["']([^"']+)["']/) || [])[1];
  const opf = new DOMParser().parseFromString(txt(opfPath) || '', 'application/xml');
  const meta = (tag) => { const el = opf.getElementsByTagNameNS('*', tag)[0]; return el ? clean(el.textContent) : ''; };
  const manifest = {};
  for (const it of opf.getElementsByTagNameNS('*', 'item')) manifest[it.getAttribute('id')] = it.getAttribute('href');
  const paras = [];
  for (const ref of opf.getElementsByTagNameNS('*', 'itemref')) {
    if (ref.getAttribute('linear') === 'no') continue;
    const href = manifest[ref.getAttribute('idref')]; if (!href) continue;
    const html = txt(resolvePath(opfPath, href));
    if (html) htmlParas(html, paras);
  }
  return { title: meta('title') || name, author: meta('creator'), paras };
}

// ---------- общий вход ----------
export async function parseBook(file) {
  const name = file.name.replace(/\.(fb2\.zip|fb2|epub|txt|zip)$/i, '');
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4B;
  let book;
  if (isZip) {
    const files = await unzip(buf);
    if (files['META-INF/container.xml']) book = parseEpub(files, name);
    else {
      const fb = Object.keys(files).find((k) => /\.fb2$/i.test(k));
      const tx = Object.keys(files).find((k) => /\.txt$/i.test(k));
      if (fb) book = parseFb2(decodeText(files[fb], fb2Encoding(files[fb])), name);
      else if (tx) book = parseTxt(decodeText(files[tx]), name);
      else throw new Error('В архиве нет книги (EPUB, FB2 или TXT)');
    }
  } else if (/\.fb2$/i.test(file.name) || /<FictionBook/i.test(new TextDecoder('ascii').decode(bytes.subarray(0, 400)))) {
    book = parseFb2(decodeText(bytes, fb2Encoding(bytes)), name);
  } else if (/\.(mobi|azw3?|pdb)$/i.test(file.name)) {
    throw new Error('Формат Kindle не поддерживается — сохраните книгу в EPUB (например, через бесплатную программу Calibre)');
  } else {
    book = parseTxt(decodeText(bytes), name);
  }
  book.paras = book.paras.filter((p) => /[\p{L}\p{N}]/u.test(p.text));
  if (!book.paras.length) throw new Error('В книге не нашлось текста');
  book.pages = paginate(book.paras);
  return book;
}

// абзацы → страницы примерно одинакового объёма; длинный абзац делится по предложениям
function paginate(paras) {
  const pages = [];
  let cur = [], size = 0, pid = 0;
  const flush = () => { if (cur.length) pages.push(cur); cur = []; size = 0; };
  for (const p of paras) {
    let pieces = [p.text];
    if (p.text.length > PAGE_CHARS) {
      const sents = p.text.match(/[^.!?…]+[.!?…]+["»“”)]*\s*|[^.!?…]+$/g) || [p.text];
      pieces = []; let acc = '';
      for (const s of sents) { if (acc.length + s.length > PAGE_CHARS * 0.8 && acc) { pieces.push(acc.trim()); acc = ''; } acc += s; }
      if (acc.trim()) pieces.push(acc.trim());
    }
    for (const t of pieces) {
      if (p.h && cur.length && size > PAGE_CHARS * 0.35) flush(); // глава с новой страницы
      if (size + t.length > PAGE_CHARS && cur.length) flush();
      cur.push({ id: 'p' + (pid++), text: t, h: !!p.h });
      size += t.length;
    }
  }
  flush();
  return pages;
}
