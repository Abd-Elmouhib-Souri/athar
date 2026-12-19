-- Pack orders workflow: café WhatsApp phone, immutable order snapshots,
-- Telegram notification tracking, strict cross-tenant batch attachment,
-- and safe batch revocation rollback.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Optional WhatsApp phone on cafes (normalised as 216XXXXXXXX).
-- ---------------------------------------------------------------------------
alter table public.cafes
  add column if not exists telephone text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cafes_telephone_format') then
    alter table public.cafes add constraint cafes_telephone_format
      check (telephone is null or telephone ~ '^216[0-9]{8}$');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. pack_orders table (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.pack_orders (
  id                 uuid primary key default gen_random_uuid(),
  cafe_id            uuid not null references public.cafes(id) on delete restrict,
  pack_theme         text not null check (pack_theme in ('cafe_chill', 'mandala', 'enfants', 'mixte')),
  pack_format        text not null default 'A4' check (pack_format in ('A5', 'A4', 'A3')),
  quantity           integer not null check (quantity in (50, 100, 250, 500)),
  notes              text check (notes is null or char_length(notes) <= 300),
  snapshot_cafe_name text not null,
  snapshot_reward    text not null,
  snapshot_threshold integer not null,
  snapshot_telephone text,
  status             text not null default 'pending'
                       check (status in ('pending', 'in_progress', 'ready', 'delivered', 'cancelled')),
  batch_id           uuid,
  notified_at        timestamptz,
  notify_error       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

grant select, insert, update, delete on public.pack_orders to service_role;
revoke all on public.pack_orders from anon, authenticated;
alter table public.pack_orders enable row level security;

create index if not exists pack_orders_cafe_created_idx
  on public.pack_orders (cafe_id, created_at desc);

create index if not exists pack_orders_status_created_idx
  on public.pack_orders (status, created_at desc);

create index if not exists pack_orders_batch_id_idx
  on public.pack_orders (batch_id)
  where batch_id is not null;

-- ---------------------------------------------------------------------------
-- 3. admin_create_cafe: add optional p_telephone parameter without leaving
--    an ambiguous 6-arg overload for PostgREST.
-- ---------------------------------------------------------------------------
drop function if exists public.admin_create_cafe(text, text, integer, text, text, text);

create or replace function public.admin_create_cafe(
  p_nom              text,
  p_recompense_label text,
  p_seuil_tampons    integer,
  p_pin_du_jour      text,
  p_owner_pin        text,
  p_logo_url         text default null,
  p_telephone        text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_nom        text := btrim(coalesce(p_nom, ''));
  v_recompense text := btrim(coalesce(p_recompense_label, ''));
  v_logo       text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_tel        text := nullif(btrim(coalesce(p_telephone, '')), '');
  v_id         uuid;
begin
  if char_length(v_nom) not between 1 and 80 then
    return jsonb_build_object('status', 'invalid', 'field', 'nom');
  end if;
  if char_length(v_recompense) not between 1 and 120 then
    return jsonb_build_object('status', 'invalid', 'field', 'recompense_label');
  end if;
  if p_seuil_tampons is null or p_seuil_tampons not between 1 and 50 then
    return jsonb_build_object('status', 'invalid', 'field', 'seuil_tampons');
  end if;
  if p_pin_du_jour is null or p_pin_du_jour !~ '^[0-9]{6}$' then
    return jsonb_build_object('status', 'invalid', 'field', 'pin_du_jour');
  end if;
  if p_owner_pin is null or p_owner_pin !~ '^[0-9]{6}$' then
    return jsonb_build_object('status', 'invalid', 'field', 'owner_pin');
  end if;
  if v_logo is not null and (char_length(v_logo) > 500 or v_logo !~ '^https://[^[:space:]"<>]+$') then
    return jsonb_build_object('status', 'invalid', 'field', 'logo_url');
  end if;
  if v_tel is not null and v_tel !~ '^216[0-9]{8}$' then
    return jsonb_build_object('status', 'invalid', 'field', 'telephone');
  end if;

  insert into public.cafes (
    nom,
    logo_url,
    recompense_label,
    seuil_tampons,
    pin_du_jour,
    actif,
    owner_pin_hash,
    telephone
  )
  values (
    v_nom,
    v_logo,
    v_recompense,
    p_seuil_tampons,
    p_pin_du_jour,
    true,
    crypt(p_owner_pin, gen_salt('bf', 10)),
    v_tel
  )
  returning id into v_id;

  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. update_cafe_settings: owner settings update including WhatsApp phone.
-- ---------------------------------------------------------------------------
create or replace function public.update_cafe_settings(
  p_cafe_id          uuid,
  p_nom              text,
  p_logo_url         text,
  p_recompense_label text,
  p_seuil_tampons    integer,
  p_telephone        text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_nom        text := btrim(coalesce(p_nom, ''));
  v_recompense text := btrim(coalesce(p_recompense_label, ''));
  v_logo       text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_tel        text := nullif(btrim(coalesce(p_telephone, '')), '');
begin
  if char_length(v_nom) not between 1 and 80 then
    return jsonb_build_object('status', 'invalid', 'field', 'nom');
  end if;
  if char_length(v_recompense) not between 1 and 120 then
    return jsonb_build_object('status', 'invalid', 'field', 'recompense_label');
  end if;
  if p_seuil_tampons is null or p_seuil_tampons not between 1 and 50 then
    return jsonb_build_object('status', 'invalid', 'field', 'seuil_tampons');
  end if;
  if v_logo is not null and (char_length(v_logo) > 500 or v_logo !~ '^https://[^[:space:]"<>]+$') then
    return jsonb_build_object('status', 'invalid', 'field', 'logo_url');
  end if;
  if v_tel is not null and v_tel !~ '^216[0-9]{8}$' then
    return jsonb_build_object('status', 'invalid', 'field', 'telephone');
  end if;

  update public.cafes
     set nom              = v_nom,
         logo_url         = v_logo,
         recompense_label = v_recompense,
         seuil_tampons    = p_seuil_tampons,
         telephone        = v_tel
   where id = p_cafe_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. create_pack_order: DB-first order creation with anti-spam guards and
--    immutable print snapshot copied from cafes.
-- ---------------------------------------------------------------------------
create or replace function public.create_pack_order(
  p_cafe_id  uuid,
  p_theme    text,
  p_format   text,
  p_quantity integer,
  p_notes    text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_cafe          cafes%rowtype;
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

  if p_theme is null or p_theme not in ('cafe_chill', 'mandala', 'enfants', 'mixte') then
    return jsonb_build_object('status', 'invalid', 'field', 'pack_theme');
  end if;
  if p_format is null or p_format not in ('A5', 'A4', 'A3') then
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
       and pack_theme = p_theme
       and pack_format = p_format
       and quantity = p_quantity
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
    snapshot_telephone
  )
  values (
    v_cafe.id,
    p_theme,
    p_format,
    p_quantity,
    v_notes,
    v_cafe.nom,
    v_cafe.recompense_label,
    v_cafe.seuil_tampons,
    v_cafe.telephone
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
-- 6. mark_order_notified: records Telegram delivery success or failure.
-- ---------------------------------------------------------------------------
create or replace function public.mark_order_notified(
  p_order_id uuid,
  p_success  boolean,
  p_error    text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(p_success, false) then
    update public.pack_orders
       set notified_at = now(),
           notify_error = null,
           updated_at = now()
     where id = p_order_id;
  else
    update public.pack_orders
       set notify_error = left(coalesce(nullif(btrim(p_error), ''), 'notify_failed'), 200),
           updated_at = now()
     where id = p_order_id;
  end if;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. list_cafe_orders: 10 most recent orders for the owner's dashboard.
-- ---------------------------------------------------------------------------
create or replace function public.list_cafe_orders(p_cafe_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with rows as (
    select id,
           pack_theme,
           pack_format,
           quantity,
           notes,
           snapshot_cafe_name,
           snapshot_reward,
           snapshot_threshold,
           status,
           batch_id,
           created_at,
           updated_at
      from public.pack_orders
     where cafe_id = p_cafe_id
     order by created_at desc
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

-- ---------------------------------------------------------------------------
-- 8. admin_get_order: fetches one order (used by /admin and qr/generate_batch.py).
-- ---------------------------------------------------------------------------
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
       where o.id = p_order_id
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

-- ---------------------------------------------------------------------------
-- 9. admin_update_order_status: enforces valid order lifecycle transitions.
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_status   text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_current text;
  v_allowed boolean := false;
begin
  if p_status is null or p_status not in ('pending', 'in_progress', 'ready', 'delivered', 'cancelled') then
    return jsonb_build_object('status', 'invalid');
  end if;

  select status into v_current
    from public.pack_orders
   where id = p_order_id
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_current = 'pending' and p_status in ('in_progress', 'ready', 'cancelled') then
    v_allowed := true;
  elsif v_current = 'in_progress' and p_status in ('ready', 'cancelled') then
    v_allowed := true;
  elsif v_current = 'ready' and p_status in ('delivered', 'in_progress', 'cancelled') then
    v_allowed := true;
  end if;

  if not v_allowed then
    return jsonb_build_object(
      'status', 'invalid_transition',
      'from', v_current,
      'to', p_status
    );
  end if;

  update public.pack_orders
     set status = p_status,
         updated_at = now()
   where id = p_order_id;

  return jsonb_build_object('status', 'ok', 'order_status', p_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. admin_attach_batch_to_order: strict cross-tenant verification ensuring
--     every token in p_batch_id belongs to the order's café before marking ready.
-- ---------------------------------------------------------------------------
create or replace function public.admin_attach_batch_to_order(
  p_order_id uuid,
  p_batch_id uuid
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_order    pack_orders%rowtype;
  v_total    integer;
  v_matching integer;
begin
  select * into v_order
    from public.pack_orders
   where id = p_order_id
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_order.batch_id is not null then
    return jsonb_build_object('status', 'already_attached', 'batch_id', v_order.batch_id);
  end if;
  if v_order.status not in ('pending', 'in_progress') then
    return jsonb_build_object('status', 'invalid_status', 'order_status', v_order.status);
  end if;

  select count(*)::integer,
         count(*) filter (where cafe_id = v_order.cafe_id)::integer
    into v_total, v_matching
    from public.tokens
   where batch_id = p_batch_id;

  if v_total = 0 then
    return jsonb_build_object('status', 'batch_not_found');
  end if;
  if v_matching <> v_total then
    return jsonb_build_object('status', 'cross_tenant_mismatch');
  end if;

  if exists (
    select 1 from public.pack_orders
     where batch_id = p_batch_id
       and id <> p_order_id
  ) then
    return jsonb_build_object('status', 'batch_already_used');
  end if;

  update public.pack_orders
     set batch_id = p_batch_id,
         status = 'ready',
         updated_at = now()
   where id = p_order_id;

  return jsonb_build_object(
    'status', 'ok',
    'order_id', p_order_id,
    'batch_id', p_batch_id,
    'order_status', 'ready'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. admin_revoke_batch: deletes unused tokens and detaches batch_id on
--     pack_orders (reverting ready -> in_progress) when no used token remains.
-- ---------------------------------------------------------------------------
create or replace function public.admin_revoke_batch(
  p_batch_id uuid
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer;
  v_kept    integer;
begin
  if not exists (select 1 from public.tokens where batch_id = p_batch_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  delete from public.tokens
   where batch_id = p_batch_id
     and used_at is null;
  get diagnostics v_deleted = row_count;

  select count(*)::integer into v_kept
    from public.tokens
   where batch_id = p_batch_id;

  if v_kept = 0 and v_deleted > 0 then
    update public.pack_orders
       set batch_id = null,
           status = case when status = 'ready' then 'in_progress' else status end,
           updated_at = now()
     where batch_id = p_batch_id;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'deleted', v_deleted,
    'kept_used', v_kept
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. admin_overview: extend with cafes[].telephone and prioritised orders.
-- ---------------------------------------------------------------------------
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
           o.status,
           o.batch_id,
           o.notified_at,
           o.notify_error,
           o.created_at,
           o.updated_at
      from pack_orders o
      join cafes cf on cf.id = o.cafe_id
     order by (o.status in ('pending', 'in_progress')) desc,
              o.created_at desc
     limit 50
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
          'status', status,
          'batch_id', batch_id,
          'notified_at', notified_at,
          'notify_error', notify_error,
          'created_at', created_at,
          'updated_at', updated_at
        )
      )
      from order_rows
    ), '[]'::jsonb)
  );
$$;

-- Server only.
revoke all on function public.admin_create_cafe(text, text, integer, text, text, text, text) from public, anon, authenticated;
revoke all on function public.update_cafe_settings(uuid, text, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.create_pack_order(uuid, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.mark_order_notified(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.list_cafe_orders(uuid) from public, anon, authenticated;
revoke all on function public.admin_get_order(uuid) from public, anon, authenticated;
revoke all on function public.admin_update_order_status(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_attach_batch_to_order(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_revoke_batch(uuid) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_create_cafe(text, text, integer, text, text, text, text) to service_role;
grant execute on function public.update_cafe_settings(uuid, text, text, text, integer, text) to service_role;
grant execute on function public.create_pack_order(uuid, text, text, integer, text) to service_role;
grant execute on function public.mark_order_notified(uuid, boolean, text) to service_role;
grant execute on function public.list_cafe_orders(uuid) to service_role;
grant execute on function public.admin_get_order(uuid) to service_role;
grant execute on function public.admin_update_order_status(uuid, text) to service_role;
grant execute on function public.admin_attach_batch_to_order(uuid, uuid) to service_role;
grant execute on function public.admin_revoke_batch(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
