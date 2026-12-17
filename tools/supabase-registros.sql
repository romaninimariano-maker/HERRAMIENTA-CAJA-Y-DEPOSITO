-- Cadelo: guardado en la nube "cosa por cosa" (cada remito, cobro, cliente… es una fila).
-- Varias personas pueden cargar a la vez: cada fila tiene su número de revisión (rev),
-- y los números correlativos (remitos, clientes, envíos…) los da la nube.
-- Se corre una vez en el proyecto de Supabase (SQL editor o API de administración).

create sequence if not exists public.app_records_rev;

create table if not exists public.app_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  coll text not null,              -- colección: 'remitos', 'clients'… o '_' para datos sueltos
  rid text not null,               -- id de la cosa (o nombre del dato suelto)
  data jsonb,
  deleted boolean not null default false,
  rev bigint not null,             -- cambia en cada guardado
  pos bigint not null,             -- orden de alta (no cambia)
  by_user text,                    -- quién (usuario de la cuenta; etapa 2)
  device text,                     -- celular / computadora
  updated_at timestamptz not null default now(),
  primary key (user_id, coll, rid)
);
create index if not exists app_records_user_time on public.app_records (user_id, updated_at);

alter table public.app_records enable row level security;
drop policy if exists "leer lo propio" on public.app_records;
create policy "leer lo propio" on public.app_records for select to authenticated using (user_id = auth.uid());
-- Sin permisos de escritura directa: se escribe solo con push_records.
revoke all on public.app_records from anon, authenticated;
grant select on public.app_records to authenticated;

create or replace function public.cd_pad(n bigint, w int) returns text
language sql immutable as $$ select case when length(n::text) >= w then n::text else lpad(n::text, w, '0') end $$;

-- Guarda un lote de cambios. Cada item: { coll, rid, data, deleted, base }.
-- base = la revisión que ese aparato vio por última vez (null si es nueva).
-- Si la fila cambió desde entonces, no se pisa: vuelve en "conflicts" para juntarla.
create or replace function public.push_records(items jsonb, p_device text default null, p_by text default null, p_seed boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  it jsonb;
  cur public.app_records%rowtype;
  sq public.app_records%rowtype;
  is_found boolean;
  sq_found boolean;
  newdata jsonb;
  r bigint;
  applied jsonb := '[]'::jsonb;
  conflicts jsonb := '[]'::jsonb;
  c text; seqkey text; fld text; pfx text; w int; n bigint; cand text; rpfx text; changed boolean;
begin
  if me is null then raise exception 'sin sesión'; end if;
  for it in select value from jsonb_array_elements(items) loop
    c := it->>'coll';
    select * into cur from public.app_records where user_id = me and coll = c and rid = it->>'rid' for update;
    is_found := found;
    if is_found and not p_seed and (it->'base' is null or jsonb_typeof(it->'base') = 'null' or cur.rev <> (it->>'base')::bigint) then
      conflicts := conflicts || jsonb_build_object('coll', cur.coll, 'rid', cur.rid, 'rev', cur.rev, 'data', cur.data, 'deleted', cur.deleted, 'by', cur.by_user, 'device', cur.device);
      continue;
    end if;
    newdata := it->'data';
    changed := false;
    -- Números correlativos: los da la nube al dar de alta.
    -- Las cargas reservan número de remito desde el primer día (también las viejas que todavía no tenían).
    -- El remito que sale de una carga (o la carga borrada, que queda como remito anulado) conserva ese número.
    if not p_seed and newdata is not null and jsonb_typeof(newdata) = 'object' and not coalesce((it->>'deleted')::boolean, false)
       and (not is_found or (c = 'cargas' and coalesce(cur.data->>'number', '') = '')) then
      seqkey := null;
      if c = 'remitos' and newdata->>'source' = 'propio' and coalesce(newdata->>'cargaNumber', '') <> '' and newdata->>'number' = newdata->>'cargaNumber'
         and not exists (select 1 from public.app_records where user_id = me and coll = 'remitos' and not deleted and data->>'number' = newdata->>'number') then
        null; -- se queda con el número que reservó su carga
      elsif (c = 'remitos' and newdata->>'source' = 'propio') or c = 'cargas' then
        select * into sq from public.app_records where user_id = me and coll = '_' and rid = 'remitoNumbering' for update;
        sq_found := found;
        rpfx := coalesce(case when sq_found then sq.data->>'prefix' end, substring(newdata->>'number' from '^R (\d+)-'), '0001');
        n := coalesce(case when sq_found then (sq.data->>'next')::bigint end, 0);
        if not sq_found then
          select greatest(n, coalesce(max((substring(data->>'number' from '-(\d+)$'))::bigint), 0) + 1) into n
            from public.app_records where user_id = me and coll = 'remitos' and data->>'number' like 'R ' || cd_pad(rpfx::bigint, 4) || '-%';
        end if;
        if n < 1 then n := 1; end if;
        cand := 'R ' || cd_pad(rpfx::bigint, 4) || '-' || cd_pad(n, 8);
        while exists (select 1 from public.app_records where user_id = me and coll in ('remitos', 'cargas') and not deleted and data->>'number' = cand) loop
          n := n + 1; cand := 'R ' || cd_pad(rpfx::bigint, 4) || '-' || cd_pad(n, 8);
        end loop;
        if newdata->>'number' is distinct from cand then newdata := jsonb_set(newdata, '{number}', to_jsonb(cand)); changed := true; end if;
        r := nextval('public.app_records_rev');
        if sq_found then
          update public.app_records set data = coalesce(sq.data, '{}'::jsonb) || jsonb_build_object('next', n + 1), rev = r, updated_at = now(), device = p_device, by_user = p_by
            where user_id = me and coll = '_' and rid = 'remitoNumbering';
          applied := applied || jsonb_build_object('coll', '_', 'rid', 'remitoNumbering', 'rev', r, 'data', coalesce(sq.data, '{}'::jsonb) || jsonb_build_object('next', n + 1));
        else
          insert into public.app_records (user_id, coll, rid, data, rev, pos, device, by_user) values (me, '_', 'remitoNumbering', jsonb_build_object('prefix', rpfx, 'next', n + 1), r, r, p_device, p_by);
          applied := applied || jsonb_build_object('coll', '_', 'rid', 'remitoNumbering', 'rev', r, 'data', jsonb_build_object('prefix', rpfx, 'next', n + 1));
        end if;
      else
        if c = 'clients' then seqkey := 'clientSeq'; fld := 'code'; pfx := 'C-'; w := 4;
        elsif c = 'suppliers' then seqkey := 'supplierSeq'; fld := 'code'; pfx := 'P-'; w := 4;
        elsif c = 'shipments' then seqkey := 'shipSeq'; fld := 'number'; pfx := 'E-'; w := 5;
        elsif c = 'routes' then seqkey := 'routeSeq'; fld := 'number'; pfx := 'HR-'; w := 4;
        elsif c = 'purchases' then seqkey := 'purchaseSeq'; fld := 'number'; pfx := 'CP-'; w := 4;
        elsif c = 'workOrders' then seqkey := 'workOrderSeq'; fld := 'number'; pfx := 'OT-'; w := 4;
        end if;
        if seqkey is not null and coalesce(newdata->>fld, '') ~ ('^' || pfx || '\d+$') then
          select * into sq from public.app_records where user_id = me and coll = '_' and rid = seqkey for update;
          sq_found := found;
          n := coalesce(case when sq_found and jsonb_typeof(sq.data) = 'number' then (sq.data)::text::bigint end, 0);
          if not sq_found then
            select greatest(n, coalesce(max((substring(data->>fld from '(\d+)$'))::bigint), 0)) into n
              from public.app_records where user_id = me and coll = c and data->>fld ~ ('^' || pfx || '\d+$');
          end if;
          n := n + 1; cand := pfx || cd_pad(n, w);
          while exists (select 1 from public.app_records where user_id = me and coll = c and not deleted and data->>fld = cand) loop
            n := n + 1; cand := pfx || cd_pad(n, w);
          end loop;
          if newdata->>fld is distinct from cand then newdata := jsonb_set(newdata, array[fld], to_jsonb(cand)); changed := true; end if;
          r := nextval('public.app_records_rev');
          if sq_found then
            update public.app_records set data = to_jsonb(n), rev = r, updated_at = now(), device = p_device, by_user = p_by where user_id = me and coll = '_' and rid = seqkey;
          else
            insert into public.app_records (user_id, coll, rid, data, rev, pos, device, by_user) values (me, '_', seqkey, to_jsonb(n), r, r, p_device, p_by);
          end if;
          applied := applied || jsonb_build_object('coll', '_', 'rid', seqkey, 'rev', r, 'data', to_jsonb(n));
        end if;
      end if;
    end if;
    r := nextval('public.app_records_rev');
    if is_found then
      update public.app_records set data = newdata, deleted = coalesce((it->>'deleted')::boolean, false), rev = r, updated_at = now(), device = p_device, by_user = p_by
        where user_id = me and coll = c and rid = it->>'rid';
    else
      insert into public.app_records (user_id, coll, rid, data, deleted, rev, pos, device, by_user)
        values (me, c, it->>'rid', newdata, coalesce((it->>'deleted')::boolean, false), r, r, p_device, p_by);
    end if;
    applied := applied || (jsonb_build_object('coll', c, 'rid', it->>'rid', 'rev', r) || case when changed then jsonb_build_object('data', newdata) else '{}'::jsonb end);
  end loop;
  return jsonb_build_object('applied', applied, 'conflicts', conflicts);
end $$;

revoke all on function public.push_records(jsonb, text, text, boolean) from public, anon;
grant execute on function public.push_records(jsonb, text, text, boolean) to authenticated;
