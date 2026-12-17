-- Enhancement: PIN-protected café dashboard and settings.
-- Run once in the Supabase SQL editor. Idempotent.
-- CORE functions (scan_token, redeem_reward) are not modified.

-- bcrypt hashing for the owner PIN (Supabase installs it in "extensions").
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Owner PIN, distinct from pin_du_jour.
-- pin_du_jour is known by every waiter and typed on customers' phones, so
-- it must never open the dashboard. The owner PIN is stored hashed only.
-- ---------------------------------------------------------------------------
alter table public.cafes
  add column if not exists owner_pin_hash          text,
  add column if not exists owner_pin_echecs        integer not null default 0,
  add column if not exists owner_pin_bloque_jusqua timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Guard rails for the settings the owner can now edit.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cafes_nom_len') then
    alter table public.cafes add constraint cafes_nom_len
      check (char_length(btrim(nom)) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cafes_recompense_len') then
    alter table public.cafes add constraint cafes_recompense_len
      check (char_length(btrim(recompense_label)) between 1 and 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cafes_seuil_range') then
    alter table public.cafes add constraint cafes_seuil_range
      check (seuil_tampons between 1 and 50);
  end if;
  -- Logos are rendered on customers' phones: https only.
  if not exists (select 1 from pg_constraint where conname = 'cafes_logo_https') then
    alter table public.cafes add constraint cafes_logo_https
      check (logo_url is null or logo_url ~ '^https://[^[:space:]"<>]+$');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. set_owner_pin: run by the operator to (re)set a café's owner PIN.
--    select public.set_owner_pin('<cafe uuid>', '<6-12 digits>');
-- ---------------------------------------------------------------------------
create or replace function public.set_owner_pin(p_cafe uuid, p_pin text)
returns void
language plpgsql
volatile
set search_path = public, extensions, pg_temp
as $$
begin
  if p_pin is null or p_pin !~ '^[0-9]{6,12}$' then
    raise exception 'owner PIN must be 6 to 12 digits';
  end if;
  update cafes
     set owner_pin_hash = crypt(p_pin, gen_salt('bf', 10)),
         owner_pin_echecs = 0,
         owner_pin_bloque_jusqua = null
   where id = p_cafe;
  if not found then
    raise exception 'unknown cafe %', p_cafe;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. verify_owner_pin: login check with brute-force lockout.
-- 5 wrong PINs lock the dashboard for 15 minutes.
-- Returns {"status": ok | wrong_pin | locked | not_set | not_found}.
-- ---------------------------------------------------------------------------
create or replace function public.verify_owner_pin(p_cafe uuid, p_pin text)
returns jsonb
language plpgsql
volatile
set search_path = public, extensions, pg_temp
as $$
declare
  v_max  constant integer := 5;
  v_cafe cafes%rowtype;
begin
  -- Row lock: concurrent guesses are counted one after the other.
  select * into v_cafe from cafes where id = p_cafe for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_cafe.owner_pin_hash is null then
    return jsonb_build_object('status', 'not_set');
  end if;
  if v_cafe.owner_pin_bloque_jusqua is not null and v_cafe.owner_pin_bloque_jusqua > now() then
    return jsonb_build_object('status', 'locked', 'until', v_cafe.owner_pin_bloque_jusqua);
  end if;

  -- bcrypt comparison: crypt() re-hashes with the stored salt.
  if p_pin is not null and crypt(p_pin, v_cafe.owner_pin_hash) = v_cafe.owner_pin_hash then
    update cafes set owner_pin_echecs = 0, owner_pin_bloque_jusqua = null where id = p_cafe;
    return jsonb_build_object('status', 'ok');
  end if;

  -- Wrong PIN: count it, lock after the 5th, then start counting again.
  if v_cafe.owner_pin_echecs + 1 >= v_max then
    update cafes
       set owner_pin_echecs = 0, owner_pin_bloque_jusqua = now() + interval '15 minutes'
     where id = p_cafe;
    return jsonb_build_object('status', 'locked', 'until', now() + interval '15 minutes');
  end if;
  update cafes set owner_pin_echecs = v_cafe.owner_pin_echecs + 1 where id = p_cafe;
  return jsonb_build_object('status', 'wrong_pin', 'remaining', v_max - (v_cafe.owner_pin_echecs + 1));
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. cafe_stats: read-only analytics, all in the café's local time.
-- "Scan" = a granted stamp (refused re-scans write nothing to count).
-- ---------------------------------------------------------------------------
create or replace function public.cafe_stats(p_cafe uuid)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with
  -- Every stamp of this café with its local timestamp.
  s as (
    select st.customer_id, (st.created_at at time zone 'Africa/Tunis') as local_ts
      from stamps st
      join customers c on c.id = st.customer_id
     where c.cafe_id = p_cafe
  ),
  today as (select (now() at time zone 'Africa/Tunis')::date as d),
  -- Last 14 days, zero-filled so quiet days still show.
  days as (
    select g::date as d
      from today, generate_series(today.d - 13, today.d, interval '1 day') as g
  ),
  per_day as (
    select days.d, count(s.customer_id) as n
      from days left join s on s.local_ts::date = days.d
     group by days.d
  ),
  -- Peak hours over the last 30 days, 0h-23h, zero-filled.
  per_hour as (
    select h, count(s.customer_id) as n
      from generate_series(0, 23) as h
      left join s on extract(hour from s.local_ts) = h
                 and s.local_ts::date > (select d from today) - 30
     group by h
  ),
  -- Returning customer = stamped on at least 2 different days.
  visits as (
    select customer_id, count(distinct local_ts::date) as jours from s group by customer_id
  ),
  r as (
    select rw.redeemed_at
      from rewards rw join customers c on c.id = rw.customer_id
     where c.cafe_id = p_cafe
  )
  select jsonb_build_object(
    'scans_aujourdhui', (select count(*) from s, today where s.local_ts::date = today.d),
    'scans_par_jour',   (select jsonb_agg(jsonb_build_object('jour', d, 'n', n) order by d) from per_day),
    'heures_pointe',    (select jsonb_agg(jsonb_build_object('heure', h, 'n', n) order by h) from per_hour),
    'clients_total',    (select count(*) from customers where cafe_id = p_cafe),
    'clients_fideles',  (select count(*) from visits where jours >= 2),
    'recompenses_total',(select count(*) from r),
    'recompenses_30j',  (select count(*) from r where redeemed_at > now() - interval '30 days')
  );
$$;

-- Server only.
revoke all on function public.set_owner_pin(uuid, text)    from public, anon, authenticated;
revoke all on function public.verify_owner_pin(uuid, text) from public, anon, authenticated;
revoke all on function public.cafe_stats(uuid)             from public, anon, authenticated;
grant execute on function public.set_owner_pin(uuid, text)    to service_role;
grant execute on function public.verify_owner_pin(uuid, text) to service_role;
grant execute on function public.cafe_stats(uuid)             to service_role;

notify pgrst, 'reload schema';
