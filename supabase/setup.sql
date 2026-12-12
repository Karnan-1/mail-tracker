-- Mail Tracker · MADE by Goutham
-- One-time database setup. Paste this whole file into Supabase > SQL Editor and click Run.
-- Safe to run again: it only creates what is missing and replaces functions.
--
-- Privacy by design (see PRIVACY.md):
--   * Your account key is never stored, only its SHA-256 hash.
--   * No IP addresses and no raw browser strings are stored. Only a short device label.
--   * City/country can be switched off per account.
--   * Everything is deleted automatically after the retention period (default 90 days).
--   * Recipients can opt out; their address is stored only as a SHA-256 hash.
--   * Tables are private (RLS on, no policies). Only the server, using the service key, can call these functions.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists mailtrack;
revoke all on schema mailtrack from public, anon, authenticated;

-- ---------------------------------------------------------------- tables
create table if not exists mailtrack.owners (
  owner_hash text primary key,
  retention_days int not null default 90 check (retention_days between 7 and 730),
  collect_location boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists mailtrack.emails (
  id uuid primary key,
  owner_hash text not null,
  sender text,
  recipients jsonb not null default '[]'::jsonb,
  subject text,
  links jsonb not null default '[]'::jsonb,
  sent_at timestamptz not null default now(),
  suppress_until timestamptz,
  tracking_blocked boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists emails_owner_sent on mailtrack.emails (owner_hash, sent_at desc);

create table if not exists mailtrack.events (
  id bigserial primary key,
  email_id uuid not null references mailtrack.emails(id) on delete cascade,
  kind text not null check (kind in ('open','click')),
  link_index int,
  url text,
  at timestamptz not null default now(),
  ua text,        -- kept for older installs; new code never writes it
  device text,
  city text,
  country text,
  ip_hash text    -- kept for older installs; new code never writes it
);
create index if not exists events_email_at on mailtrack.events (email_id, at desc);
create index if not exists events_at on mailtrack.events (at desc);

create table if not exists mailtrack.push_subs (
  id bigserial primary key,
  owner_hash text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  label text,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_owner on mailtrack.push_subs (owner_hash);

create table if not exists mailtrack.optouts (
  email_hash text primary key,
  created_at timestamptz not null default now()
);

create table if not exists mailtrack.config (k text primary key, v text not null);

-- upgrades from earlier versions
alter table mailtrack.emails add column if not exists tracking_blocked boolean not null default false;
update mailtrack.events set ua = null, ip_hash = null where ua is not null or ip_hash is not null;
drop function if exists public.mt_register(text, uuid, text, jsonb, text, jsonb, timestamptz);
drop function if exists public.mt_log_event(uuid, text, int, text, text, text, text, text);

alter table mailtrack.owners enable row level security;
alter table mailtrack.emails enable row level security;
alter table mailtrack.events enable row level security;
alter table mailtrack.push_subs enable row level security;
alter table mailtrack.optouts enable row level security;
alter table mailtrack.config enable row level security;

-- ---------------------------------------------------------------- helpers
create or replace function mailtrack.owner_of(p_key text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p_key, 'sha256'), 'hex')
$$;

create or replace function mailtrack.email_hash(p_email text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(lower(trim(coalesce(p_email, ''))), 'sha256'), 'hex')
$$;

-- true when called by the server with the service key (or, on older installs, with the shared server secret)
create or replace function mailtrack.trusted(p_secret text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
      or exists (select 1 from mailtrack.config where k = 'server_secret_hash'
                  and v = encode(extensions.digest(coalesce(p_secret, ''), 'sha256'), 'hex'))
$$;

create or replace function mailtrack.check_key(p_key text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_key is null or length(p_key) < 32 then raise exception 'bad key'; end if;
  return mailtrack.owner_of(p_key);
end $$;

create or replace function mailtrack.purge(p_owner text default null) returns int
language plpgsql set search_path = '' as $$
declare n int;
begin
  delete from mailtrack.emails e
   using (select o.owner_hash, o.retention_days from mailtrack.owners o
           where p_owner is null or o.owner_hash = p_owner) s
   where e.owner_hash = s.owner_hash and e.sent_at < now() - make_interval(days => s.retention_days);
  get diagnostics n = row_count;
  -- owners without a settings row get the default 90 days
  delete from mailtrack.emails e
   where (p_owner is null or e.owner_hash = p_owner)
     and not exists (select 1 from mailtrack.owners o where o.owner_hash = e.owner_hash)
     and e.sent_at < now() - interval '90 days';
  return n;
end $$;

-- ---------------------------------------------------------------- owner API (called by the server)
create or replace function public.mt_register(
  p_key text, p_id uuid, p_sender text, p_recipients jsonb,
  p_subject text, p_links jsonb, p_sent_at timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner text; v_blocked boolean;
begin
  v_owner := mailtrack.check_key(p_key);
  insert into mailtrack.owners (owner_hash) values (v_owner) on conflict do nothing;
  select exists (
    select 1 from jsonb_array_elements(coalesce(p_recipients, '[]'::jsonb)) r
      join mailtrack.optouts o on o.email_hash = mailtrack.email_hash(r ->> 'email')
  ) into v_blocked;
  insert into mailtrack.emails (id, owner_hash, sender, recipients, subject, links, sent_at, suppress_until, tracking_blocked)
  values (p_id, v_owner, left(p_sender, 320), coalesce(p_recipients, '[]'::jsonb),
          left(p_subject, 1000), coalesce(p_links, '[]'::jsonb), coalesce(p_sent_at, now()),
          coalesce(p_sent_at, now()) + interval '15 seconds', v_blocked)
  on conflict (id) do update
    set sender = excluded.sender, recipients = excluded.recipients, subject = excluded.subject,
        links = excluded.links, tracking_blocked = excluded.tracking_blocked
    where mailtrack.emails.owner_hash = v_owner;
  delete from mailtrack.events e using mailtrack.emails m
   where e.email_id = p_id and m.id = p_id and m.owner_hash = v_owner
     and (e.at < m.suppress_until or m.tracking_blocked);
  return jsonb_build_object('ok', true, 'blocked', v_blocked);
end $$;

create or replace function public.mt_suppress(p_key text, p_id uuid, p_seconds int default 30)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_ok boolean;
begin
  update mailtrack.emails
     set suppress_until = greatest(coalesce(suppress_until, now()), now() + make_interval(secs => least(greatest(p_seconds, 5), 120)))
   where id = p_id and owner_hash = mailtrack.check_key(p_key);
  v_ok := found;
  if v_ok then
    delete from mailtrack.events where email_id = p_id and kind = 'open' and at > now() - interval '12 seconds';
  end if;
  return v_ok;
end $$;

create or replace function public.mt_list(p_key text, p_limit int default 300)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner text := mailtrack.check_key(p_key); v jsonb;
begin
  perform mailtrack.purge(v_owner);
  select coalesce(jsonb_agg(row_to_json(t) order by t.sent_at desc), '[]'::jsonb) into v from (
    select m.id, m.sender, m.recipients, m.subject, m.sent_at, m.tracking_blocked,
      (select count(*) from mailtrack.events e where e.email_id = m.id and e.kind = 'open') as opens,
      (select count(*) from mailtrack.events e where e.email_id = m.id and e.kind = 'click') as clicks,
      (select min(at) from mailtrack.events e where e.email_id = m.id and e.kind = 'open') as first_open,
      (select max(at) from mailtrack.events e where e.email_id = m.id) as last_activity,
      (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.at, 'url', e.url,
                 'device', e.device, 'city', e.city, 'country', e.country) order by e.at desc), '[]'::jsonb)
         from mailtrack.events e where e.email_id = m.id) as events
    from mailtrack.emails m
    where m.owner_hash = v_owner
    order by m.sent_at desc
    limit least(greatest(p_limit, 1), 1000)
  ) t;
  return v;
end $$;

create or replace function public.mt_events_since(p_key text, p_since timestamptz)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'email_id', m.id, 'subject', m.subject, 'recipients', m.recipients,
      'kind', e.kind, 'at', e.at, 'url', e.url, 'device', e.device, 'city', e.city) order by e.at), '[]'::jsonb)
  from mailtrack.events e join mailtrack.emails m on m.id = e.email_id
  where m.owner_hash = mailtrack.check_key(p_key) and e.at > p_since
$$;

create or replace function public.mt_settings(p_key text, p_retention_days int default null, p_collect_location boolean default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner text := mailtrack.check_key(p_key); v mailtrack.owners;
begin
  insert into mailtrack.owners (owner_hash) values (v_owner) on conflict do nothing;
  update mailtrack.owners
     set retention_days = case when p_retention_days is null then retention_days else least(greatest(p_retention_days, 7), 730) end,
         collect_location = coalesce(p_collect_location, collect_location)
   where owner_hash = v_owner
   returning * into v;
  if p_collect_location = false then
    update mailtrack.events e set city = null, country = null
      from mailtrack.emails m where m.id = e.email_id and m.owner_hash = v_owner;
  end if;
  if p_retention_days is not null then perform mailtrack.purge(v_owner); end if;
  return jsonb_build_object('retention_days', v.retention_days, 'collect_location', v.collect_location);
end $$;

create or replace function public.mt_delete_email(p_key text, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from mailtrack.emails where id = p_id and owner_hash = mailtrack.check_key(p_key);
  return found;
end $$;

create or replace function public.mt_delete_all(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner text := mailtrack.check_key(p_key); n_e int; n_p int;
begin
  delete from mailtrack.emails where owner_hash = v_owner; get diagnostics n_e = row_count;
  delete from mailtrack.push_subs where owner_hash = v_owner; get diagnostics n_p = row_count;
  delete from mailtrack.owners where owner_hash = v_owner;
  return jsonb_build_object('emails_deleted', n_e, 'devices_removed', n_p);
end $$;

create or replace function public.mt_export(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'exported_at', now(),
    'settings', (select to_jsonb(o) - 'owner_hash' from mailtrack.owners o where o.owner_hash = mailtrack.check_key(p_key)),
    'emails', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'sender', m.sender, 'recipients', m.recipients, 'subject', m.subject, 'links', m.links,
        'sent_at', m.sent_at, 'tracking_blocked', m.tracking_blocked,
        'events', (select coalesce(jsonb_agg(to_jsonb(e) - 'email_id' - 'ua' - 'ip_hash' - 'id' order by e.at), '[]'::jsonb)
                     from mailtrack.events e where e.email_id = m.id)) order by m.sent_at), '[]'::jsonb)
        from mailtrack.emails m where m.owner_hash = mailtrack.check_key(p_key)),
    'alert_devices', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'created_at', created_at)), '[]'::jsonb)
        from mailtrack.push_subs where owner_hash = mailtrack.check_key(p_key)))
$$;

create or replace function public.mt_push_subscribe(p_key text, p_endpoint text, p_p256dh text, p_auth text, p_label text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_endpoint !~ '^https://' then raise exception 'bad endpoint'; end if;
  insert into mailtrack.push_subs (owner_hash, endpoint, p256dh, auth, label)
  values (mailtrack.check_key(p_key), left(p_endpoint, 1000), left(p_p256dh, 200), left(p_auth, 100), left(p_label, 60))
  on conflict (endpoint) do update set owner_hash = excluded.owner_hash, p256dh = excluded.p256dh,
    auth = excluded.auth, label = excluded.label;
  return true;
end $$;

create or replace function public.mt_push_unsubscribe(p_key text, p_endpoint text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from mailtrack.push_subs where endpoint = p_endpoint and owner_hash = mailtrack.check_key(p_key);
  return found;
end $$;

create or replace function public.mt_push_devices(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', label, 'created_at', created_at) order by created_at), '[]'::jsonb)
    from mailtrack.push_subs where owner_hash = mailtrack.check_key(p_key)
$$;

-- ---------------------------------------------------------------- tracking API (pixel / click, server only)
create or replace function public.mt_record(
  p_secret text, p_id uuid, p_kind text, p_link_index int default null, p_ua text default null,
  p_device text default null, p_city text default null, p_country text default null, p_ip_hash text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email mailtrack.emails; v_url text; v_logged boolean := false; v_subs jsonb := '[]'::jsonb; v_loc boolean;
begin
  if not mailtrack.trusted(p_secret) then raise exception 'forbidden'; end if;
  select * into v_email from mailtrack.emails where id = p_id;
  if not found then return jsonb_build_object('found', false); end if;
  if p_kind = 'click' then v_url := v_email.links ->> p_link_index; end if;
  if v_email.tracking_blocked then return jsonb_build_object('found', true, 'url', v_url, 'logged', false); end if;
  select coalesce((select collect_location from mailtrack.owners where owner_hash = v_email.owner_hash), true) into v_loc;
  if not (v_email.suppress_until is not null and now() < v_email.suppress_until)
     and not (p_kind = 'open' and exists (select 1 from mailtrack.events
              where email_id = p_id and kind = 'open' and at > now() - interval '10 seconds')) then
    insert into mailtrack.events (email_id, kind, link_index, url, device, city, country)
    values (p_id, p_kind, p_link_index, v_url, left(p_device, 100),
            case when v_loc then left(p_city, 100) end, case when v_loc then left(p_country, 8) end);
    v_logged := true;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', jsonb_build_object('p256dh', p256dh, 'auth', auth))), '[]'::jsonb)
      into v_subs from mailtrack.push_subs where owner_hash = v_email.owner_hash;
  end if;
  return jsonb_build_object('found', true, 'url', v_url, 'logged', v_logged,
    'subject', v_email.subject, 'recipients', v_email.recipients, 'subs', v_subs);
end $$;

create or replace function public.mt_link(p_id uuid, p_link_index int) returns text
language sql stable security definer set search_path = '' as $$
  select links ->> p_link_index from mailtrack.emails where id = p_id
$$;

create or replace function public.mt_push_drop(p_secret text, p_endpoint text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not mailtrack.trusted(p_secret) then raise exception 'forbidden'; end if;
  delete from mailtrack.push_subs where endpoint = p_endpoint;
  return found;
end $$;

-- Recipient opt-out: stores only a hash of the address, blocks tracking for past and future emails to it.
create or replace function public.mt_optout(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  if trim(coalesce(p_email, '')) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad email'; end if;
  h := mailtrack.email_hash(p_email);
  insert into mailtrack.optouts (email_hash) values (h) on conflict do nothing;
  update mailtrack.emails m set tracking_blocked = true
   where exists (select 1 from jsonb_array_elements(m.recipients) r where mailtrack.email_hash(r ->> 'email') = h);
  delete from mailtrack.events e using mailtrack.emails m where e.email_id = m.id and m.tracking_blocked;
  return true;
end $$;

-- ---------------------------------------------------------------- access: server (service key) only
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'mt\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- daily clean-up (uses pg_cron when available)
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron not available; old data is still removed whenever you open your list.';
    return;
  end;
  perform cron.unschedule(jobid) from cron.job where jobname = 'mailtrack-purge';
  perform cron.schedule('mailtrack-purge', '17 3 * * *', 'select mailtrack.purge()');
end $$;
