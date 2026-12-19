-- Internal /admin panel: server-only transactional RPCs for café management,
-- aggregated QR batch overview, and safe unused-token batch revocation.
-- Idempotent migration; safe to verify inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. admin_overview: read-only summary of all cafés and recent QR batches.
--    Aggregates inside PostgreSQL so raw tokens and PIN hashes never leave DB.
-- ---------------------------------------------------------------------------
create or replace function public.admin_overview()
returns jsonb
language sql
stable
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
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. admin_create_cafe: creates a pilot café and bcrypt-hashes its owner PIN
--    in a single transaction so a café never exists without an owner PIN hash.
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_cafe(
  p_nom              text,
  p_recompense_label text,
  p_seuil_tampons    integer,
  p_pin_du_jour      text,
  p_owner_pin        text,
  p_logo_url         text default null
) returns jsonb
language plpgsql
volatile
set search_path = public, extensions, pg_temp
as $$
declare
  v_nom        text := btrim(coalesce(p_nom, ''));
  v_recompense text := btrim(coalesce(p_recompense_label, ''));
  v_logo       text := nullif(btrim(coalesce(p_logo_url, '')), '');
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

  insert into public.cafes (
    nom,
    logo_url,
    recompense_label,
    seuil_tampons,
    pin_du_jour,
    actif,
    owner_pin_hash
  )
  values (
    v_nom,
    v_logo,
    v_recompense,
    p_seuil_tampons,
    p_pin_du_jour,
    true,
    crypt(p_owner_pin, gen_salt('bf', 10))
  )
  returning id into v_id;

  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. admin_set_cafe_active: enables or disables a café's loyalty programme.
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_cafe_active(
  p_cafe_id uuid,
  p_actif   boolean
) returns jsonb
language plpgsql
volatile
set search_path = public, pg_temp
as $$
begin
  if p_actif is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.cafes
     set actif = p_actif
   where id = p_cafe_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok', 'id', p_cafe_id, 'actif', p_actif);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. admin_revoke_batch: deletes ONLY unused tokens (used_at IS NULL) for one
--    batch_id. Scanned tokens are never modified or deleted.
-- ---------------------------------------------------------------------------
create or replace function public.admin_revoke_batch(
  p_batch_id uuid
) returns jsonb
language plpgsql
volatile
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

  return jsonb_build_object(
    'status', 'ok',
    'deleted', v_deleted,
    'kept_used', v_kept
  );
end;
$$;

-- Server only.
revoke all on function public.admin_overview() from public, anon, authenticated;
revoke all on function public.admin_create_cafe(text, text, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_set_cafe_active(uuid, boolean) from public, anon, authenticated;
revoke all on function public.admin_revoke_batch(uuid) from public, anon, authenticated;

grant execute on function public.admin_overview() to service_role;
grant execute on function public.admin_create_cafe(text, text, integer, text, text, text) to service_role;
grant execute on function public.admin_set_cafe_active(uuid, boolean) to service_role;
grant execute on function public.admin_revoke_batch(uuid) to service_role;

notify pgrst, 'reload schema';
