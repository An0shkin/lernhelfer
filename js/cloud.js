// Аккаунты и облачная синхронизация (Supabase).
// Локальная IndexedDB остаётся главной: приложение работает и без интернета,
// а изменения копятся в «исходящих» и уходят в облако, когда есть сеть.
import { db, onChange } from './db.js';

const SB_URL = 'https://ojyqxsfhopqoyqbwdfex.supabase.co';
const SB_KEY = 'sb_publishable_uFOqt9lI38V72z66PFX47g_onNva2UV';
const BUCKET = 'pages';
const LOCAL_ONLY = ['voiceDe', 'voiceRu']; // голоса у каждого устройства свои

export const cloud = { user: null, status: 'off', lastSync: 0, error: '' };
let sb = null, outbox = new Map(), timer = 0, running = null, again = false;
let hooks = { onPulled: () => {}, onStatus: () => {}, onRecovery: () => {} };

function client() {
  if (!sb && window.supabase) sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  return sb;
}
const setStatus = (s, err = '') => { cloud.status = s; cloud.error = err; hooks.onStatus(cloud); };
const imgPath = (id) => cloud.user.id + '/' + String(id).replace(/[^a-zA-Z0-9_-]/g, '_') + '.jpg';

// ---------- исходящие изменения ----------
let saveT = 0;
const saveOutbox = () => { clearTimeout(saveT); saveT = setTimeout(() => db.kvSet('outbox', [...outbox.values()], true).catch(() => {}), 300); };
function mark(store, id, deleted) {
  if (!cloud.user) return;
  outbox.set(store + '|' + id, { store, id, deleted });
  saveOutbox();
  schedule(2500);
}
onChange(mark);

export function schedule(ms = 1500) { if (!cloud.user) return; clearTimeout(timer); timer = setTimeout(() => sync(), ms); }

// ---------- старт ----------
export async function init(h) {
  hooks = { ...hooks, ...h };
  const c = client();
  if (!c) return null;
  outbox = new Map(((await db.kvGet('outbox')) || []).map((o) => [o.store + '|' + o.id, o]));
  c.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') setTimeout(() => hooks.onRecovery(), 50);
    if (ev === 'SIGNED_OUT') { cloud.user = null; setStatus('off'); }
    if (session && session.user && !cloud.user) adopt(session.user);
  });
  const { data } = await c.auth.getSession();
  if (data.session) await adopt(data.session.user);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300); });
  window.addEventListener('online', () => schedule(300));
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 90000);
  return cloud.user;
}

async function adopt(user) {
  if (cloud.user && cloud.user.id === user.id) return;
  cloud.user = user;
  const owner = await db.kvGet('owner');
  if (owner && owner !== user.id) {
    // на устройстве данные другого человека — убираем их
    for (const s of ['docs', 'pages', 'cards']) await db.clear(s);
    const st = await db.kvGet('settings');
    if (st) { st.geminiKey = ''; await db.kvSet('settings', st, true); }
    await db.kvDel('lastPull'); outbox.clear(); await db.kvSet('outbox', [], true);
  }
  if (owner !== user.id) {
    await db.kvSet('owner', user.id, true);
    // первые данные на этом устройстве (до входа) отправляем в аккаунт
    for (const s of ['docs', 'pages', 'cards']) for (const o of await db.all(s)) outbox.set(s + '|' + o.id, { store: s, id: o.id, deleted: false });
    if (await db.kvGet('settings')) outbox.set('kv|settings', { store: 'kv', id: 'settings', deleted: false });
    saveOutbox();
  }
  setStatus('idle');
  schedule(100);
}

// ---------- синхронизация ----------
export function sync() {
  if (!cloud.user) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    if (!navigator.onLine) { setStatus('offline'); return; }
    setStatus('syncing');
    try {
      await push();
      const changed = await pull();
      cloud.lastSync = Date.now();
      setStatus('idle');
      if (changed.size) hooks.onPulled(changed);
    } catch (e) {
      console.warn('sync', e);
      setStatus(navigator.onLine ? 'error' : 'offline', String(e.message || e));
    }
  })().finally(() => { running = null; if (again) { again = false; schedule(500); } });
  return running;
}

async function rowFor(o) {
  if (o.deleted) {
    if (o.store === 'pages') client().storage.from(BUCKET).remove([imgPath(o.id)]).catch(() => {});
    return { user_id: cloud.user.id, store: o.store, id: o.id, data: null, deleted: true };
  }
  if (o.store === 'kv') {
    const st = { ...((await db.kvGet('settings')) || {}) };
    LOCAL_ONLY.forEach((k) => delete st[k]);
    return { user_id: cloud.user.id, store: 'kv', id: 'settings', data: st, deleted: false };
  }
  const obj = await db.get(o.store, o.id);
  if (!obj) return { user_id: cloud.user.id, store: o.store, id: o.id, data: null, deleted: true };
  let data = obj;
  if (o.store === 'pages') {
    if (obj.blob && !obj.img) {
      const path = imgPath(obj.id);
      const { error } = await client().storage.from(BUCKET).upload(path, obj.blob, { upsert: true, contentType: 'image/jpeg' });
      if (error) throw error;
      obj.img = path;
      await db.put('pages', obj, true);
    }
    data = { ...obj }; delete data.blob;
  }
  return { user_id: cloud.user.id, store: o.store, id: o.id, data, deleted: false };
}

async function push() {
  const items = [...outbox.entries()];
  for (let i = 0; i < items.length; i += 25) {
    const chunk = items.slice(i, i + 25);
    const rows = [];
    for (const [, o] of chunk) rows.push(await rowFor(o));
    const { error } = await client().from('items').upsert(rows, { onConflict: 'user_id,store,id' });
    if (error) throw error;
    // удаляем из исходящих только то, что не менялось заново во время отправки
    for (const [k, o] of chunk) if (outbox.get(k) === o) outbox.delete(k);
    saveOutbox();
  }
}

async function pull() {
  const changed = new Set();
  let since = (await db.kvGet('lastPull')) || '1970-01-01T00:00:00Z';
  // небольшой запас назад, чтобы не потерять одновременные записи
  const from = new Date(new Date(since).getTime() - 30000).toISOString();
  let last = since, offset = 0;
  for (;;) {
    const { data, error } = await client().from('items').select('store,id,data,deleted,updated_at')
      .gt('updated_at', from).order('updated_at', { ascending: true }).range(offset, offset + 499);
    if (error) throw error;
    for (const r of data) {
      if (r.updated_at > last) last = r.updated_at;
      if (outbox.has(r.store + '|' + r.id)) continue; // локальная правка новее — она уйдёт следующей
      if (await apply(r)) changed.add(r.store);
    }
    if (data.length < 500) break;
    offset += 500;
  }
  await db.kvSet('lastPull', last, true);
  return changed;
}

async function apply(r) {
  if (r.store === 'kv') {
    if (r.id !== 'settings' || !r.data) return false;
    const cur = (await db.kvGet('settings')) || {};
    const next = { ...cur, ...r.data };
    LOCAL_ONLY.forEach((k) => { if (k in cur) next[k] = cur[k]; });
    if (JSON.stringify(next) === JSON.stringify(cur)) return false;
    await db.kvSet('settings', next, true);
    return true;
  }
  if (!['docs', 'pages', 'cards'].includes(r.store)) return false;
  const cur = await db.get(r.store, r.id);
  if (r.deleted) { if (!cur) return false; await db.del(r.store, r.id, true); return true; }
  const next = { ...r.data };
  if (r.store === 'pages' && cur && cur.blob) next.blob = cur.blob;
  if (cur) { const a = { ...cur }; delete a.blob; const b = { ...next }; delete b.blob; if (JSON.stringify(a) === JSON.stringify(b)) return false; }
  await db.put(r.store, next, true);
  return true;
}

// картинка страницы, пришедшей с другого устройства, скачивается при первом открытии
export async function fetchPageImage(page) {
  if (page.blob || !page.img || !cloud.user) return page;
  const { data, error } = await client().storage.from(BUCKET).download(page.img);
  if (error) throw error;
  page.blob = data;
  await db.put('pages', page, true);
  return page;
}

// ---------- аккаунт ----------
const RU = [
  [/invalid login credentials/i, 'Неверная почта или пароль'],
  [/already registered|already been registered|user already exists/i, 'Аккаунт с этой почтой уже есть — войдите'],
  [/email not confirmed/i, 'Почта не подтверждена: откройте письмо и нажмите ссылку'],
  [/password should be at least|weak password|password is too/i, 'Пароль слишком короткий: минимум 6 символов'],
  [/rate limit|too many|security purposes/i, 'Слишком много попыток — подождите минуту и попробуйте снова'],
  [/unable to validate email|invalid email|email address .* is invalid/i, 'Проверьте адрес почты'],
  [/failed to fetch|network/i, 'Нет связи с сервером. Проверьте интернет'],
  [/signups not allowed/i, 'Регистрация сейчас закрыта']
];
const ruErr = (e) => { const m = String((e && e.message) || e); const f = RU.find(([r]) => r.test(m)); return f ? f[1] : m; };
const backUrl = () => location.origin + location.pathname;

export async function signUp(email, password) {
  const c = client(); if (!c) throw new Error('Облако недоступно');
  const { data, error } = await c.auth.signUp({ email, password, options: { emailRedirectTo: backUrl() } });
  if (error) throw new Error(ruErr(error));
  if (data.user && data.user.identities && data.user.identities.length === 0) throw new Error(ruErr('already registered'));
  if (data.session) { await adopt(data.session.user); return { confirm: false }; }
  return { confirm: true };
}
export async function signIn(email, password) {
  const c = client(); if (!c) throw new Error('Облако недоступно');
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(ruErr(error));
  await adopt(data.user);
}
export async function resetPassword(email) {
  const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: backUrl() });
  if (error) throw new Error(ruErr(error));
}
export async function setNewPassword(password) {
  const { error } = await client().auth.updateUser({ password });
  if (error) throw new Error(ruErr(error));
}
export async function signOut() {
  try { await sync(); } catch (e) { /* выходим всё равно */ }
  if (outbox.size && !confirm('Часть изменений ещё не отправлена в облако (нет интернета). Выйти всё равно? Они пропадут.')) return false;
  try { if (hooks.beforeSignOut) await hooks.beforeSignOut(); } catch (e) { /* не мешает выходу */ }
  await client().auth.signOut().catch(() => {});
  cloud.user = null;
  for (const s of ['docs', 'pages', 'cards']) await db.clear(s);
  for (const k of ['owner', 'lastPull', 'outbox', 'settings', 'guest']) await db.kvDel(k);
  outbox.clear();
  return true;
}
export const pending = () => outbox.size;
export const sbClient = () => client();
export const SB = { url: SB_URL, key: SB_KEY };
