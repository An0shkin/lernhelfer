// Чтение книги вслух: по предложениям, с подсветкой, паузой, перемоткой и управлением с экрана блокировки.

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
    this.page = 0; this.sents = []; this.si = 0; this.status = ''; this.engine = 'system';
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
    if (!this.active) return;
    this.status = ''; this.emit();
    this.playCurrent();
  }
  // смена голоса на ходу: текущее предложение звучит заново новым голосом
  async applyVoice() {
    if (!this.active) return;
    this.token = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.status = ''; this.emit();
    if (this.playing) this.playCurrent();
  }
  async loadSents() {
    this.P = await this.h.loadPage(this.page);
    this.sents = this.P ? sentencesOf(this.P) : [];
  }
  async playCurrent() {
    if (!this.active) return;
    const s = this.sents[this.si];
    if (!s) return this.next(true);
    this.word = -1;
    this.h.highlight(this.page, s, -1);
    this.mediaMeta();
    this.speakSystem(s);
  }
  speakSystem(s) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(s.text.replace(/[/\\|_*#~^=+<>[\]{}]/g, ' '));
    u.lang = { ru: 'ru-RU', uk: 'uk-UA', en: 'en-US' }[this.lang] || 'de-DE'; u.rate = 0.95 * this.rate;
    const vv = this.h.systemVoice && this.h.systemVoice(u.lang); if (vv) u.voice = vv;
    const my = this.token = {};
    u.onboundary = (e) => { if (this.token !== my || e.name === 'sentence') return; const w = s.words.filter((x) => x.at <= e.charIndex).pop(); if (w && w.i !== this.word) { this.word = w.i; this.h.highlight(this.page, s, w.i); } };
    u.onend = () => { if (this.token === my && this.playing) this.next(true); };
    if (this.playing) speechSynthesis.speak(u);
    this.sysUtter = u;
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
    if (this.si > 0) { this.si--; return this.playCurrent(); }
    if (this.page > 0) { this.page--; await this.loadSents(); this.si = Math.max(0, this.sents.length - 1); this.h.showPage(this.page); this.playCurrent(); }
  }
  pause() {
    if (!this.active) return;
    this.playing = false;
    speechSynthesis.cancel();
    this.emit();
  }
  resume() {
    if (!this.active) return;
    this.playing = true; this.emit();
    this.playCurrent();
  }
  toggle() { if (this.playing) this.pause(); else this.resume(); }
  setRate(r) { this.rate = r; if (this.playing) this.playCurrent(); this.emit(); }
  stop(silent) {
    const was = this.active;
    this.active = false; this.playing = false; this.token = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.status = '';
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
