-- Sprint 2: PIN-gated reward redemption.
-- Run once in the Supabase SQL editor. Idempotent.

-- ---------------------------------------------------------------------------
-- 1. Brute-force guard on the daily PIN.
-- A 4-digit PIN has only 10 000 values: without a limit a customer could
-- try them all from their phone. Wrong attempts are counted per customer
-- per local day and redemption is locked after 5.
-- ---------------------------------------------------------------------------
alter table public.customers
  add column if not exists pin_echecs      integer not null default 0,
  add column if not exists pin_echecs_jour date;

-- ---------------------------------------------------------------------------
-- 2. redeem_reward: check PIN, record the reward, reset the counter.
-- Runs as one transaction (single RPC call).
--
-- The customer is NOT taken from the cookie: it is the one recorded on the
-- token (tokens.used_by) when the stamp was granted, i.e. server truth.
--
-- The counter is "stamps since the last reward": inserting the reward row
-- resets it to 0. Stamps are kept, because they still enforce the daily
-- limit and record which QR was used.
--
-- Returns jsonb with a "status":
--   ok            reward recorded, counter reset            -> HTTP 200
--   wrong_pin     PIN differs from cafe.pin_du_jour          -> HTTP 403
--   pin_not_set   the café has no PIN for today             -> HTTP 403
--   locked        too many wrong PINs today                  -> HTTP 429
--   not_eligible  counter below threshold (incl. replays)    -> HTTP 409
--   not_found     unknown or never-granted token             -> HTTP 404
--   cafe_inactive café subscription disabled                 -> HTTP 410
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
  v_token     tokens%rowtype;
  v_cafe      cafes%rowtype;
  v_customer  customers%rowtype;
  v_today     date := (now() at time zone 'Africa/Tunis')::date;
  v_echecs    integer;
  v_since     timestamptz;
  v_count     integer;
begin
  -- The token must exist and must already have granted a stamp.
  select * into v_token from tokens where token = p_token;
  if not found or v_token.used_by is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  select * into v_cafe from cafes where id = v_token.cafe_id;
  if not found or not v_cafe.actif then
    return jsonb_build_object('status', 'cafe_inactive');
  end if;

  -- Lock the customer: two simultaneous redemptions are serialised, so the
  -- second one sees the reset counter and is refused (redeems once).
  select * into v_customer from customers where id = v_token.used_by for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Failed attempts only count for today; a new day starts from zero.
  v_echecs := case when v_customer.pin_echecs_jour = v_today
                   then v_customer.pin_echecs else 0 end;
  if v_echecs >= v_max_echecs then
    return jsonb_build_object('status', 'locked');
  end if;

  -- No PIN configured: nobody can redeem (never fall back to a default).
  if v_cafe.pin_du_jour is null or v_cafe.pin_du_jour = '' then
    return jsonb_build_object('status', 'pin_not_set');
  end if;

  if p_pin is distinct from v_cafe.pin_du_jour then
    -- Record the failure; this write commits even though the call "fails".
    update customers
       set pin_echecs = v_echecs + 1, pin_echecs_jour = v_today
     where id = v_customer.id;
    return jsonb_build_object(
      'status', 'wrong_pin',
      'remaining', v_max_echecs - (v_echecs + 1)
    );
  end if;

  -- Counter = stamps since the last reward.
  select max(redeemed_at) into v_since from rewards where customer_id = v_customer.id;
  select count(*) into v_count
    from stamps
   where customer_id = v_customer.id
     and (v_since is null or created_at > v_since);

  -- Below threshold, or already redeemed (counter was reset): refuse.
  if v_count < v_cafe.seuil_tampons then
    return jsonb_build_object(
      'status', 'not_eligible',
      'count', v_count,
      'seuil_tampons', v_cafe.seuil_tampons
    );
  end if;

  -- Record the reward: from now on only newer stamps are counted,
  -- which resets this customer's counter to 0.
  insert into rewards (customer_id, redeemed_at, pin_utilise)
  values (v_customer.id, now(), p_pin);

  -- Correct PIN clears the failure counter.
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

-- Only the server may call it.
revoke all on function public.redeem_reward(text, text) from public, anon, authenticated;
grant execute on function public.redeem_reward(text, text) to service_role;

notify pgrst, 'reload schema';
