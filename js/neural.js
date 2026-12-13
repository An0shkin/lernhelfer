// Обёртка над потоком с нейросетевым голосом (Piper).
export const VOICES = {
  de: [
    { id: 'de_DE-thorsten-medium', name: 'Thorsten — мужской, чёткий (≈60 МБ)' },
    { id: 'de_DE-thorsten-high', name: 'Thorsten HD — мужской, лучшее качество (≈110 МБ)' },
    { id: 'de_DE-kerstin-low', name: 'Kerstin — женский (≈60 МБ)' },
    { id: 'de_DE-ramona-low', name: 'Ramona — женский (≈60 МБ)' },
    { id: 'de_DE-eva_k-x_low', name: 'Eva — женский, маленький (≈20 МБ)' },
  ],
  en: [
    { id: 'en_US-lessac-medium', name: 'Lessac — женский, американский (≈60 МБ)' },
    { id: 'en_US-ryan-medium', name: 'Ryan — мужской, американский (≈60 МБ)' },
    { id: 'en_US-amy-medium', name: 'Amy — женский, американский (≈60 МБ)' },
    { id: 'en_GB-alba-medium', name: 'Alba — женский, британский (≈60 МБ)' },
    { id: 'en_GB-northern_english_male-medium', name: 'Northern — мужской, британский (≈60 МБ)' },
  ],
  uk: [
    { id: 'uk_UA-ukrainian_tts-medium', name: 'Лада — жіночий (≈75 МБ)' },
    { id: 'uk_UA-ukrainian_tts-medium#1', name: 'Микита — чоловічий (≈75 МБ)' },
    { id: 'uk_UA-ukrainian_tts-medium#2', name: 'Тетяна — жіночий (≈75 МБ)' },
  ],
  ru: [
    { id: 'ru_RU-irina-medium', name: 'Ирина — женский (≈60 МБ)' },
    { id: 'ru_RU-dmitri-medium', name: 'Дмитрий — мужской (≈60 МБ)' },
    { id: 'ru_RU-denis-medium', name: 'Денис — мужской (≈60 МБ)' },
  ],
};
export const supported = () => typeof Worker !== 'undefined' && 'caches' in window && typeof WebAssembly !== 'undefined';

let worker = null, seq = 0;
const waiting = new Map();
let onProgress = null;
export const setProgressHandler = (fn) => { onProgress = fn; };

function w() {
  if (!worker) {
    worker = new Worker(new URL('./tts-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'progress') { if (onProgress) onProgress(d.f, d.id); return; }
      const p = waiting.get(d.req); if (!p) return;
      waiting.delete(d.req);
      if (d.ok) p.res(d); else p.rej(new Error(d.error));
    };
    worker.onerror = (e) => { for (const p of waiting.values()) p.rej(new Error(e.message || 'ошибка голоса')); waiting.clear(); worker = null; };
  }
  return worker;
}
const call = (msg, transfer) => new Promise((res, rej) => { const req = ++seq; waiting.set(req, { res, rej }); w().postMessage({ ...msg, req }, transfer || []); });

export const load = (voice) => call({ type: 'load', voice });
export const has = (voice) => call({ type: 'has', voice }).then((d) => d.has).catch(() => false);
export async function synth(voice, text) {
  const d = await call({ type: 'synth', voice, text });
  return new Blob([d.wav], { type: 'audio/wav' });
}
