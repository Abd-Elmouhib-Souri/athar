-- Core security and integrity hardening.
-- Idempotent migration: safe to re-run and safe to validate inside BEGIN; ... ROLLBACK;.

-- ---------------------------------------------------------------------------
-- 1. Enforce max one stamp per customer per local day at the DB level.
--    Safe phased rollout: nullable column -> backfill -> default + NOT NULL
--    -> unique index. Timezone conversion is STABLE (not IMMUTABLE), so a
--    materialised date column is used instead of a functional expression index.
-- ---------------------------------------------------------------------------
alter table public.stamps
  add column if not exists stamp_day date;

update public.stamps
   set stamp_day = (created_at at time zone 'Africa/Tunis')::date
 where stamp_day is null;

alter table public.stamps
  alter column stamp_day set default ((now() at time zone 'Africa/Tunis')::date),
  alter column stamp_day set not null;

create unique index if not exists stamps_customer_stamp_day_key
  on public.stamps (customer_id, stamp_day);

-- ---------------------------------------------------------------------------
-- 2. Missing indexes on tokens for deletion and per-café lookups.
-- ---------------------------------------------------------------------------
-- Partial index avoids a sequential scan of tokens during delete_customer().
create index if not exists tokens_used_by_idx
  on public.tokens (used_by)
  where used_by is not null;

create index if not exists tokens_cafe_id_idx
  on public.tokens (cafe_id);

-- ---------------------------------------------------------------------------
-- 3. Missing CHECK constraints (idempotent).
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cafes_pin_du_jour_format') then
    alter table public.cafes add constraint cafes_pin_du_jour_format
      check (pin_du_jour is null or pin_du_jour ~ '^[0-9]{4,8}$');
  end if;

  if not exists (select 1 from pg_constraint where conname = 'cafes_owner_pin_echecs_nonneg') then
    alter table public.cafes add constraint cafes_owner_pin_echecs_nonneg
      check (owner_pin_echecs >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'cafes_logo_len') then
    alter table public.cafes add constraint cafes_logo_len
      check (logo_url is null or char_length(logo_url) <= 500);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'customers_pin_echecs_nonneg') then
    alter table public.customers add constraint customers_pin_echecs_nonneg
      check (pin_echecs >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'tokens_token_format') then
    alter table public.tokens add constraint tokens_token_format
      check (token ~ '^[A-Za-z0-9_-]{4,64}$');
  end if;

  -- delete_customer() clears used_by while keeping used_at; the inverse is invalid.
  if not exists (select 1 from pg_constraint where conname = 'tokens_used_consistency') then
    alter table public.tokens add constraint tokens_used_consistency
      check (used_by is null or used_at is not null);
  end if;

  -- Align new/updated phone rows with normalizeTunisianPhone() (starts with 2-9).
  -- Added NOT VALID so legacy test rows cannot block rollout.
  if not exists (select 1 from pg_constraint where conname = 'customers_telephone_tn_prefix') then
    alter table public.customers add constraint customers_telephone_tn_prefix
      check (telephone ~ '^\+216[2-9][0-9]{7}$') not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. scan_token: populate stamp_day and catch unique_violation cleanly so a
--    concurrent daily limit clash returns daily_limit (HTTP 429) without
--    consuming the token and never surfaces as HTTP 500.
-- ---------------------------------------------------------------------------
create or replace function public.scan_token(
  p_token     text,
  p_telephone text,
  p_consent   boolean
) returns jsonb
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_token      tokens%rowtype;
  v_cafe       cafes%rowtype;
  v_customer   customers%rowtype;
  v_today      date := (now() at time zone 'Africa/Tunis')::date;
  v_since      timestamptz;
  v_count      integer;
  v_constraint text;
begin
  -- Lock the token row so concurrent scans of the same QR serialise here.
  select * into v_token from tokens where token = p_token for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_token.used_at is not null then
    return jsonb_build_object('status', 'already_used');
  end if;

  select * into v_cafe from cafes where id = v_token.cafe_id;
  if not found or not v_cafe.actif then
    return jsonb_build_object('status', 'cafe_inactive');
  end if;

  -- Reject anything that is not a normalised Tunisian number.
  if p_telephone is null or p_telephone !~ '^\+216[2-9][0-9]{7}$' then
    return jsonb_build_object('status', 'invalid_phone');
  end if;

  -- Lock the customer row so two different tokens scanned simultaneously
  -- cannot both pass the daily limit check.
  select * into v_customer
    from customers
   where cafe_id = v_cafe.id and telephone = p_telephone
   for update;

  if not found then
    if not coalesce(p_consent, false) then
      return jsonb_build_object('status', 'consent_required');
    end if;
    insert into customers (cafe_id, telephone, consentement_at)
    values (v_cafe.id, p_telephone, now())
    on conflict (cafe_id, telephone) do update
      set consentement_at = coalesce(customers.consentement_at, excluded.consentement_at)
    returning * into v_customer;
    perform 1 from customers where id = v_customer.id for update;
  end if;

  -- Fast check backed by stamps_customer_stamp_day_key.
  if exists (
    select 1 from stamps
     where customer_id = v_customer.id
       and stamp_day = v_today
  ) then
    return jsonb_build_object(
      'status', 'daily_limit',
      'cafe_nom', v_cafe.nom,
      'cafe_logo_url', v_cafe.logo_url
    );
  end if;

  -- Subtransaction ensures that a unique_violation on stamps rolls back the
  -- token burn as well, leaving the QR valid on daily_limit.
  begin
    update tokens
       set used_at = now(), used_by = v_customer.id
     where token = p_token and used_at is null;
    if not found then
      return jsonb_build_object('status', 'already_used');
    end if;

    insert into stamps (customer_id, token, stamp_day)
    values (v_customer.id, p_token, v_today);
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'stamps_customer_stamp_day_key' then
        return jsonb_build_object(
          'status', 'daily_limit',
          'cafe_nom', v_cafe.nom,
          'cafe_logo_url', v_cafe.logo_url
        );
      elsif v_constraint = 'stamps_token_key' then
        return jsonb_build_object('status', 'already_used');
      else
        raise;
      end if;
  end;

  select max(redeemed_at) into v_since from rewards where customer_id = v_customer.id;
  select count(*) into v_count
    from stamps
   where customer_id = v_customer.id
     and (v_since is null or created_at > v_since);

  return jsonb_build_object(
    'status', 'ok',
    'cafe_nom', v_cafe.nom,
    'cafe_logo_url', v_cafe.logo_url,
    'recompense_label', v_cafe.recompense_label,
    'seuil_tampons', v_cafe.seuil_tampons,
    'count', v_count
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. redeem_reward: verify eligibility BEFORE checking or counting PIN
--    attempts, closing the PIN oracle for ineligible customers and avoiding
--    spurious lockouts on duplicate submits.
-- ---------------------------------------------------------------------------
create or replace function public.redeem_reward(
  p_token text,
  p_pin   text
) returns jsonb
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_max_echecs constant integer := 5;
  v_token      tokens%rowtype;
  v_cafe       cafes%rowtype;
  v_customer   customers%rowtype;
  v_today      date := (now() at time zone 'Africa/Tunis')::date;
  v_echecs     integer;
  v_since      timestamptz;
  v_count      integer;
begin
  select * into v_token from tokens where token = p_token;
  if not found or v_token.used_by is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  select * into v_cafe from cafes where id = v_token.cafe_id;
  if not found or not v_cafe.actif then
    return jsonb_build_object('status', 'cafe_inactive');
  end if;

  -- Lock the customer so concurrent redemptions serialise cleanly.
  select * into v_customer from customers where id = v_token.used_by for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Eligibility MUST be checked before PIN validation so an ineligible caller
  -- cannot use 403 vs 409 responses as a daily PIN oracle.
  select max(redeemed_at) into v_since from rewards where customer_id = v_customer.id;
  select count(*) into v_count
    from stamps
   where customer_id = v_customer.id
     and (v_since is null or created_at > v_since);

  if v_count < v_cafe.seuil_tampons then
    return jsonb_build_object(
      'status', 'not_eligible',
      'count', v_count,
      'seuil_tampons', v_cafe.seuil_tampons
    );
  end if;

  -- Failed attempts only count for today; a new local day resets the counter.
  v_echecs := case when v_customer.pin_echecs_jour = v_today
                   then v_customer.pin_echecs else 0 end;
  if v_echecs >= v_max_echecs then
    return jsonb_build_object('status', 'locked');
  end if;

  -- Never fall back to a default PIN.
  if v_cafe.pin_du_jour is null or v_cafe.pin_du_jour = '' then
    return jsonb_build_object('status', 'pin_not_set');
  end if;

  if p_pin is distinct from v_cafe.pin_du_jour then
    update customers
       set pin_echecs = v_echecs + 1, pin_echecs_jour = v_today
     where id = v_customer.id;
    return jsonb_build_object(
      'status', 'wrong_pin',
      'remaining', v_max_echecs - (v_echecs + 1)
    );
  end if;

  insert into rewards (customer_id, redeemed_at, pin_utilise)
  values (v_customer.id, now(), p_pin);

  update customers set pin_echecs = 0, pin_echecs_jour = null where id = v_customer.id;

  return jsonb_build_object(
    'status', 'ok',
    'cafe_nom', v_cafe.nom,
    'cafe_logo_url', v_cafe.logo_url,
    'recompense_label', v_cafe.recompense_label,
    'seuil_tampons', v_cafe.seuil_tampons,
    'count', 0
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. token_rescan_state: read-only helper for HTTP 409 rescan UX when the
--    same customer (verified via signed phone cookie) re-scans their own used
--    QR. Returns their current progress without writing anything.
-- ---------------------------------------------------------------------------
create or replace function public.token_rescan_state(
  p_token     text,
  p_telephone text
) returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_token    tokens%rowtype;
  v_cafe     cafes%rowtype;
  v_customer customers%rowtype;
  v_since    timestamptz;
  v_count    integer;
begin
  if p_telephone is null or p_telephone !~ '^\+216[2-9][0-9]{7}$' then
    return jsonb_build_object('status', 'other');
  end if;

  select * into v_token from tokens where token = p_token;
  if not found or v_token.used_at is null or v_token.used_by is null then
    return jsonb_build_object('status', 'other');
  end if;

  select * into v_cafe from cafes where id = v_token.cafe_id;
  if not found or not v_cafe.actif then
    return jsonb_build_object('status', 'other');
  end if;

  select * into v_customer
    from customers
   where id = v_token.used_by
     and cafe_id = v_token.cafe_id
     and telephone = p_telephone;
  if not found then
    return jsonb_build_object('status', 'other');
  end if;

  select max(redeemed_at) into v_since from rewards where customer_id = v_customer.id;
  select count(*) into v_count
    from stamps
   where customer_id = v_customer.id
     and (v_since is null or created_at > v_since);

  return jsonb_build_object(
    'status', 'same_customer',
    'cafe_nom', v_cafe.nom,
    'cafe_logo_url', v_cafe.logo_url,
    'recompense_label', v_cafe.recompense_label,
    'seuil_tampons', v_cafe.seuil_tampons,
    'count', v_count
  );
end;
$$;

-- Server only.
revoke all on function public.scan_token(text, text, boolean)  from public, anon, authenticated;
revoke all on function public.redeem_reward(text, text)        from public, anon, authenticated;
revoke all on function public.token_rescan_state(text, text)   from public, anon, authenticated;
grant execute on function public.scan_token(text, text, boolean) to service_role;
grant execute on function public.redeem_reward(text, text)       to service_role;
grant execute on function public.token_rescan_state(text, text)  to service_role;

notify pgrst, 'reload schema';
