-- Print batch traceability on tokens.
-- Nullable so existing tokens remain valid; indexed for single-query batch
-- revocation or rollback when a print run fails or is damaged.

alter table public.tokens
  add column if not exists batch_id uuid;

create index if not exists tokens_batch_id_idx
  on public.tokens (batch_id)
  where batch_id is not null;

notify pgrst, 'reload schema';
