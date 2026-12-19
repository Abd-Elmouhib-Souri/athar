-- Designs catalog (Supabase Storage + public.designs) and pack_orders design
-- selection & snapshot fields.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

-- ---------------------------------------------------------------------------
-- 1. Private Storage bucket "designs" (service_role reads/writes only;
--    thumbnails are served through GET /designs/[designId]/image).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('designs', 'designs', false, 3670016, array['image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = 3670016,
      allowed_mime_types = array['image/png', 'image/jpeg'];

-- ---------------------------------------------------------------------------
-- 2. public.designs table (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.designs (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  theme        text not null check (char_length(btrim(theme)) between 1 and 60),
  format       text not null check (format in ('A4', 'A5', 'A3')),
  storage_path text not null check (char_length(btrim(storage_path)) between 1 and 200),
  mime_type    text not null check (mime_type in ('image/png', 'image/jpeg')),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

grant select, insert, update, delete on public.designs to service_role;
revoke all on public.designs from anon, authenticated;
alter table public.designs enable row level security;

create index if not exists designs_active_created_idx
  on public.designs (active, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Evolve pack_orders with optional design link + immutable title snapshot.
-- ---------------------------------------------------------------------------
alter table public.pack_orders
  add column if not exists design_id             uuid references public.designs(id) on delete set null,
  add column if not exists design_title_snapshot text;

create index if not exists pack_orders_design_id_idx
  on public.pack_orders (design_id)
  where design_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Design catalog RPCs (SECURITY DEFINER, service_role only).
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_design(
  p_id           uuid,
  p_title        text,
  p_theme        text,
  p_format       text,
  p_storage_path text,
  p_mime_type    text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_theme text := btrim(coalesce(p_theme, ''));
  v_path  text := btrim(coalesce(p_storage_path, ''));
  v_row   designs%rowtype;
begin
  if char_length(v_title) not between 1 and 80 then
    return jsonb_build_object('status', 'invalid', 'field', 'title');
  end if;
  if char_length(v_theme) not between 1 and 60 then
    return jsonb_build_object('status', 'invalid', 'field', 'theme');
  end if;
  if p_format is null or p_format not in ('A4', 'A5', 'A3') then
    return jsonb_build_object('status', 'invalid', 'field', 'format');
  end if;
  if char_length(v_path) not between 1 and 200 then
    return jsonb_build_object('status', 'invalid', 'field', 'storage_path');
  end if;
  if p_mime_type is null or p_mime_type not in ('image/png', 'image/jpeg') then
    return jsonb_build_object('status', 'invalid', 'field', 'mime_type');
  end if;

  insert into public.designs (id, title, theme, format, storage_path, mime_type, active)
  values (coalesce(p_id, gen_random_uuid()), v_title, v_theme, p_format, v_path, p_mime_type, true)
  returning * into v_row;

  return jsonb_build_object(
    'status', 'ok',
    'design', jsonb_build_object(
      'id', v_row.id,
      'title', v_row.title,
      'theme', v_row.theme,
      'format', v_row.format,
      'storage_path', v_row.storage_path,
      'mime_type', v_row.mime_type,
      'active', v_row.active,
      'created_at', v_row.created_at
    )
  );
end;
$$;

create or replace function public.admin_toggle_design_active(
  p_design_id uuid,
  p_active    boolean
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if p_active is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.designs
     set active = p_active
   where id = p_design_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok', 'id', p_design_id, 'active', p_active);
end;
$$;

create or replace function public.list_active_designs()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with rows as (
    select id, title, theme, format, mime_type, created_at
      from public.designs
     where active = true
     order by created_at desc, lower(title) asc
     limit 100
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'title', title,
        'theme', theme,
        'format', format,
        'mime_type', mime_type,
        'created_at', created_at
      )
    ),
    '[]'::jsonb
  )
  from rows;
$$;

create or replace function public.get_design_image_meta(p_design_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'status', 'ok',
        'id', d.id,
        'storage_path', d.storage_path,
        'mime_type', d.mime_type,
        'active', d.active
      )
        from public.designs d
       where d.id = p_design_id
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Update create_pack_order to accept optional p_design_id + snapshot title.
--    Drop the 5-arg overload so PostgREST resolves one unambiguous signature.
-- ---------------------------------------------------------------------------
drop function if exists public.create_pack_order(uuid, text, text, integer, text);

create or replace function public.create_pack_order(
  p_cafe_id   uuid,
  p_theme     text,
  p_format    text,
  p_quantity  integer,
  p_notes     text default null,
  p_design_id uuid default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_cafe          cafes%rowtype;
  v_design        designs%rowtype;
  v_has_design    boolean := false;
  v_theme         text;
  v_format        text;
  v_notes         text := nullif(btrim(coalesce(p_notes, '')), '');
  v_pending_count integer;
  v_order         pack_orders%rowtype;
begin
  -- Lock the café row so concurrent submissions serialize against rate limits.
  select * into v_cafe from public.cafes where id = p_cafe_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not v_cafe.actif then
    return jsonb_build_object('status', 'cafe_inactive');
  end if;

  if p_design_id is not null then
    select * into v_design from public.designs where id = p_design_id and active = true;
    if not found then
      return jsonb_build_object('status', 'invalid', 'field', 'design_id');
    end if;
    v_has_design := true;
    v_theme := case
      when v_design.theme in ('cafe_chill', 'mandala', 'enfants', 'mixte') then v_design.theme
      when p_theme in ('cafe_chill', 'mandala', 'enfants', 'mixte') then p_theme
      else 'mixte'
    end;
    v_format := coalesce(nullif(btrim(coalesce(p_format, '')), ''), v_design.format);
  else
    v_theme := p_theme;
    v_format := coalesce(nullif(btrim(coalesce(p_format, '')), ''), 'A4');
  end if;

  if v_theme is null or v_theme not in ('cafe_chill', 'mandala', 'enfants', 'mixte') then
    return jsonb_build_object('status', 'invalid', 'field', 'pack_theme');
  end if;
  if v_format is null or v_format not in ('A5', 'A4', 'A3') then
    return jsonb_build_object('status', 'invalid', 'field', 'pack_format');
  end if;
  if p_quantity is null or p_quantity not in (50, 100, 250, 500) then
    return jsonb_build_object('status', 'invalid', 'field', 'quantity');
  end if;
  if v_notes is not null and char_length(v_notes) > 300 then
    return jsonb_build_object('status', 'invalid', 'field', 'notes');
  end if;

  -- Guard 1: reject duplicate identical submission within 60 seconds.
  if exists (
    select 1
      from public.pack_orders
     where cafe_id = p_cafe_id
       and pack_theme = v_theme
       and pack_format = v_format
       and quantity = p_quantity
       and design_id is not distinct from p_design_id
       and created_at > now() - interval '60 seconds'
  ) then
    return jsonb_build_object('status', 'duplicate_recent');
  end if;

  -- Guard 2: cap open pending orders per café at 2.
  select count(*)::integer into v_pending_count
    from public.pack_orders
   where cafe_id = p_cafe_id
     and status = 'pending';
  if v_pending_count >= 2 then
    return jsonb_build_object('status', 'too_many_pending');
  end if;

  insert into public.pack_orders (
    cafe_id,
    pack_theme,
    pack_format,
    quantity,
    notes,
    snapshot_cafe_name,
    snapshot_reward,
    snapshot_threshold,
    snapshot_telephone,
    design_id,
    design_title_snapshot
  )
  values (
    v_cafe.id,
    v_theme,
    v_format,
    p_quantity,
    v_notes,
    v_cafe.nom,
    v_cafe.recompense_label,
    v_cafe.seuil_tampons,
    v_cafe.telephone,
    case when v_has_design then v_design.id else null end,
    case when v_has_design then v_design.title else null end
  )
  returning * into v_order;

  return jsonb_build_object(
    'status', 'ok',
    'order', jsonb_build_object(
      'id', v_order.id,
      'cafe_id', v_order.cafe_id,
      'pack_theme', v_order.pack_theme,
      'pack_format', v_order.pack_format,
      'quantity', v_order.quantity,
      'notes', v_order.notes,
      'snapshot_cafe_name', v_order.snapshot_cafe_name,
      'snapshot_reward', v_order.snapshot_reward,
      'snapshot_threshold', v_order.snapshot_threshold,
      'snapshot_telephone', v_order.snapshot_telephone,
      'design_id', v_order.design_id,
      'design_title_snapshot', v_order.design_title_snapshot,
      'design_storage_path', case when v_has_design then v_design.storage_path else null end,
      'design_mime_type', case when v_has_design then v_design.mime_type else null end,
      'status', v_order.status,
      'batch_id', v_order.batch_id,
      'notified_at', v_order.notified_at,
      'notify_error', v_order.notify_error,
      'created_at', v_order.created_at,
      'updated_at', v_order.updated_at
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Update list_cafe_orders, admin_get_order, and admin_overview with designs.
-- ---------------------------------------------------------------------------
create or replace function public.list_cafe_orders(p_cafe_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with rows as (
    select o.id,
           o.pack_theme,
           o.pack_format,
           o.quantity,
           o.notes,
           o.snapshot_cafe_name,
           o.snapshot_reward,
           o.snapshot_threshold,
           o.design_id,
           o.design_title_snapshot,
           d.storage_path as design_storage_path,
           d.mime_type as design_mime_type,
           o.status,
           o.batch_id,
           o.created_at,
           o.updated_at
      from public.pack_orders o
      left join public.designs d on d.id = o.design_id
     where o.cafe_id = p_cafe_id
     order by o.created_at desc
     limit 10
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'pack_theme', pack_theme,
        'pack_format', pack_format,
        'quantity', quantity,
        'notes', notes,
        'snapshot_cafe_name', snapshot_cafe_name,
        'snapshot_reward', snapshot_reward,
        'snapshot_threshold', snapshot_threshold,
        'design_id', design_id,
        'design_title_snapshot', design_title_snapshot,
        'design_storage_path', design_storage_path,
        'design_mime_type', design_mime_type,
        'status', status,
        'batch_id', batch_id,
        'created_at', created_at,
        'updated_at', updated_at
      )
    ),
    '[]'::jsonb
  )
  from rows;
$$;

create or replace function public.admin_get_order(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'status', 'ok',
        'order', jsonb_build_object(
          'id', o.id,
          'cafe_id', o.cafe_id,
          'cafe_actif', cf.actif,
          'pack_theme', o.pack_theme,
          'pack_format', o.pack_format,
          'quantity', o.quantity,
          'notes', o.notes,
          'snapshot_cafe_name', o.snapshot_cafe_name,
          'snapshot_reward', o.snapshot_reward,
          'snapshot_threshold', o.snapshot_threshold,
          'snapshot_telephone', coalesce(o.snapshot_telephone, cf.telephone),
          'design_id', o.design_id,
          'design_title_snapshot', o.design_title_snapshot,
          'design_storage_path', d.storage_path,
          'design_mime_type', d.mime_type,
          'status', o.status,
          'batch_id', o.batch_id,
          'notified_at', o.notified_at,
          'notify_error', o.notify_error,
          'created_at', o.created_at,
          'updated_at', o.updated_at
        )
      )
        from public.pack_orders o
        join public.cafes cf on cf.id = o.cafe_id
        left join public.designs d on d.id = o.design_id
       where o.id = p_order_id
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

create or replace function public.admin_overview()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with
  cafe_stamps as (
    select c.cafe_id, count(*)::integer as n
      from stamps st
      join customers c on c.id = st.customer_id
     group by c.cafe_id
  ),
  cafe_rewards as (
    select c.cafe_id, count(*)::integer as n
      from rewards rw
      join customers c on c.id = rw.customer_id
     group by c.cafe_id
  ),
  cafe_tokens as (
    select t.cafe_id,
           count(*) filter (where t.used_at is null)::integer as unused_n,
           count(*) filter (where t.used_at is not null)::integer as used_n
      from tokens t
     group by t.cafe_id
  ),
  cafe_rows as (
    select cf.id,
           cf.nom,
           cf.logo_url,
           cf.recompense_label,
           cf.seuil_tampons,
           cf.actif,
           cf.telephone,
           coalesce(cs.n, 0) as stamps_count,
           coalesce(cr.n, 0) as rewards_count,
           coalesce(ct.unused_n, 0) as unused_tokens_count,
           coalesce(ct.used_n, 0) as used_tokens_count
      from cafes cf
      left join cafe_stamps cs on cs.cafe_id = cf.id
      left join cafe_rewards cr on cr.cafe_id = cf.id
      left join cafe_tokens ct on ct.cafe_id = cf.id
     order by cf.actif desc, lower(cf.nom) asc, cf.id asc
  ),
  batch_rows as (
    select t.batch_id,
           t.cafe_id,
           cf.nom as cafe_nom,
           count(*)::integer as total_tokens,
           count(*) filter (where t.used_at is not null)::integer as used_tokens,
           count(*) filter (where t.used_at is null)::integer as unused_tokens,
           max(t.used_at) as last_used_at
      from tokens t
      join cafes cf on cf.id = t.cafe_id
     where t.batch_id is not null
     group by t.batch_id, t.cafe_id, cf.nom
     order by (count(*) filter (where t.used_at is null) > 0) desc,
              max(t.used_at) desc nulls last,
              t.batch_id desc
     limit 50
  ),
  order_rows as (
    select o.id,
           o.cafe_id,
           o.pack_theme,
           o.pack_format,
           o.quantity,
           o.notes,
           o.snapshot_cafe_name,
           o.snapshot_reward,
           o.snapshot_threshold,
           coalesce(o.snapshot_telephone, cf.telephone) as snapshot_telephone,
           o.design_id,
           o.design_title_snapshot,
           d.storage_path as design_storage_path,
           d.mime_type as design_mime_type,
           o.status,
           o.batch_id,
           o.notified_at,
           o.notify_error,
           o.created_at,
           o.updated_at
      from pack_orders o
      join cafes cf on cf.id = o.cafe_id
      left join designs d on d.id = o.design_id
     order by (o.status in ('pending', 'in_progress')) desc,
              o.created_at desc
     limit 50
  ),
  design_rows as (
    select id, title, theme, format, storage_path, mime_type, active, created_at
      from designs
     order by active desc, created_at desc
     limit 100
  )
  select jsonb_build_object(
    'cafes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'nom', nom,
          'logo_url', logo_url,
          'recompense_label', recompense_label,
          'seuil_tampons', seuil_tampons,
          'actif', actif,
          'telephone', telephone,
          'stamps_count', stamps_count,
          'rewards_count', rewards_count,
          'unused_tokens_count', unused_tokens_count,
          'used_tokens_count', used_tokens_count
        )
      )
      from cafe_rows
    ), '[]'::jsonb),
    'batches', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'batch_id', batch_id,
          'cafe_id', cafe_id,
          'cafe_nom', cafe_nom,
          'total_tokens', total_tokens,
          'used_tokens', used_tokens,
          'unused_tokens', unused_tokens,
          'last_used_at', last_used_at
        )
      )
      from batch_rows
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'cafe_id', cafe_id,
          'pack_theme', pack_theme,
          'pack_format', pack_format,
          'quantity', quantity,
          'notes', notes,
          'snapshot_cafe_name', snapshot_cafe_name,
          'snapshot_reward', snapshot_reward,
          'snapshot_threshold', snapshot_threshold,
          'snapshot_telephone', snapshot_telephone,
          'design_id', design_id,
          'design_title_snapshot', design_title_snapshot,
          'design_storage_path', design_storage_path,
          'design_mime_type', design_mime_type,
          'status', status,
          'batch_id', batch_id,
          'notified_at', notified_at,
          'notify_error', notify_error,
          'created_at', created_at,
          'updated_at', updated_at
        )
      )
      from order_rows
    ), '[]'::jsonb),
    'designs', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'title', title,
          'theme', theme,
          'format', format,
          'storage_path', storage_path,
          'mime_type', mime_type,
          'active', active,
          'created_at', created_at
        )
      )
      from design_rows
    ), '[]'::jsonb)
  );
$$;

-- Server only.
revoke all on function public.admin_create_design(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_toggle_design_active(uuid, boolean) from public, anon, authenticated;
revoke all on function public.list_active_designs() from public, anon, authenticated;
revoke all on function public.get_design_image_meta(uuid) from public, anon, authenticated;
revoke all on function public.create_pack_order(uuid, text, text, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.list_cafe_orders(uuid) from public, anon, authenticated;
revoke all on function public.admin_get_order(uuid) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_create_design(uuid, text, text, text, text, text) to service_role;
grant execute on function public.admin_toggle_design_active(uuid, boolean) to service_role;
grant execute on function public.list_active_designs() to service_role;
grant execute on function public.get_design_image_meta(uuid) to service_role;
grant execute on function public.create_pack_order(uuid, text, text, integer, text, uuid) to service_role;
grant execute on function public.list_cafe_orders(uuid) to service_role;
grant execute on function public.admin_get_order(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
