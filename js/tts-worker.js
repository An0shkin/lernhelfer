// Нейросетевой голос (Piper) прямо в браузере: текст → фонемы (espeak) → звук (ONNX).
// Работает в отдельном потоке, чтобы не тормозить листание. Голоса скачиваются один раз и хранятся в кеше.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import { createPiperPhonemize } from '../vendor/piper/piper-phonemize.js';

const BASE = new URL('../vendor/', import.meta.url).href;
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
ort.env.wasm.wasmPaths = BASE + 'ort/';
ort.env.wasm.numThreads = 1;

let cur = null;          // { id, cfg, session }
let loading = null;      // Promise загрузки голоса
let phWasm = null, phData = null;

const voicePath = (id) => { // de_DE-thorsten-medium → de/de_DE/thorsten/medium/de_DE-thorsten-medium.onnx
  id = id.split('#')[0];
  const [loc, name, q] = id.split('-');
  return `${loc.split('_')[0]}/${loc}/${name}/${q}/${id}.onnx`;
};

async function cachedFetch(url, onProgress) {
  const cache = await caches.open('lernhelfer-voices');
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error('не удалось скачать голос (' + res.status + ')');
  const total = +res.headers.get('content-length') || 0;
  const reader = res.body.getReader();
  const parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (onProgress && total) onProgress(got / total);
  }
  const blob = new Blob(parts);
  await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {});
  return blob.arrayBuffer();
}
async function localBuf(name) {
  const r = await fetch(BASE + 'piper/' + name);
  if (!r.ok) throw new Error('нет файла ' + name);
  return r.arrayBuffer();
}

async function load(id) {
  id = id.split('#')[0];
  if (cur && cur.id === id) return cur;
  if (loading && loading.id === id) return loading.p;
  const p = (async () => {
    if (!phWasm) [phWasm, phData] = await Promise.all([localBuf('piper_phonemize.wasm'), localBuf('piper_phonemize.data')]);
    const path = HF + voicePath(id);
    const cfg = JSON.parse(new TextDecoder().decode(await cachedFetch(path + '.json')));
    const model = await cachedFetch(path, (f) => postMessage({ type: 'progress', id, f }));
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    cur = { id, cfg, session };
    return cur;
  })();
  loading = { id, p };
  try { return await p; } finally { if (loading && loading.p === p) loading = null; }
}

function phonemize(text, voice) {
  return new Promise((resolve, reject) => {
    let out = null;
    createPiperPhonemize({
      print: (d) => { try { out = JSON.parse(d).phoneme_ids; } catch (e) { /* служебная строка */ } },
      printErr: () => {},
      wasmBinary: phWasm.slice(0),
      getPreloadedPackage: () => phData.slice(0),
      locateFile: (u) => BASE + 'piper/' + (u.endsWith('.wasm') ? 'piper_phonemize.wasm' : 'piper_phonemize.data'),
    }).then((m) => {
      try { m.callMain(['-l', voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']); } catch (e) { /* выход из программы */ }
      if (out) resolve(out); else reject(new Error('фонемы не получены'));
    }, reject);
  });
}

function wav(pcm, sr) {
  const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  let p = 44;
  for (let i = 0; i < pcm.length; i++, p += 2) { const s = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7FFF, true); }
  return buf;
}

// espeak иногда выдаёт «ç» (ich-Laut) как c + отдельный значок (в таблице фонем он под номером 140), а в самом голосе
// всего 130 символов и «ç» есть как один символ. Склеиваем их; любые другие номера вне таблицы голоса выбрасываем,
// иначе модель падает с «indices element out of data bounds».
const COMBINING_CEDILLA_ID = 140;
export function fixIds(ids, cfg) {
  const lim = cfg.num_symbols || 130, map = cfg.phoneme_id_map || {};
  const pad = map['_'] ? map['_'][0] : 0;
  const cId = map.c && map.c[0], cedId = map['ç'] && map['ç'][0];
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id < lim) { out.push(id); continue; }
    if (ids[i + 1] === pad) i++;
    if (id === COMBINING_CEDILLA_ID && cedId !== undefined && out.length >= 2 && out[out.length - 1] === pad && out[out.length - 2] === cId) out[out.length - 2] = cedId;
  }
  return out;
}

async function synth(id, text) {
  const sid = +(id.split('#')[1] || 0);
  const { cfg, session } = await load(id);
  const ids = fixIds(await phonemize(text, cfg.espeak.voice), cfg);
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([cfg.inference.noise_scale, cfg.inference.length_scale, cfg.inference.noise_w]), [3]),
  };
  if (cfg.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(Math.min(sid, cfg.num_speakers - 1))]), [1]);
  const { output } = await session.run(feeds);
  return wav(output.data, cfg.audio.sample_rate);
}

self.onmessage = async (e) => {
  const { req, type, voice, text } = e.data;
  try {
    if (type === 'load') { await load(voice); postMessage({ req, ok: true }); return; }
    if (type === 'synth') { const b = await synth(voice, text); postMessage({ req, ok: true, wav: b }, [b]); return; }
    if (type === 'has') { const c = await caches.open('lernhelfer-voices'); postMessage({ req, ok: true, has: !!(await c.match(HF + voicePath(voice))) }); return; }
  } catch (err) {
    postMessage({ req, ok: false, error: String((err && err.message) || err) });
  }
};
