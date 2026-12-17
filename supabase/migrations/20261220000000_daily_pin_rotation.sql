-- Daily rotation of the redemption PIN (cafes.pin_du_jour).
-- Run once in the Supabase SQL editor. Idempotent.
-- CORE functions are not modified: redeem_reward() keeps reading pin_du_jour.

-- pgcrypto (gen_random_bytes) is already installed by the dashboard
-- migration; repeated here so this file also runs on its own.
create extension if not exists pgcrypto with schema extensions;
-- pg_cron always creates its objects in the "cron" schema.
create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- 1. random_pin6: uniform 6-digit PIN from the OS CSPRNG.
-- random() is a predictable PRNG and must never produce a secret.
-- 4 random bytes give 0..4294967295; values >= 4294000000 are rejected so
-- that "mod 1000000" has no bias (every PIN equally likely).
-- ---------------------------------------------------------------------------
create or replace function public.random_pin6()
returns text
language plpgsql
volatile
set search_path = public, extensions, pg_temp
as $$
declare
  v_bytes bytea;
  v_n     bigint;
begin
  loop
    v_bytes := gen_random_bytes(4);
    v_n := (get_byte(v_bytes, 0)::bigint << 24)
         | (get_byte(v_bytes, 1)::bigint << 16)
         | (get_byte(v_bytes, 2)::bigint << 8)
         |  get_byte(v_bytes, 3)::bigint;
    exit when v_n < 4294000000;
  end loop;
  -- Keep leading zeros: "004821" is a valid PIN.
  return lpad((v_n % 1000000)::text, 6, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. rotate_daily_pins: fresh PIN for every active café + counter reset.
-- Runs as a single transaction (one function call): either every café
-- gets its new PIN and the counters are cleared, or nothing changes.
-- Returns the number of cafés rotated (never the PINs themselves, so they
-- do not end up in cron.job_run_details or API logs).
-- ---------------------------------------------------------------------------
create or replace function public.rotate_daily_pins()
returns integer
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_cafe    record;
  v_new     text;
  v_rotated integer := 0;
begin
  -- Lock the active cafés so a dashboard read never sees a half rotation.
  for v_cafe in
    select id, pin_du_jour from cafes where actif for update
  loop
    -- Never hand out yesterday's PIN again (1 chance in a million).
    loop
      v_new := random_pin6();
      exit when v_cafe.pin_du_jour is distinct from v_new;
    end loop;
    update cafes set pin_du_jour = v_new where id = v_cafe.id;
    v_rotated := v_rotated + 1;
  end loop;

  -- New PIN, new day: clear every customer's wrong-PIN counter so nobody
  -- stays locked out of redemption because of yesterday's attempts.
  update customers
     set pin_echecs = 0, pin_echecs_jour = null
   where pin_echecs <> 0 or pin_echecs_jour is not null;

  return v_rotated;
end;
$$;

-- Only the server may call these. The function owner (postgres), which the
-- cron job runs as, keeps the right to execute as owner.
revoke all on function public.random_pin6()        from public, anon, authenticated;
revoke all on function public.rotate_daily_pins()  from public, anon, authenticated;
grant execute on function public.rotate_daily_pins() to service_role;
-- rotate_daily_pins runs with the caller's rights and calls random_pin6,
-- so service_role needs it too (it lost it with the PUBLIC revoke above).
grant execute on function public.random_pin6()       to service_role;

-- ---------------------------------------------------------------------------
-- 3. Schedule: every day at 04:00 UTC = 05:00 in Tunis (UTC+1, no DST),
-- before any café opens. Scheduling by name updates the existing job
-- instead of adding a duplicate when this file is run again.
-- ---------------------------------------------------------------------------
select cron.schedule(
  'rotate-daily-pins',
  '0 4 * * *',
  $$select public.rotate_daily_pins();$$
);

-- ---------------------------------------------------------------------------
-- 4. daily_pin_job: read-only view of the scheduled job for the server.
-- The cron schema is not exposed through the API; this returns only the
-- row of this one job. SECURITY DEFINER so service_role needs no access
-- to the cron schema itself.
-- ---------------------------------------------------------------------------
create or replace function public.daily_pin_job()
returns table (jobid bigint, jobname text, schedule text, command text, active boolean, username text)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select j.jobid, j.jobname, j.schedule, j.command, j.active, j.username
    from cron.job j
   where j.jobname = 'rotate-daily-pins';
$$;

revoke all on function public.daily_pin_job() from public, anon, authenticated;
grant execute on function public.daily_pin_job() to service_role;

notify pgrst, 'reload schema';
