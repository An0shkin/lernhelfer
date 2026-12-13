// Напоминания (Web Push): подписка этого устройства и выбранные часы.
import { cloud, sbClient, SB } from './cloud.js';

export const DEFAULT_TIMES = [9, 13, 19];

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin'; } catch (e) { return 'Europe/Berlin'; } };

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function callFn(method, body) {
  const { data } = await sbClient().auth.getSession();
  if (!data.session) throw new Error('Сначала войдите в аккаунт');
  const r = await fetch(SB.url + '/functions/v1/notify', { method, headers: { Authorization: 'Bearer ' + data.session.access_token, apikey: SB.key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || j.message || j.msg || ('сервер ответил ' + r.status));
  return j;
}
async function currentSub() {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
export async function isOn() {
  if (!supported() || Notification.permission !== 'granted') return false;
  return !!(await currentSub());
}

async function save(sub, times) {
  const j = sub.toJSON();
  const { error } = await sbClient().from('push_subs').upsert({ endpoint: j.endpoint, user_id: cloud.user.id, keys: j.keys, tz: tz(), times, updated_at: new Date().toISOString() }, { onConflict: 'endpoint' });
  if (error) throw new Error(error.message);
}

export async function enable(times) {
  if (!cloud.user) throw new Error('Сначала войдите в аккаунт');
  if (!supported()) throw new Error('Этот браузер не умеет показывать уведомления');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Уведомления запрещены. Разрешите их в настройках браузера или телефона для этого приложения');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = await callFn('GET');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  await save(sub, times);
}
// при каждом запуске обновляем часы и часовой пояс (они могли поменяться на другом устройстве)
export async function refresh(times) {
  if (!cloud.user || !(await isOn())) return;
  await save(await currentSub(), times).catch(() => {});
}
export async function disable() {
  const sub = await currentSub();
  if (!sub) return;
  if (cloud.user) await sbClient().from('push_subs').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}
export async function test() {
  const j = await callFn('POST', { test: true });
  if (!j.sent) throw new Error('Сервер не нашёл подписку этого устройства — выключите и включите напоминания');
  return j;
}
