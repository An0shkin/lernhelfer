// Чтение книги вслух: по предложениям, с подсветкой, паузой, перемоткой и управлением с экрана блокировки.
import * as neural from './neural.js';

const ABBR = /^(z|b|d|h|u|a|s|v|o|e|g|i|mr|mrs|ms|jr|vs|no|bzw|usw|ca|nr|dr|prof|vgl|ggf|evtl|inkl|sog|etc|bspw|ff|st|str|mio|mrd|abs|kap|tab|abb|т|е|г|гг|др|пр|см|стр|им)$/i;

// предложения страницы: текст + номера слов (для подсветки)
export function sentencesOf(P) {
  const out = [];
  for (const para of P.paras) {
    let cur = null;
    const flush = () => { if (cur && cur.lo >= 0 && cur.text.trim()) { cur.text = cur.text.trim(); out.push(cur); } cur = null; };
    const toks = para.toks || [];
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (!cur) cur = { text: '', lo: -1, hi: -1, words: [] };
      if (typeof t === 'number') {
        if (cur.lo < 0) cur.lo = t;
        cur.hi = t; cur.words.push({ i: t, at: cur.text.length, len: P.words[t].t.length }); cur.text += P.words[t].t;
      } else {
        cur.text += t;
        const prev = typeof toks[k - 1] === 'number' ? P.words[toks[k - 1]].t : '';
        const end = /[.!?…]/.test(t) && !(/^\.\s*$/.test(t) && (ABBR.test(prev) || /^\d+$/.test(prev)));
        const longCut = cur.text.length > 240 && /[,;:–—]\s/.test(t);
        if (end || longCut) flush();
      }
    }
    flush();
  }
  return out;
}

export class BookPlayer {
  // h: { loadPage(i) → страница с words/paras, showPage(i), highlight(page, sent|null, word), onState(st), meta(), total(), voice(lang) → {engine, voice}, toast(msg) }
  constructor(h) {
    this.h = h; this.rate = 1; this.playing = false; this.active = false;
    this.page = 0; this.sents = []; this.si = 0; this.cache = new Map(); this.status = '';
    this.audio = new Audio(); this.audio.preload = 'auto';
    this.audio.addEventListener('ended', () => { if (this.playing && this.engine === 'neural') this.next(true); });
    this.audio.addEventListener('timeupdate', () => this.trackWord());
    this.audio.addEventListener('pause', () => { if (this.playing && this.engine === 'neural' && !this.switching && this.audio.currentTime < this.audio.duration - 0.05) { this.playing = false; this.emit(); } });
    this.audio.addEventListener('play', () => { if (!this.playing && this.active) { this.playing = true; this.emit(); } });
    neural.setProgressHandler((f) => { this.status = 'Скачиваю голос: ' + Math.round(f * 100) + '%'; this.emit(); });
    this.media();
  }
  emit() { this.h.onState(this); this.mediaState(); }

  async start(page, fromWord = -1) {
    this.stop(true);
    this.active = true; this.playing = true; this.page = page;
    await this.loadSents();
    this.si = 0;
    if (fromWord >= 0) { const k = this.sents.findIndex((s) => fromWord >= s.lo && fromWord <= s.hi); if (k >= 0) this.si = k; }
    const sample = this.sents.slice(0, 8).map((s) => s.text).join(' ');
    this.lang = /[\u0400-\u04FF]/.test(sample) ? (/[іїєґІЇЄҐ]/.test(sample) ? 'uk' : 'ru') : (this.h.lang ? this.h.lang() : 'de');
    await this.resolveVoice();
    if (!this.active) return;
    this.status = ''; this.emit();
    this.playCurrent();
  }
  async resolveVoice() {
    const v = this.h.voice(this.lang);
    this.engine = v.engine === 'neural' && neural.supported() ? 'neural' : 'system';
    this.voice = v.voice;
    if (this.engine === 'neural') {
      this.status = 'Готовлю голос…'; this.emit();
      try { await neural.load(this.voice); } catch (e) {
        this.h.toast('Нейроголос не загрузился (' + e.message + '), читаю голосом устройства');
        this.engine = 'system';
      }
    }
  }
  // смена голоса или движка на ходу: текущее предложение звучит заново новым голосом
  async applyVoice() {
    if (!this.active) return;
    const was = this.playing;
    this.token = null;
    try { this.audio.pause(); } catch (e) { /* пусто */ }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    for (const p of this.cache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    this.cache.clear();
    this.status = 'Меняю голос…'; this.emit();
    await this.resolveVoice();
    this.status = ''; this.playing = was; this.emit();
    if (was) this.playCurrent();
  }
  async loadSents() {
    this.P = await this.h.loadPage(this.page);
    this.sents = this.P ? sentencesOf(this.P) : [];
  }
  key(page, si) { return this.voice + '|' + page + '|' + si; }
  async audioFor(page, si, sents) {
    const k = this.key(page, si);
    if (!this.cache.has(k)) {
      const p = neural.synth(this.voice, sents[si].text).then((b) => URL.createObjectURL(b));
      p.catch(() => this.cache.delete(k));
      this.cache.set(k, p);
    }
    return this.cache.get(k);
  }
  prefetch() {
    if (this.engine !== 'neural') return;
    for (let d = 1; d <= 4; d++) { const j = this.si + d; if (j < this.sents.length) this.audioFor(this.page, j, this.sents).catch(() => {}); }
    // старые записи — освобождаем память
    for (const [k, p] of this.cache) {
      const [, pg, s] = k.split('|');
      if (+pg < this.page || (+pg === this.page && +s < this.si - 2)) { p.then((u) => URL.revokeObjectURL(u)).catch(() => {}); this.cache.delete(k); }
    }
  }
  async playCurrent() {
    if (!this.active) return;
    const s = this.sents[this.si];
    if (!s) return this.next(true);
    this.word = -1;
    this.h.highlight(this.page, s, -1);
    this.mediaMeta();
    if (this.engine === 'system') return this.speakSystem(s);
    const my = this.token = {};
    let url;
    try {
      if (!this.cache.has(this.key(this.page, this.si))) { this.status = 'Озвучиваю…'; this.emit(); }
      url = await this.audioFor(this.page, this.si, this.sents);
    } catch (e) {
      // одна неудачная фраза не должна отключать хороший голос на всю книгу: пропускаем её, и только после 3 сбоев подряд переходим на голос устройства
      this.cache.delete(this.key(this.page, this.si));
      this.fails = (this.fails || 0) + 1;
      if (this.fails >= 3) { this.h.toast('Ошибка нейроголоса: ' + e.message); this.engine = 'system'; this.status = ''; this.emit(); return this.playCurrent(); }
      this.status = 'Пропускаю предложение…'; this.emit();
      return this.next(true);
    }
    this.fails = 0;
    if (this.token !== my || !this.active) return;
    this.status = ''; this.emit();
    this.switching = true;
    this.audio.src = url; this.audio.playbackRate = this.rate;
    this.switching = false;
    if (this.playing) { try { await this.audio.play(); } catch (e) { this.playing = false; this.emit(); } }
    this.prefetch();
  }
  speakSystem(s) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(s.text.replace(/[/\\|_*#~^=+<>[\]{}]/g, ' '));
    u.lang = this.lang === 'ru' ? 'ru-RU' : 'de-DE'; u.rate = 0.95 * this.rate;
    const vv = this.h.systemVoice && this.h.systemVoice(u.lang); if (vv) u.voice = vv;
    const my = this.token = {};
    u.onboundary = (e) => { if (this.token !== my || e.name === 'sentence') return; const w = s.words.filter((x) => x.at <= e.charIndex).pop(); if (w && w.i !== this.word) { this.word = w.i; this.h.highlight(this.page, s, w.i); } };
    u.onend = () => { if (this.token === my && this.playing) this.next(true); };
    if (this.playing) speechSynthesis.speak(u);
    this.sysUtter = u;
  }
  trackWord() {
    if (this.engine !== 'neural' || !this.audio.duration) return;
    const s = this.sents[this.si]; if (!s) return;
    const pos = (this.audio.currentTime / this.audio.duration) * s.text.length;
    const w = s.words.filter((x) => x.at <= pos).pop();
    if (w && w.i !== this.word) { this.word = w.i; this.h.highlight(this.page, s, w.i); }
  }
  async next(auto) {
    if (!this.active) return;
    if (this.si + 1 < this.sents.length) { this.si++; return this.playCurrent(); }
    if (this.page + 1 >= this.h.total()) { this.stop(); this.h.toast('Книга дочитана'); return; }
    this.page++; await this.loadSents(); this.si = 0;
    this.h.showPage(this.page);
    if (auto || this.playing) this.playCurrent();
  }
  async prev() {
    if (!this.active) return;
    if (this.engine === 'neural' && this.audio.currentTime > 1.5) { this.audio.currentTime = 0; return; }
    if (this.si > 0) { this.si--; return this.playCurrent(); }
    if (this.page > 0) { this.page--; await this.loadSents(); this.si = Math.max(0, this.sents.length - 1); this.h.showPage(this.page); this.playCurrent(); }
  }
  pause() {
    if (!this.active) return;
    this.playing = false;
    if (this.engine === 'neural') this.audio.pause(); else speechSynthesis.cancel();
    this.emit();
  }
  resume() {
    if (!this.active) return;
    this.playing = true; this.emit();
    if (this.engine === 'neural' && this.audio.src && this.audio.currentTime < (this.audio.duration || 1e9) - 0.05) this.audio.play().catch(() => {});
    else this.playCurrent();
  }
  toggle() { if (this.playing) this.pause(); else this.resume(); }
  setRate(r) { this.rate = r; this.audio.playbackRate = r; if (this.engine === 'system' && this.playing) this.playCurrent(); this.emit(); }
  stop(silent) {
    const was = this.active;
    this.active = false; this.playing = false; this.token = null;
    try { this.audio.pause(); } catch (e) { /* пусто */ }
    if (this.engine === 'system') speechSynthesis.cancel();
    for (const p of this.cache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    this.cache.clear(); this.status = '';
    if (was) this.h.highlight(this.page, null, -1);
    if (!silent) this.emit();
    if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'none'; }
  }

  // ---------- экран блокировки / наушники ----------
  media() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession, set = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) { /* не поддерживается */ } };
    set('play', () => this.resume()); set('pause', () => this.pause()); set('stop', () => this.stop());
    set('previoustrack', () => this.prev()); set('nexttrack', () => this.next());
    set('seekbackward', () => this.prev()); set('seekforward', () => this.next());
  }
  mediaMeta() {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const m = this.h.meta();
    navigator.mediaSession.metadata = new MediaMetadata({ title: m.title, artist: m.author || 'Lernhelfer', album: 'стр. ' + (this.page + 1), artwork: [{ src: new URL('./icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] });
  }
  mediaState() { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = this.active ? (this.playing ? 'playing' : 'paused') : 'none'; }
}
