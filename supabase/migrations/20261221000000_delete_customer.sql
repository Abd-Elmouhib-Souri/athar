-- Customer data deletion (right to erasure).
-- Run once in the Supabase SQL editor. Idempotent.
-- CORE functions are not modified.

-- ---------------------------------------------------------------------------
-- delete_customer: erase one customer of one café, in ONE transaction.
--
-- Deleted: the customer's rewards, stamps and the customer row (phone,
-- consent date, PIN counters).
-- Kept:    tokens.used_at. A QR that granted a stamp stays used forever, so
--          deletion can never turn a printed QR back into a valid one.
-- Cleared: tokens.used_by, which would otherwise keep pointing at the
--          erased person's id.
--
-- Returns {"status":"ok","stamps":n,"rewards":n,"tokens_kept_used":n}
--      or {"status":"not_found"} when that phone is not a customer here.
-- ---------------------------------------------------------------------------
create or replace function public.delete_customer(p_cafe uuid, p_telephone text)
returns jsonb
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid;
  v_rewards     integer;
  v_stamps      integer;
  v_tokens      integer;
begin
  -- Lock the customer row: a scan or redemption running at the same moment
  -- waits for the deletion, then finds no customer.
  select id into v_customer_id
    from customers
   where cafe_id = p_cafe and telephone = p_telephone
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  delete from rewards where customer_id = v_customer_id;
  get diagnostics v_rewards = row_count;

  -- Detach the tokens from the person, but never touch used_at.
  update tokens set used_by = null where used_by = v_customer_id;
  get diagnostics v_tokens = row_count;

  -- Stamps reference the token, not the reverse: deleting them leaves the
  -- tokens (and their used_at) in place.
  delete from stamps where customer_id = v_customer_id;
  get diagnostics v_stamps = row_count;

  delete from customers where id = v_customer_id;

  return jsonb_build_object(
    'status', 'ok',
    'rewards', v_rewards,
    'stamps', v_stamps,
    'tokens_kept_used', v_tokens
  );
end;
$$;

-- Server only.
revoke all on function public.delete_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.delete_customer(uuid, text) to service_role;

notify pgrst, 'reload schema';
