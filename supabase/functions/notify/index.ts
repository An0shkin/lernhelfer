// Lernhelfer: напоминания «пора учить слова» (Web Push).
// Вызывается раз в час из pg_cron или пользователем для проверки (с его токеном входа).
// Повторный вызов в тот же час ничего не шлёт (last_sent), поэтому открытый адрес безопасен.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createECDH } from 'node:crypto';
import { Buffer } from 'node:buffer';

// публичный ключ вычисляется из секретного VAPID_PRIVATE — хранить нужно только его
function vapidPublic(priv: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(priv, 'base64url'));
  return ecdh.getPublicKey().toString('base64url');
}
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
function serviceKey() {
  const a = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY');
  if (a) return a;
  try { const o = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); return o.default || Object.values(o)[0] || ''; } catch { return ''; }
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function local(now: Date, tz: string) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
    return { hour: parseInt(p.hour, 10), slot: `${p.year}-${p.month}-${p.day}-${p.hour}` };
  } catch { return { hour: now.getUTCHours(), slot: now.toISOString().slice(0, 13) }; }
}
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const priv = Deno.env.get('VAPID_PRIVATE');
  if (!priv) return json({ error: 'На сервере не задан ключ VAPID_PRIVATE' }, 500);
  const pub = vapidPublic(priv);
  if (req.method === 'GET') return json({ publicKey: pub });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey() as string, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  let onlyUser: string | null = null;
  if (body.test) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return json({ error: 'Войдите в аккаунт' }, 403);
    onlyUser = data.user.id; // проверка: только себе
  }
  webpush.setVapidDetails('https://an0shkin.github.io/lernhelfer/', pub, priv);

  const now = new Date();
  let q = sb.from('push_subs').select('*');
  if (onlyUser) q = q.eq('user_id', onlyUser);
  const { data: subs, error } = await q;
  if (error) return json({ error: error.message }, 500);
  const todo = (subs || []).filter((s) => {
    if (onlyUser) return true;
    const l = local(now, s.tz);
    return (s.times || []).includes(l.hour) && s.last_sent !== l.slot;
  });

  const counts = new Map<string, { due: number; fresh: number }>();
  for (const uid of new Set(todo.map((s) => s.user_id))) {
    let due = 0, fresh = 0, from = 0;
    for (;;) {
      const { data: rows, error: e2 } = await sb.from('items').select('data').eq('user_id', uid).eq('store', 'cards').eq('deleted', false).range(from, from + 999);
      if (e2) break;
      for (const r of rows || []) {
        const s = r.data && r.data.srs;
        if (!s || (s.reps === 0 && !s.last)) fresh++;
        else if (s.last && s.due <= now.getTime()) due++;
      }
      if (!rows || rows.length < 1000) break;
      from += 1000;
    }
    counts.set(uid, { due, fresh });
  }

  let sent = 0, removed = 0;
  for (const s of todo) {
    const c = counts.get(s.user_id) || { due: 0, fresh: 0 };
    const learn = Math.min(c.fresh, 15);
    if (!onlyUser && !c.due && !learn) continue; // учить нечего — не беспокоим
    const parts: string[] = [];
    if (c.due) parts.push(`повторить ${c.due} ${plural(c.due, 'слово', 'слова', 'слов')}`);
    if (learn) parts.push(`выучить ${learn} ${plural(learn, 'новое слово', 'новых слова', 'новых слов')}`);
    const payload = JSON.stringify({
      title: onlyUser && body.test ? 'Lernhelfer: проверка' : 'Пора учить слова',
      body: parts.length ? 'Сегодня: ' + parts.join(' и ') + '.' : 'На сегодня всё выучено — отлично!',
      url: './#study', badge: c.due,
    });
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 3600 * 3, urgency: 'normal' });
      sent++;
      if (!onlyUser) await sb.from('push_subs').update({ last_sent: local(now, s.tz).slot }).eq('endpoint', s.endpoint);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { await sb.from('push_subs').delete().eq('endpoint', s.endpoint); removed++; }
      else console.error('push', code, (e as Error).message);
    }
  }
  return json({ ok: true, checked: todo.length, sent, removed });
});
