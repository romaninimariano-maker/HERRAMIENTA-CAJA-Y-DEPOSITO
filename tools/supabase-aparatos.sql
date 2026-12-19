-- Cadelo: control de aparatos.
-- Cada aparato (celular o compu) tiene una llave propia, que guarda el navegador y manda en cada pedido
-- (encabezado x-cadelo-aparato). Si la cuenta tiene el control prendido, solo los aparatos aprobados
-- pueden leer o cargar datos. Aprueban los dueños (lista "owners"), con su clave de dueño.
-- La nube anota en silencio cada entrada, cada intento y cuántas cosas cargó cada aparato.
-- Los valores de cada cuenta (si el control está prendido y quiénes aprueban) se cargan aparte.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.sec_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  control boolean not null default false,       -- true: solo entran aparatos aprobados
  owners text[] not null default '{}'           -- usuarios que aprueban (en minúscula, sin espacios ni acentos)
);
-- La primera clave de dueño solo se puede crear mientras está abierta esta ventana (la abre Cadelo cuando el dueño avisa).
alter table public.sec_accounts add column if not exists setup_until timestamptz;
-- WhatsApp del dueño: el aparato que espera aprobación puede avisarle con un botón (el número se carga aparte, no va acá).
alter table public.sec_accounts add column if not exists notify_wa text;
create table if not exists public.sec_owner_pins (
  user_id uuid not null references auth.users(id) on delete cascade,
  owner text not null,
  pin_hash text not null,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, owner)
);
create table if not exists public.sec_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobado', 'rechazado')),
  label text,
  kind text,
  ua text,
  first_user text, last_user text,
  first_ip text, last_ip text,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  entries int not null default 0,
  changes int not null default 0,
  last_change timestamptz,
  decided_by text, decided_at timestamptz
);
create index if not exists sec_devices_user on public.sec_devices (user_id);
-- Aprobación con tiempo: hasta cuándo vale (null = siempre). Cuando vence, el aparato vuelve a «pendiente»
-- y se queda con la fecha en que venció, para mostrarla.
alter table public.sec_devices add column if not exists expires_at timestamptz;
create table if not exists public.sec_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.sec_devices(id) on delete set null,
  at timestamptz not null default now(),
  event text not null,
  user_name text,
  ip text,
  detail text
);
create index if not exists sec_log_user_at on public.sec_log (user_id, at desc);

alter table public.sec_accounts enable row level security;
alter table public.sec_owner_pins enable row level security;
alter table public.sec_devices enable row level security;
alter table public.sec_log enable row level security;
revoke all on public.sec_accounts, public.sec_owner_pins, public.sec_devices, public.sec_log from anon, authenticated;

alter table public.app_records add column if not exists device_id uuid;

-- ---------- Ayudantes ----------
create or replace function public.sec_hdr(n text) returns text
language sql stable as $$ select nullif(current_setting('request.headers', true), '')::json ->> n $$;

create or replace function public.sec_ip() returns text
language sql stable as $$
  select nullif(trim(split_part(coalesce(public.sec_hdr('x-forwarded-for'), public.sec_hdr('x-real-ip'), public.sec_hdr('cf-connecting-ip'), ''), ',', 1)), '')
$$;

create or replace function public.sec_hash(t text) returns text
language sql immutable as $$ select encode(extensions.digest(coalesce(t, ''), 'sha256'), 'hex') $$;

create or replace function public.sec_key(n text) returns text
language sql immutable as $$
  select regexp_replace(translate(lower(coalesce(n, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9]', '', 'g')
$$;

-- El aparato que hace este pedido (o null).
create or replace function public.sec_this_device() returns public.sec_devices
language sql stable security definer set search_path = public as $$
  select d.* from public.sec_devices d
  where d.user_id = auth.uid() and d.token_hash = public.sec_hash(public.sec_hdr('x-cadelo-aparato'))
    and coalesce(public.sec_hdr('x-cadelo-aparato'), '') <> ''
$$;

-- ¿El aparato está aprobado y su aprobación no venció?
create or replace function public.sec_dev_ok(st text, exp timestamptz) returns boolean
language sql stable as $$ select st = 'aprobado' and (exp is null or exp > now()) $$;

-- Pasa a «pendiente» los aparatos de la cuenta cuya aprobación ya venció (y lo anota en el registro).
create or replace function public.sec_expire(me uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  for d in update public.sec_devices set status = 'pendiente'
    where user_id = me and status = 'aprobado' and expires_at is not null and expires_at <= now() returning id, last_user, expires_at loop
    insert into public.sec_log (user_id, device_id, at, event, user_name, detail) values (me, d.id, d.expires_at, 'venció la aprobación', d.last_user, null);
  end loop;
end $$;

-- ¿Puede este aparato leer y cargar datos? Si no, corta el pedido con error (no devuelve vacío).
create or replace function public.sec_device_ok() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare ctl boolean; st text; ex timestamptz;
begin
  select control into ctl from public.sec_accounts where user_id = auth.uid();
  if not coalesce(ctl, false) then return true; end if;
  select status, expires_at into st, ex from public.sec_this_device();
  if public.sec_dev_ok(st, ex) then return true; end if;
  raise exception 'aparato no aprobado' using errcode = '42501';
end $$;
revoke all on function public.sec_device_ok() from public, anon;
grant execute on function public.sec_device_ok() to authenticated;

-- ---------- El freno en los datos ----------
drop policy if exists "leer lo propio" on public.app_records;
create policy "leer lo propio" on public.app_records for select to authenticated
  using (user_id = auth.uid() and (select public.sec_device_ok()));

drop policy if exists "leer lo propio" on public.app_state;
create policy "leer lo propio" on public.app_state for select to authenticated
  using ((select auth.uid()) = user_id and (select public.sec_device_ok()));
drop policy if exists "cambiar lo propio" on public.app_state;
create policy "cambiar lo propio" on public.app_state for update to authenticated
  using ((select auth.uid()) = user_id and (select public.sec_device_ok())) with check ((select auth.uid()) = user_id);
drop policy if exists "crear lo propio" on public.app_state;
create policy "crear lo propio" on public.app_state for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.sec_device_ok()));

drop policy if exists "anotar la propia" on public.help_questions;
create policy "anotar la propia" on public.help_questions for insert to authenticated
  with check (user_id = auth.uid() and (select public.sec_device_ok()));

-- Cada cosa guardada queda marcada con el aparato que la cargó, y el aparato suma un cambio.
create or replace function public.sec_mark_record() returns trigger
language plpgsql security definer set search_path = public as $$
declare d uuid;
begin
  perform public.sec_device_ok();
  select id into d from public.sec_this_device();
  new.device_id := d;
  if d is not null then update public.sec_devices set changes = changes + 1, last_change = now() where id = d; end if;
  return new;
end $$;
drop trigger if exists sec_mark_record on public.app_records;
create trigger sec_mark_record before insert or update on public.app_records
  for each row execute function public.sec_mark_record();

-- ---------- Llamadas de la app ----------
-- Al entrar (y cada tanto): registra el aparato si es nuevo, anota la entrada y dice si puede pasar.
-- p_event: 'entrada' (se anota), 'control' o 'espera' (no se anotan).
create or replace function public.sec_hello(p_user text, p_kind text, p_ua text, p_event text default 'entrada')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); tok text := public.sec_hdr('x-cadelo-aparato');
  acc public.sec_accounts%rowtype; dv public.sec_devices%rowtype; ip text := public.sec_ip();
  is_owner boolean; nm text := left(nullif(trim(coalesce(p_user, '')), ''), 60);
begin
  if me is null then raise exception 'sin sesión'; end if;
  if coalesce(tok, '') = '' or length(tok) < 20 then raise exception 'falta la llave del aparato'; end if;
  perform public.sec_expire(me);
  select * into acc from public.sec_accounts where user_id = me;
  select * into dv from public.sec_devices where user_id = me and token_hash = public.sec_hash(tok);
  if not found then
    insert into public.sec_devices (user_id, token_hash, kind, ua, first_user, last_user, first_ip, last_ip)
      values (me, public.sec_hash(tok), left(p_kind, 20), left(p_ua, 400), nm, nm, ip, ip) returning * into dv;
    insert into public.sec_log (user_id, device_id, event, user_name, ip) values (me, dv.id, 'aparato nuevo', nm, ip);
  end if;
  update public.sec_devices set last_seen = now(), last_ip = coalesce(ip, last_ip), last_user = coalesce(nm, last_user),
    ua = coalesce(left(p_ua, 400), ua), entries = entries + case when p_event = 'entrada' then 1 else 0 end
    where id = dv.id returning * into dv;
  if p_event = 'entrada' then
    insert into public.sec_log (user_id, device_id, event, user_name, ip)
      values (me, dv.id, case when not coalesce(acc.control, false) or dv.status = 'aprobado' then 'entrada'
                              when dv.status = 'rechazado' then 'intento (rechazado)' else 'pide entrar' end, nm, ip);
  end if;
  is_owner := nm is not null and public.sec_key(nm) = any(coalesce(acc.owners, '{}'));
  return jsonb_build_object(
    'control', coalesce(acc.control, false),
    'status', dv.status,
    'device', dv.id,
    'owner', is_owner,
    -- Sin ventana abierta para la primera clave, se comporta como si ya hubiera una (muestra el cartel común).
    'any_pin', exists (select 1 from public.sec_owner_pins where user_id = me) or acc.setup_until is null or acc.setup_until < now(),
    'has_pin', is_owner and exists (select 1 from public.sec_owner_pins where user_id = me and owner = public.sec_key(nm)),
    'pending', case when is_owner then (select count(*) from public.sec_devices where user_id = me and status = 'pendiente') else 0 end,
    'expiring', case when is_owner then (select count(*) from public.sec_devices where user_id = me and status = 'aprobado' and expires_at is not null and expires_at <= now() + interval '3 days') else 0 end,
    'expires', dv.expires_at,
    'wa', case when coalesce(acc.control, false) and dv.status <> 'aprobado' then acc.notify_wa end);
end $$;

-- Revisa la clave de dueño. Devuelve null si está bien, o el motivo. 5 errores: 15 minutos bloqueado.
create or replace function public.sec_pin_error(p_user text, p_pin text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k text := public.sec_key(p_user); pr public.sec_owner_pins%rowtype; dv public.sec_devices%rowtype;
begin
  if not exists (select 1 from public.sec_accounts where user_id = me and k = any(owners)) then return 'Este usuario no aprueba aparatos.'; end if;
  select * into dv from public.sec_this_device();
  if dv.id is null or not public.sec_dev_ok(dv.status, dv.expires_at) then return 'Este aparato no está aprobado.'; end if;
  select * into pr from public.sec_owner_pins where user_id = me and owner = k for update;
  if not found then return 'sin clave'; end if;
  if pr.locked_until is not null and pr.locked_until > now() then return 'Demasiados intentos. Probá de nuevo en 15 minutos.'; end if;
  if pr.pin_hash <> extensions.crypt(coalesce(p_pin, ''), pr.pin_hash) then
    update public.sec_owner_pins set fails = fails + 1,
      locked_until = case when fails + 1 >= 5 then now() + interval '15 minutes' else null end where user_id = me and owner = k;
    insert into public.sec_log (user_id, device_id, event, user_name, ip) values (me, dv.id, 'clave de dueño incorrecta', p_user, public.sec_ip());
    return 'La clave de dueño no es correcta.';
  end if;
  update public.sec_owner_pins set fails = 0, locked_until = null where user_id = me and owner = k;
  return null;
end $$;

-- Crear la clave de dueño. La primera de la cuenta se puede crear desde un aparato todavía no aprobado
-- (ese aparato queda aprobado). Las demás, solo desde un aparato ya aprobado.
create or replace function public.sec_owner_setpin(p_user text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k text := public.sec_key(p_user); dv public.sec_devices%rowtype; first boolean;
begin
  if not exists (select 1 from public.sec_accounts where user_id = me and k = any(owners)) then return jsonb_build_object('error', 'Este usuario no aprueba aparatos.'); end if;
  if coalesce(p_pin, '') !~ '^\d{4,6}$' then return jsonb_build_object('error', 'La clave de dueño tiene que tener de 4 a 6 números.'); end if;
  if exists (select 1 from public.sec_owner_pins where user_id = me and owner = k) then return jsonb_build_object('error', 'Ya tenés clave de dueño.'); end if;
  select * into dv from public.sec_this_device();
  if dv.id is null then return jsonb_build_object('error', 'Aparato desconocido. Volvé a entrar.'); end if;
  first := not exists (select 1 from public.sec_owner_pins where user_id = me);
  if first and not exists (select 1 from public.sec_accounts where user_id = me and setup_until > now()) then return jsonb_build_object('error', 'Este aparato tiene que ser aprobado por el dueño de la cuenta.'); end if;
  if not first and not public.sec_dev_ok(dv.status, dv.expires_at) then return jsonb_build_object('error', 'Primero otro dueño tiene que aprobar este aparato.'); end if;
  insert into public.sec_owner_pins (user_id, owner, pin_hash) values (me, k, extensions.crypt(p_pin, extensions.gen_salt('bf')));
  if dv.status <> 'aprobado' then
    update public.sec_devices set status = 'aprobado', expires_at = null, decided_by = p_user, decided_at = now(),
      label = coalesce(label, case when kind = 'celular' then 'Celu de ' else 'Compu de ' end || p_user) where id = dv.id;
  end if;
  insert into public.sec_log (user_id, device_id, event, user_name, ip) values (me, dv.id, 'creó su clave de dueño', p_user, public.sec_ip());
  return jsonb_build_object('ok', true);
end $$;

-- Cambiar la propia clave de dueño.
create or replace function public.sec_owner_changepin(p_user text, p_pin text, p_new text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); e text;
begin
  e := public.sec_pin_error(p_user, p_pin);
  if e is not null then return jsonb_build_object('error', e); end if;
  if coalesce(p_new, '') !~ '^\d{4,6}$' then return jsonb_build_object('error', 'La clave de dueño tiene que tener de 4 a 6 números.'); end if;
  update public.sec_owner_pins set pin_hash = extensions.crypt(p_new, extensions.gen_salt('bf')) where user_id = me and owner = public.sec_key(p_user);
  insert into public.sec_log (user_id, device_id, event, user_name, ip) values (me, (select id from public.sec_this_device()), 'cambió su clave de dueño', p_user, public.sec_ip());
  return jsonb_build_object('ok', true);
end $$;

-- Panel de aparatos (solo dueños, con su clave).
create or replace function public.sec_panel(p_user text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); e text;
begin
  e := public.sec_pin_error(p_user, p_pin);
  if e is not null then return jsonb_build_object('error', e); end if;
  perform public.sec_expire(me);
  return jsonb_build_object('ok', true, 'me', (select id from public.sec_this_device()), 'now', now(),
    'devices', coalesce((select jsonb_agg(to_jsonb(d) - 'token_hash' - 'user_id' order by d.created_at) from public.sec_devices d where d.user_id = me), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'event', l.event, 'user', l.user_name, 'ip', l.ip, 'device', l.device_id, 'detail', l.detail) order by l.at desc)
              from (select * from public.sec_log where user_id = me order by at desc limit 200) l), '[]'::jsonb));
end $$;

-- Qué cargó un aparato (lo último que quedó guardado desde ese aparato).
create or replace function public.sec_device_changes(p_user text, p_pin text, p_device uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); e text;
begin
  e := public.sec_pin_error(p_user, p_pin);
  if e is not null then return jsonb_build_object('error', e); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((select jsonb_agg(x order by x.at desc) from (
    select r.coll, r.rid, r.deleted, r.by_user as by, r.updated_at as at,
      coalesce(r.data->>'number', r.data->>'code', r.data->>'name', r.data->>'client', r.data->>'concept', r.data->>'description') as what,
      r.data->>'clientName' as client, r.data->>'total' as total, r.data->>'amount' as amount
    from public.app_records r where r.user_id = me and r.device_id = p_device and r.coll <> '_'
    order by r.updated_at desc limit 100) x), '[]'::jsonb));
end $$;

-- Aprobar (con plazo), cambiar el plazo, rechazar, sacar o ponerle nombre a un aparato.
-- Plazo: p_unit 'dias' (1 a 31), 'semanas' (1 a 3), 'meses' (1 a 12) o 'siempre'. Se cuenta desde ahora.
drop function if exists public.sec_decide(text, text, uuid, text, text);
create or replace function public.sec_plazo(p_unit text, p_count int) returns jsonb
language plpgsql stable as $$
begin
  if coalesce(p_unit, 'siempre') = 'siempre' then return jsonb_build_object('until', null); end if;
  if p_unit not in ('dias', 'semanas', 'meses') then return jsonb_build_object('error', 'Elegí Días, Semanas, Meses o Siempre.'); end if;
  if p_count is null or p_count < 1 then return jsonb_build_object('error', 'Escribí la cantidad.'); end if;
  if p_unit = 'dias' and p_count > 31 then return jsonb_build_object('error', 'Para más de 31 días elegí Semanas o Meses.'); end if;
  if p_unit = 'semanas' and p_count > 3 then return jsonb_build_object('error', 'Para más de 3 semanas elegí Meses.'); end if;
  if p_unit = 'meses' and p_count > 12 then return jsonb_build_object('error', 'El máximo es 12 meses. Para más, elegí Siempre.'); end if;
  return jsonb_build_object('until', now() + case p_unit when 'dias' then make_interval(days => p_count) when 'semanas' then make_interval(weeks => p_count) else make_interval(months => p_count) end);
end $$;
create or replace function public.sec_decide(p_user text, p_pin text, p_device uuid, p_action text, p_label text default null, p_unit text default 'siempre', p_count int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); e text; dv public.sec_devices%rowtype; mine uuid := (select id from public.sec_this_device()); pz jsonb; until timestamptz; det text;
begin
  e := public.sec_pin_error(p_user, p_pin);
  if e is not null then return jsonb_build_object('error', e); end if;
  select * into dv from public.sec_devices where id = p_device and user_id = me;
  if not found then return jsonb_build_object('error', 'Ese aparato no existe.'); end if;
  if p_action in ('rechazar', 'sacar') and dv.id = mine then return jsonb_build_object('error', 'No podés sacar el aparato que estás usando.'); end if;
  if p_action in ('aprobar', 'plazo') then
    pz := public.sec_plazo(p_unit, p_count);
    if pz ? 'error' then return jsonb_build_object('error', pz->>'error'); end if;
    until := (pz->>'until')::timestamptz;
    if p_action = 'plazo' and dv.status <> 'aprobado' then return jsonb_build_object('error', 'Ese aparato no está aprobado.'); end if;
    det := case when until is null then 'sin vencimiento' else 'vence el ' || to_char(until at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI') end;
  end if;
  if p_action = 'aprobar' then
    update public.sec_devices set status = 'aprobado', expires_at = until, decided_by = p_user, decided_at = now(), label = coalesce(nullif(trim(p_label), ''), label) where id = dv.id;
  elsif p_action = 'plazo' then
    update public.sec_devices set expires_at = until, decided_by = p_user, decided_at = now() where id = dv.id;
  elsif p_action in ('rechazar', 'sacar') then
    update public.sec_devices set status = 'rechazado', expires_at = null, decided_by = p_user, decided_at = now(), label = coalesce(nullif(trim(p_label), ''), label) where id = dv.id;
  elsif p_action = 'nombrar' then
    update public.sec_devices set label = nullif(left(trim(coalesce(p_label, '')), 40), '') where id = dv.id;
  else return jsonb_build_object('error', 'Acción desconocida.');
  end if;
  insert into public.sec_log (user_id, device_id, event, user_name, ip, detail)
    values (me, dv.id, case p_action when 'aprobar' then 'aprobado' when 'plazo' then 'plazo cambiado' when 'rechazar' then 'rechazado' when 'sacar' then 'sacado' else 'nombre cambiado' end, p_user, public.sec_ip(), det);
  return jsonb_build_object('ok', true, 'until', until);
end $$;

revoke all on function public.sec_hello(text, text, text, text) from public, anon;
revoke all on function public.sec_pin_error(text, text) from public, anon, authenticated;
revoke all on function public.sec_owner_setpin(text, text) from public, anon;
revoke all on function public.sec_owner_changepin(text, text, text) from public, anon;
revoke all on function public.sec_panel(text, text) from public, anon;
revoke all on function public.sec_device_changes(text, text, uuid) from public, anon;
revoke all on function public.sec_decide(text, text, uuid, text, text, text, int) from public, anon;
revoke all on function public.sec_expire(uuid) from public, anon, authenticated;
revoke all on function public.sec_this_device() from public, anon, authenticated;
grant execute on function public.sec_hello(text, text, text, text) to authenticated;
grant execute on function public.sec_owner_setpin(text, text) to authenticated;
grant execute on function public.sec_owner_changepin(text, text, text) to authenticated;
grant execute on function public.sec_panel(text, text) to authenticated;
grant execute on function public.sec_device_changes(text, text, uuid) to authenticated;
grant execute on function public.sec_decide(text, text, uuid, text, text, text, int) to authenticated;
