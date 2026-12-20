-- Self-service café owner onboarding via field invite QR code:
-- onboarding_invites table, cafes.onboarding_status lifecycle, SECURITY DEFINER
-- invite/registration/approval RPCs, 1-initial-order allowance for pending cafés,
-- and updated admin_overview / admin_get_order / admin_attach_batch_to_order.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. public.onboarding_invites (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.onboarding_invites (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique
               check (char_length(code) >= 16 and code ~ '^[A-Za-z0-9_-]+$'),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.onboarding_invites to service_role;
revoke all on public.onboarding_invites from public, anon, authenticated;
alter table public.onboarding_invites enable row level security;

-- Enforce at most one active invite code at a time.
create unique index if not exists onboarding_invites_single_active_idx
  on public.onboarding_invites (active)
  where active = true;

-- Seed an initial active URL-safe code (24 chars, 144 bits of entropy) when empty.
do $$
begin
  if not exists (select 1 from public.onboarding_invites) then
    insert into public.onboarding_invites (code, active)
    values (
      rtrim(translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_'), '='),
      true
    );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Evolve public.cafes with onboarding_status (existing cafés stay approved).
-- ---------------------------------------------------------------------------
alter table public.cafes
  add column if not exists onboarding_status text not null default 'approved';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cafes_onboarding_status_check') then
    alter table public.cafes add constraint cafes_onboarding_status_check
      check (onboarding_status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

create index if not exists cafes_onboarding_status_idx
  on public.cafes (onboarding_status)
  where onboarding_status = 'pending';

-- ---------------------------------------------------------------------------
-- 3. admin_get_active_invite: returns current active invite (or creates one).
-- ---------------------------------------------------------------------------
create or replace function public.admin_get_active_invite()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_row  public.onboarding_invites%rowtype;
  v_code text;
begin
  select * into v_row
    from public.onboarding_invites
   where active = true
   order by created_at desc
   limit 1;

  if not found then
    v_code := rtrim(translate(encode(gen_random_bytes(18), 'base64'), '+/', '-_'), '=');
    insert into public.onboarding_invites (code, active)
    values (v_code, true)
    returning * into v_row;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'id', v_row.id,
    'code', v_row.code,
    'created_at', v_row.created_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. admin_rotate_invite: deactivates old codes and activates p_new_code.
-- ---------------------------------------------------------------------------
create or replace function public.admin_rotate_invite(p_new_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := btrim(coalesce(p_new_code, ''));
  v_row  public.onboarding_invites%rowtype;
begin
  if char_length(v_code) not between 16 and 128 or v_code !~ '^[A-Za-z0-9_-]+$' then
    return jsonb_build_object('status', 'invalid', 'field', 'code');
  end if;

  if exists (select 1 from public.onboarding_invites where code = v_code) then
    return jsonb_build_object('status', 'already_exists');
  end if;

  update public.onboarding_invites
     set active = false
   where active = true;

  insert into public.onboarding_invites (code, active)
  values (v_code, true)
  returning * into v_row;

  return jsonb_build_object(
    'status', 'ok',
    'id', v_row.id,
    'code', v_row.code,
    'created_at', v_row.created_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. verify_onboarding_invite: checks whether an invite code is currently active.
-- ---------------------------------------------------------------------------
create or replace function public.verify_onboarding_invite(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_code  text := btrim(coalesce(p_code, ''));
  v_valid boolean := false;
begin
  if char_length(v_code) between 16 and 128 and v_code ~ '^[A-Za-z0-9_-]+$' then
    select exists (
      select 1
        from public.onboarding_invites
       where code = v_code
         and active = true
    ) into v_valid;
  end if;

  return jsonb_build_object('valid', v_valid);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. register_pending_cafe: validates invite + fields and creates a pending café.
--    Accepts either a 6-digit owner PIN (hashed via pgcrypto bcrypt) or a valid
--    bcrypt hash in p_owner_pin_hash. Stores a 6-digit daily PIN in pin_du_jour
--    to preserve cafes_pin_du_jour_format and redeem_reward() invariants.
-- ---------------------------------------------------------------------------
create or replace function public.register_pending_cafe(
  p_invite_code     text,
  p_name            text,
  p_whatsapp_phone  text,
  p_reward_label    text,
  p_stamp_threshold integer,
  p_owner_pin_hash  text,
  p_daily_pin_hash  text,
  p_logo_url        text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_invite      text := btrim(coalesce(p_invite_code, ''));
  v_nom         text := btrim(coalesce(p_name, ''));
  v_tel         text := btrim(coalesce(p_whatsapp_phone, ''));
  v_recompense  text := btrim(coalesce(p_reward_label, ''));
  v_logo        text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_owner_raw   text := btrim(coalesce(p_owner_pin_hash, ''));
  v_daily_raw   text := btrim(coalesce(p_daily_pin_hash, ''));
  v_owner_hash  text;
  v_daily_pin   text;
  v_id          uuid;
  v_slug        text;
begin
  if char_length(v_invite) not between 16 and 128
     or v_invite !~ '^[A-Za-z0-9_-]+$'
     or not exists (
       select 1
         from public.onboarding_invites
        where code = v_invite
          and active = true
     ) then
    return jsonb_build_object('status', 'invalid_invite');
  end if;

  if char_length(v_nom) not between 1 and 80 then
    return jsonb_build_object('status', 'invalid', 'field', 'name');
  end if;
  if v_tel !~ '^216[0-9]{8}$' then
    return jsonb_build_object('status', 'invalid', 'field', 'whatsapp_phone');
  end if;
  if char_length(v_recompense) not between 1 and 120 then
    return jsonb_build_object('status', 'invalid', 'field', 'reward_label');
  end if;
  if p_stamp_threshold is null or p_stamp_threshold not between 1 and 50 then
    return jsonb_build_object('status', 'invalid', 'field', 'stamp_threshold');
  end if;
  if v_logo is not null and (char_length(v_logo) > 500 or v_logo !~ '^https://[^[:space:]"<>]+$') then
    return jsonb_build_object('status', 'invalid', 'field', 'logo_url');
  end if;

  if v_owner_raw ~ '^[0-9]{6}$' then
    v_owner_hash := crypt(v_owner_raw, gen_salt('bf', 10));
  elsif v_owner_raw ~ '^\$2[abxy]\$[0-9]{2}\$.{53}$' then
    v_owner_hash := v_owner_raw;
  else
    return jsonb_build_object('status', 'invalid', 'field', 'owner_pin');
  end if;

  -- cafes.pin_du_jour must stay a 6-digit code so waiters can read it and
  -- redeem_reward() can verify it; fall back to CSPRNG random_pin6() if a
  -- caller supplies a hash string directly.
  if v_daily_raw ~ '^[0-9]{6}$' then
    v_daily_pin := v_daily_raw;
  elsif v_daily_raw ~ '^\$2[abxy]\$[0-9]{2}\$.{53}$' then
    v_daily_pin := public.random_pin6();
  else
    return jsonb_build_object('status', 'invalid', 'field', 'daily_pin');
  end if;

  insert into public.cafes (
    nom,
    logo_url,
    recompense_label,
    seuil_tampons,
    pin_du_jour,
    actif,
    onboarding_status,
    owner_pin_hash,
    telephone
  )
  values (
    v_nom,
    v_logo,
    v_recompense,
    p_stamp_threshold,
    v_daily_pin,
    false,
    'pending',
    v_owner_hash,
    v_tel
  )
  returning id into v_id;

  v_slug := coalesce(
    nullif(left(trim(both '-' from regexp_replace(lower(v_nom), '[^a-z0-9]+', '-', 'g')), 40), ''),
    'cafe'
  );

  return jsonb_build_object(
    'status', 'ok',
    'cafe_id', v_id,
    'slug', v_slug
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. admin_approve_cafe & admin_reject_cafe: operator validation actions.
-- ---------------------------------------------------------------------------
create or replace function public.admin_approve_cafe(p_cafe_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1 from public.cafes where id = p_cafe_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  update public.cafes
     set onboarding_status = 'approved',
         actif = true
   where id = p_cafe_id;

  return jsonb_build_object(
    'status', 'ok',
    'cafe_id', p_cafe_id,
    'onboarding_status', 'approved',
    'actif', true
  );
end;
$$;

create or replace function public.admin_reject_cafe(p_cafe_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_cancelled integer;
begin
  perform 1 from public.cafes where id = p_cafe_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  update public.cafes
     set onboarding_status = 'rejected',
         actif = false
   where id = p_cafe_id;

  update public.pack_orders
     set status = 'cancelled',
         updated_at = now()
   where cafe_id = p_cafe_id
     and status = 'pending';
  get diagnostics v_cancelled = row_count;

  return jsonb_build_object(
    'status', 'ok',
    'cafe_id', p_cafe_id,
    'onboarding_status', 'rejected',
    'actif', false,
    'cancelled_orders', v_cancelled
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Update create_pack_order: allow pending cafés at most 1 initial order.
-- ---------------------------------------------------------------------------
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

  if v_cafe.onboarding_status = 'rejected' then
    return jsonb_build_object('status', 'cafe_rejected');
  end if;
  if v_cafe.onboarding_status <> 'pending' and not v_cafe.actif then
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

  -- Pending onboarding cafés may submit at most 1 initial order until approved.
  if v_cafe.onboarding_status = 'pending' then
    select count(*)::integer into v_pending_count
      from public.pack_orders
     where cafe_id = p_cafe_id
       and status <> 'cancelled';
    if v_pending_count >= 1 then
      return jsonb_build_object('status', 'onboarding_order_limit');
    end if;
  else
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

    -- Guard 2: cap open pending orders per approved café at 2.
    select count(*)::integer into v_pending_count
      from public.pack_orders
     where cafe_id = p_cafe_id
       and status = 'pending';
    if v_pending_count >= 2 then
      return jsonb_build_object('status', 'too_many_pending');
    end if;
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
-- 9. Update admin_attach_batch_to_order: enforce approved + active café guard.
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
  v_cafe     cafes%rowtype;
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

  select * into v_cafe
    from public.cafes
   where id = v_order.cafe_id;
  if not found or v_cafe.onboarding_status <> 'approved' or not v_cafe.actif then
    return jsonb_build_object('status', 'cafe_not_approved');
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
-- 10. Update admin_get_order and admin_overview with onboarding_status & invite_code.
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
          'cafe_onboarding_status', cf.onboarding_status,
          'onboarding_status', cf.onboarding_status,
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
           cf.onboarding_status,
           cf.telephone,
           coalesce(cs.n, 0) as stamps_count,
           coalesce(cr.n, 0) as rewards_count,
           coalesce(ct.unused_n, 0) as unused_tokens_count,
           coalesce(ct.used_n, 0) as used_tokens_count
      from cafes cf
      left join cafe_stamps cs on cs.cafe_id = cf.id
      left join cafe_rewards cr on cr.cafe_id = cf.id
      left join cafe_tokens ct on ct.cafe_id = cf.id
     order by (cf.onboarding_status = 'pending') desc,
              cf.actif desc,
              lower(cf.nom) asc,
              cf.id asc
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
           cf.actif as cafe_actif,
           cf.onboarding_status as cafe_onboarding_status,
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
    'invite_code', (
      select code
        from public.onboarding_invites
       where active = true
       order by created_at desc
       limit 1
    ),
    'cafes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'nom', nom,
          'logo_url', logo_url,
          'recompense_label', recompense_label,
          'seuil_tampons', seuil_tampons,
          'actif', actif,
          'onboarding_status', onboarding_status,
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
          'cafe_actif', cafe_actif,
          'cafe_onboarding_status', cafe_onboarding_status,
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
revoke all on function public.admin_get_active_invite() from public, anon, authenticated;
revoke all on function public.admin_rotate_invite(text) from public, anon, authenticated;
revoke all on function public.verify_onboarding_invite(text) from public, anon, authenticated;
revoke all on function public.register_pending_cafe(text, text, text, text, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_approve_cafe(uuid) from public, anon, authenticated;
revoke all on function public.admin_reject_cafe(uuid) from public, anon, authenticated;
revoke all on function public.create_pack_order(uuid, text, text, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.admin_attach_batch_to_order(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_get_order(uuid) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_get_active_invite() to service_role;
grant execute on function public.admin_rotate_invite(text) to service_role;
grant execute on function public.verify_onboarding_invite(text) to service_role;
grant execute on function public.register_pending_cafe(text, text, text, text, integer, text, text, text) to service_role;
grant execute on function public.admin_approve_cafe(uuid) to service_role;
grant execute on function public.admin_reject_cafe(uuid) to service_role;
grant execute on function public.create_pack_order(uuid, text, text, integer, text, uuid) to service_role;
grant execute on function public.admin_attach_batch_to_order(uuid, uuid) to service_role;
grant execute on function public.admin_get_order(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
