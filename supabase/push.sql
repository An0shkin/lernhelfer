create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  keys       jsonb not null,
  tz         text not null default 'Europe/Berlin',
  times      int[] not null default '{9,13,19}',
  last_sent  text,
  updated_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "own subs" on public.push_subs;
create policy "own subs" on public.push_subs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.push_subs from anon;
grant select, insert, update, delete on public.push_subs to authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'lernhelfer-notify';
select cron.schedule('lernhelfer-notify', '0 * * * *', $$
  select net.http_post(
    url := 'https://ojyqxsfhopqoyqbwdfex.supabase.co/functions/v1/notify',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
$$);
