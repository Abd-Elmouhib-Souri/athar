-- Sprint 1: single-use scan and stamp flow.
-- Run once in the Supabase SQL editor (or with `supabase db push`).
-- Every statement is idempotent so re-running is harmless.

-- ---------------------------------------------------------------------------
-- 1. Privileges
-- The tables were created without default grants, so even service_role is
-- denied. Only the server (service_role) talks to these tables; the browser
-- never queries them directly, so anon/authenticated get nothing.
-- ---------------------------------------------------------------------------
grant usage on schema public to service_role;
grant select, insert, update, delete
  on public.cafes, public.tokens, public.customers, public.stamps, public.rewards
  to service_role;
revoke all
  on public.cafes, public.tokens, public.customers, public.stamps, public.rewards
  from anon, authenticated;

-- RLS stays on: with no policies, anon/authenticated can read nothing even if
-- a grant is added by mistake later. service_role bypasses RLS by design.
alter table public.cafes     enable row level security;
alter table public.tokens    enable row level security;
alter table public.customers enable row level security;
alter table public.stamps    enable row level security;
alter table public.rewards   enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Customer identity = phone number, one row per café.
-- ---------------------------------------------------------------------------
-- Timestamp of the explicit consent checkbox (proof of consent, minimal data).
alter table public.customers
  add column if not exists consentement_at timestamptz;

-- Same phone cannot exist twice for the same café.
create unique index if not exists customers_cafe_telephone_key
  on public.customers (cafe_id, telephone);

-- Phones are stored normalised as +216 followed by 8 digits.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'customers_telephone_format'
  ) then
    alter table public.customers
      add constraint customers_telephone_format
      check (telephone ~ '^\+216[0-9]{8}$');
  end if;
end $$;

-- A token can only ever produce one stamp (second line of defence behind
-- the used_at check below).
create unique index if not exists stamps_token_key on public.stamps (token);

-- Fast lookups for "stamps of this customer today / since last reward".
create index if not exists stamps_customer_created_idx
  on public.stamps (customer_id, created_at);
create index if not exists rewards_customer_redeemed_idx
  on public.rewards (customer_id, redeemed_at);

-- ---------------------------------------------------------------------------
-- 3. scan_token: the whole grant in ONE transaction.
-- A PostgREST RPC call runs inside a single transaction, so either every
-- write below commits or none does.
--
-- Returns jsonb with a "status":
--   ok               stamp granted (plus café info and counter)
--   not_found        unknown token
--   already_used     token was already granted        -> HTTP 409
--   cafe_inactive    café subscription disabled
--   consent_required new customer without the consent checkbox
--   daily_limit      customer already stamped today at this café
--                    (token is NOT consumed, it stays valid)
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
  v_token     tokens%rowtype;
  v_cafe      cafes%rowtype;
  v_customer  customers%rowtype;
  -- "Today" is the café's local day, not UTC.
  v_today     date := (now() at time zone 'Africa/Tunis')::date;
  v_since     timestamptz;
  v_count     integer;
begin
  -- Lock the token row: a concurrent scan of the same QR waits here,
  -- then sees used_at set and gets already_used.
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
  if p_telephone is null or p_telephone !~ '^\+216[0-9]{8}$' then
    return jsonb_build_object('status', 'invalid_phone');
  end if;

  -- Existing customer of this café? Lock the row so two different tokens
  -- scanned at the same instant cannot both pass the daily check.
  select * into v_customer
    from customers
   where cafe_id = v_cafe.id and telephone = p_telephone
   for update;

  if not found then
    -- First visit: explicit consent is mandatory before storing the phone.
    if not coalesce(p_consent, false) then
      return jsonb_build_object('status', 'consent_required');
    end if;
    insert into customers (cafe_id, telephone, consentement_at)
    values (v_cafe.id, p_telephone, now())
    -- A concurrent first visit may have inserted the same phone: reuse it.
    on conflict (cafe_id, telephone) do update
      set consentement_at = coalesce(customers.consentement_at, excluded.consentement_at)
    returning * into v_customer;
    -- Take the lock on the (possibly concurrent) row before the daily check.
    perform 1 from customers where id = v_customer.id for update;
  end if;

  -- Max one stamp per customer, per café, per local day.
  -- (customers are per café, so customer_id already scopes to the café.)
  if exists (
    select 1 from stamps
     where customer_id = v_customer.id
       and (created_at at time zone 'Africa/Tunis')::date = v_today
  ) then
    return jsonb_build_object(
      'status', 'daily_limit',
      'cafe_nom', v_cafe.nom,
      'cafe_logo_url', v_cafe.logo_url
    );
  end if;

  -- Burn the token (the "used_at is null" guard makes it single-use even
  -- if the lock above were ever removed) and record the stamp.
  update tokens
     set used_at = now(), used_by = v_customer.id
   where token = p_token and used_at is null;

  insert into stamps (customer_id, token) values (v_customer.id, p_token);

  -- Counter = stamps since the last redeemed reward (redemption resets it).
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

-- Only the server may call it.
revoke all on function public.scan_token(text, text, boolean) from public, anon, authenticated;
grant execute on function public.scan_token(text, text, boolean) to service_role;

-- Let PostgREST pick up the new function and grants immediately.
notify pgrst, 'reload schema';
