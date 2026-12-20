-- Tranche 9: multi-café customer wallet (/mes-cartes), flexible owner auth
-- (6-digit PIN or 8-64 char password with >= 1 letter, keeping daily_pin
-- strictly 6 digits), owner secret rotation, and design catalog editing.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. A. Multi-café customer wallet: get_customer_cards(p_telephone text)
--    Matches the exact normalised Tunisian phone identity stored in the
--    HMAC-signed athar_tel cookie (+216XXXXXXXX). Returns active cafés where
--    the customer has at least 1 stamp or 1 redeemed reward.
-- ---------------------------------------------------------------------------
create or replace function public.get_customer_cards(p_telephone text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with
  customer_cafes as (
    select c.id as customer_id,
           cf.id as cafe_id,
           cf.nom as cafe_name,
           cf.logo_url,
           cf.recompense_label as reward_label,
           cf.seuil_tampons as stamp_threshold
      from public.customers c
      join public.cafes cf on cf.id = c.cafe_id
     where p_telephone is not null
       and p_telephone ~ '^\+216[2-9][0-9]{7}$'
       and c.telephone = p_telephone
       and cf.actif = true
  ),
  reward_agg as (
    select rw.customer_id,
           count(*)::integer as rewards_earned,
           max(rw.redeemed_at) as last_reward_at
      from public.rewards rw
      join customer_cafes cc on cc.customer_id = rw.customer_id
     group by rw.customer_id
  ),
  stamp_agg as (
    select st.customer_id,
           count(*)::integer as total_stamps,
           count(*) filter (
             where ra.last_reward_at is null or st.created_at > ra.last_reward_at
           )::integer as current_stamps,
           max(st.created_at) as last_stamp_at
      from public.stamps st
      join customer_cafes cc on cc.customer_id = st.customer_id
      left join reward_agg ra on ra.customer_id = st.customer_id
     group by st.customer_id
  ),
  last_tokens as (
    select distinct on (t.used_by)
           t.used_by as customer_id,
           t.token as last_token
      from public.tokens t
      join customer_cafes cc on cc.customer_id = t.used_by
     order by t.used_by, t.used_at desc nulls last
  ),
  cards as (
    select cc.cafe_id,
           cc.cafe_name,
           cc.logo_url,
           cc.reward_label,
           cc.stamp_threshold,
           coalesce(sa.current_stamps, 0) as current_stamps,
           coalesce(sa.total_stamps, 0) as total_stamps,
           coalesce(ra.rewards_earned, 0) as rewards_earned,
           (coalesce(sa.current_stamps, 0) >= cc.stamp_threshold) as reward_ready,
           coalesce(sa.last_stamp_at, ra.last_reward_at) as last_scan_at,
           lt.last_token
      from customer_cafes cc
      left join stamp_agg sa on sa.customer_id = cc.customer_id
      left join reward_agg ra on ra.customer_id = cc.customer_id
      left join last_tokens lt on lt.customer_id = cc.customer_id
     where coalesce(sa.total_stamps, 0) > 0
        or coalesce(ra.rewards_earned, 0) > 0
     order by (coalesce(sa.current_stamps, 0) >= cc.stamp_threshold) desc,
              coalesce(sa.last_stamp_at, ra.last_reward_at) desc nulls last,
              lower(cc.cafe_name) asc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'cafe_id', cafe_id,
        'cafe_name', cafe_name,
        'logo_url', logo_url,
        'reward_label', reward_label,
        'stamp_threshold', stamp_threshold,
        'current_stamps', current_stamps,
        'total_stamps', total_stamps,
        'rewards_earned', rewards_earned,
        'reward_ready', reward_ready,
        'last_scan_at', last_scan_at,
        'last_token', last_token
      )
    ),
    '[]'::jsonb
  )
  from cards;
$$;

-- ---------------------------------------------------------------------------
-- 2. B. Flexible owner secret rule:
--       Either exact 6 digits (^[0-9]{6}$)
--       OR 8..64 characters containing at least one ASCII letter ([A-Za-z])
--       and fitting within bcrypt's 72-byte limit.
--       daily_pin (cafes.pin_du_jour) stays strictly 6 digits everywhere.
-- ---------------------------------------------------------------------------
create or replace function public.is_valid_owner_secret(p_secret text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_secret is not null
     and octet_length(p_secret) <= 72
     and (
       p_secret ~ '^[0-9]{6}$'
       or (char_length(p_secret) between 8 and 64 and p_secret ~ '[A-Za-z]')
     );
$$;

-- Update set_owner_pin to accept either a 6-digit PIN or an 8-64 char password.
create or replace function public.set_owner_pin(p_cafe uuid, p_pin text)
returns void
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_secret text := btrim(coalesce(p_pin, ''));
begin
  if not public.is_valid_owner_secret(v_secret) then
    raise exception 'owner secret must be a 6-digit PIN or an 8-64 character password containing at least one letter';
  end if;
  update public.cafes
     set owner_pin_hash = crypt(v_secret, gen_salt('bf', 10)),
         owner_pin_echecs = 0,
         owner_pin_bloque_jusqua = null
   where id = p_cafe;
  if not found then
    raise exception 'unknown cafe %', p_cafe;
  end if;
end;
$$;

-- Ensure verify_owner_pin is SECURITY DEFINER and 100% compatible with both
-- legacy 6-digit PIN hashes and new 8-64 char password hashes.
create or replace function public.verify_owner_pin(p_cafe uuid, p_pin text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_max    constant integer := 5;
  v_cafe   cafes%rowtype;
  v_secret text := btrim(coalesce(p_pin, ''));
begin
  select * into v_cafe from public.cafes where id = p_cafe for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_cafe.owner_pin_hash is null then
    return jsonb_build_object('status', 'not_set');
  end if;
  if v_cafe.owner_pin_bloque_jusqua is not null and v_cafe.owner_pin_bloque_jusqua > now() then
    return jsonb_build_object('status', 'locked', 'until', v_cafe.owner_pin_bloque_jusqua);
  end if;

  if v_secret <> '' and crypt(v_secret, v_cafe.owner_pin_hash) = v_cafe.owner_pin_hash then
    update public.cafes
       set owner_pin_echecs = 0,
           owner_pin_bloque_jusqua = null
     where id = p_cafe;
    return jsonb_build_object('status', 'ok');
  end if;

  if v_cafe.owner_pin_echecs + 1 >= v_max then
    update public.cafes
       set owner_pin_echecs = 0,
           owner_pin_bloque_jusqua = now() + interval '15 minutes'
     where id = p_cafe;
    return jsonb_build_object('status', 'locked', 'until', now() + interval '15 minutes');
  end if;

  update public.cafes
     set owner_pin_echecs = v_cafe.owner_pin_echecs + 1
   where id = p_cafe;
  return jsonb_build_object('status', 'wrong_pin', 'remaining', v_max - (v_cafe.owner_pin_echecs + 1));
end;
$$;

-- Update admin_create_cafe: flexible owner secret, daily pin stays strictly 6 digits.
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
  v_owner      text := btrim(coalesce(p_owner_pin, ''));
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
  if not public.is_valid_owner_secret(v_owner) then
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
    crypt(v_owner, gen_salt('bf', 10)),
    v_tel
  )
  returning id into v_id;

  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;

-- Update register_pending_cafe: flexible owner secret, daily pin stays strictly 6 digits.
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

  if v_owner_raw ~ '^\$2[abxy]\$[0-9]{2}\$.{53}$' then
    v_owner_hash := v_owner_raw;
  elsif public.is_valid_owner_secret(v_owner_raw) then
    v_owner_hash := crypt(v_owner_raw, gen_salt('bf', 10));
  else
    return jsonb_build_object('status', 'invalid', 'field', 'owner_pin');
  end if;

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

-- Allow an authenticated café owner to switch between a 6-digit PIN and a
-- password (or rotate either) after verifying their current secret.
create or replace function public.update_owner_secret(
  p_cafe_id        uuid,
  p_current_secret text,
  p_new_secret     text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_max     constant integer := 5;
  v_cafe    cafes%rowtype;
  v_current text := btrim(coalesce(p_current_secret, ''));
  v_new     text := btrim(coalesce(p_new_secret, ''));
begin
  select * into v_cafe from public.cafes where id = p_cafe_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_cafe.onboarding_status = 'rejected' then
    return jsonb_build_object('status', 'cafe_rejected');
  end if;
  if v_cafe.owner_pin_hash is null then
    return jsonb_build_object('status', 'not_set');
  end if;
  if v_cafe.owner_pin_bloque_jusqua is not null and v_cafe.owner_pin_bloque_jusqua > now() then
    return jsonb_build_object('status', 'locked', 'until', v_cafe.owner_pin_bloque_jusqua);
  end if;

  if not public.is_valid_owner_secret(v_new) then
    return jsonb_build_object('status', 'invalid', 'field', 'new_secret');
  end if;

  if v_current = '' or crypt(v_current, v_cafe.owner_pin_hash) <> v_cafe.owner_pin_hash then
    if v_cafe.owner_pin_echecs + 1 >= v_max then
      update public.cafes
         set owner_pin_echecs = 0,
             owner_pin_bloque_jusqua = now() + interval '15 minutes'
       where id = p_cafe_id;
      return jsonb_build_object('status', 'locked', 'until', now() + interval '15 minutes');
    end if;

    update public.cafes
       set owner_pin_echecs = v_cafe.owner_pin_echecs + 1
     where id = p_cafe_id;
    return jsonb_build_object('status', 'wrong_secret', 'remaining', v_max - (v_cafe.owner_pin_echecs + 1));
  end if;

  update public.cafes
     set owner_pin_hash = crypt(v_new, gen_salt('bf', 10)),
         owner_pin_echecs = 0,
         owner_pin_bloque_jusqua = null
   where id = p_cafe_id;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. C. Catalog design editing: admin_update_design
--       Updates title/theme/format on public.designs without mutating past
--       immutable design_title_snapshot values on existing pack_orders.
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_design(
  p_design_id uuid,
  p_title     text,
  p_theme     text,
  p_format    text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_title  text := btrim(coalesce(p_title, ''));
  v_theme  text := btrim(coalesce(p_theme, ''));
  v_format text := btrim(coalesce(p_format, ''));
  v_row    public.designs%rowtype;
begin
  if char_length(v_title) not between 2 and 80 then
    return jsonb_build_object('status', 'invalid', 'field', 'title');
  end if;
  if v_theme not in ('cafe_chill', 'mandala', 'enfants', 'mixte') then
    return jsonb_build_object('status', 'invalid', 'field', 'theme');
  end if;
  if v_format not in ('A4', 'A5', 'A3') then
    return jsonb_build_object('status', 'invalid', 'field', 'format');
  end if;

  update public.designs
     set title = v_title,
         theme = v_theme,
         format = v_format
   where id = p_design_id
  returning * into v_row;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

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

-- Server only.
revoke all on function public.get_customer_cards(text) from public, anon, authenticated;
revoke all on function public.is_valid_owner_secret(text) from public, anon, authenticated;
revoke all on function public.set_owner_pin(uuid, text) from public, anon, authenticated;
revoke all on function public.verify_owner_pin(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_create_cafe(text, text, integer, text, text, text, text) from public, anon, authenticated;
revoke all on function public.register_pending_cafe(text, text, text, text, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.update_owner_secret(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_update_design(uuid, text, text, text) from public, anon, authenticated;

grant execute on function public.get_customer_cards(text) to service_role;
grant execute on function public.is_valid_owner_secret(text) to service_role;
grant execute on function public.set_owner_pin(uuid, text) to service_role;
grant execute on function public.verify_owner_pin(uuid, text) to service_role;
grant execute on function public.admin_create_cafe(text, text, integer, text, text, text, text) to service_role;
grant execute on function public.register_pending_cafe(text, text, text, text, integer, text, text, text) to service_role;
grant execute on function public.update_owner_secret(uuid, text, text) to service_role;
grant execute on function public.admin_update_design(uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';
