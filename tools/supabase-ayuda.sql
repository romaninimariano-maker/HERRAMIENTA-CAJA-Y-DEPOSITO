-- Cadelo: Ayuda. Preguntas que los usuarios no encontraron, datos de soporte y quién puede leer las preguntas.
-- Los valores (número de WhatsApp de soporte y mails de quienes administran) se cargan aparte, no van en este repositorio.

-- Preguntas: cada cuenta solo puede anotar; leerlas, solo quienes administran.
create table if not exists public.help_questions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account text,          -- mail de la cuenta del negocio
  user_name text,        -- usuario de la cuenta (NANO, carolina…)
  question text not null check (char_length(question) between 3 and 500),
  route text,            -- en qué pantalla estaba
  device text,           -- celu / compu
  at timestamptz,        -- cuándo la escribió (puede llegar después, sin señal)
  created_at timestamptz not null default now()
);
alter table public.help_questions enable row level security;

-- Quiénes administran la ayuda (Cadelo).
create table if not exists public.help_admins (email text primary key);
alter table public.help_admins enable row level security;
revoke all on public.help_admins from anon, authenticated;

create or replace function public.help_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.help_admins where email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.help_is_admin() from public, anon;
grant execute on function public.help_is_admin() to authenticated;

drop policy if exists "anotar la propia" on public.help_questions;
create policy "anotar la propia" on public.help_questions for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "leer si administra" on public.help_questions;
create policy "leer si administra" on public.help_questions for select to authenticated using (public.help_is_admin());
revoke all on public.help_questions from anon, authenticated;
grant insert (account, user_name, question, route, device, at) on public.help_questions to authenticated;
grant select on public.help_questions to authenticated;

-- Datos de soporte que lee la app (por ejemplo, el WhatsApp de soporte). Solo lectura para las cuentas.
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;
drop policy if exists "leer config" on public.app_config;
create policy "leer config" on public.app_config for select to authenticated using (true);
revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to authenticated;
