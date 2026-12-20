-- Tranche 10: Public online shop (/boutique) with private Storage bucket
-- shop_products, retail product catalog, Cash-on-Delivery (COD) orders,
-- Telegram alert tracking, and admin overview integration.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Private Storage bucket "shop_products" (service_role only; served via
--    GET /boutique/images/[productId]).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop_products', 'shop_products', false, 3670016, array['image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = 3670016,
      allowed_mime_types = array['image/png', 'image/jpeg'];

-- ---------------------------------------------------------------------------
-- 2. public.shop_products (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.shop_products (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (char_length(btrim(title)) between 2 and 100),
  description    text not null default '' check (char_length(description) <= 500),
  category       text not null check (category in ('cafe_chill', 'mandala', 'tunisie', 'pack', 'autre')),
  format         text not null check (format in ('A4', 'A3', 'A5', 'Pack')),
  price_millimes integer not null check (price_millimes > 0),
  storage_path   text not null check (char_length(btrim(storage_path)) between 1 and 200),
  mime_type      text not null check (mime_type in ('image/png', 'image/jpeg')),
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

grant select, insert, update, delete on public.shop_products to service_role;
revoke all on public.shop_products from public, anon, authenticated;
alter table public.shop_products enable row level security;

create index if not exists shop_products_active_created_idx
  on public.shop_products (active, created_at desc);

create index if not exists shop_products_category_active_idx
  on public.shop_products (category, active, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. public.shop_orders (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.shop_orders (
  id                      uuid primary key default gen_random_uuid(),
  reference               text not null unique check (reference ~ '^ATH-[A-Z0-9]{6}$'),
  product_id              uuid references public.shop_products(id) on delete set null,
  product_title_snapshot  text not null,
  product_format_snapshot text not null,
  unit_price_millimes     integer not null check (unit_price_millimes > 0),
  quantity                integer not null check (quantity between 1 and 20),
  total_millimes          integer not null check (total_millimes > 0),
  customer_name           text not null check (char_length(btrim(customer_name)) between 2 and 100),
  customer_phone          text not null check (customer_phone ~ '^\+216[2-9][0-9]{7}$'),
  governorate             text not null check (governorate in (
                            'Ariana', 'Béja', 'Ben Arous', 'Bizerte', 'Gabès', 'Gafsa',
                            'Jendouba', 'Kairouan', 'Kasserine', 'Kébili', 'La Manouba', 'Le Kef',
                            'Mahdia', 'Médenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bouzid',
                            'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan'
                          )),
  address                 text not null check (char_length(btrim(address)) between 5 and 300),
  notes                   text not null default '' check (char_length(notes) <= 300),
  status                  text not null default 'pending'
                            check (status in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  alert_sent              boolean not null default false,
  created_at              timestamptz not null default now()
);

grant select, insert, update, delete on public.shop_orders to service_role;
revoke all on public.shop_orders from public, anon, authenticated;
alter table public.shop_orders enable row level security;

create index if not exists shop_orders_created_idx
  on public.shop_orders (created_at desc);

create index if not exists shop_orders_status_created_idx
  on public.shop_orders (status, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Shop product catalog RPCs (SECURITY DEFINER, service_role only).
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_shop_product(
  p_id             uuid,
  p_title          text,
  p_description    text,
  p_category       text,
  p_format         text,
  p_price_millimes integer,
  p_storage_path   text,
  p_mime_type      text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_desc  text := btrim(coalesce(p_description, ''));
  v_cat   text := btrim(coalesce(p_category, ''));
  v_fmt   text := btrim(coalesce(p_format, ''));
  v_path  text := btrim(coalesce(p_storage_path, ''));
  v_row   public.shop_products%rowtype;
begin
  if char_length(v_title) not between 2 and 100 then
    return jsonb_build_object('status', 'invalid', 'field', 'title');
  end if;
  if char_length(v_desc) > 500 then
    return jsonb_build_object('status', 'invalid', 'field', 'description');
  end if;
  if v_cat not in ('cafe_chill', 'mandala', 'tunisie', 'pack', 'autre') then
    return jsonb_build_object('status', 'invalid', 'field', 'category');
  end if;
  if v_fmt not in ('A4', 'A3', 'A5', 'Pack') then
    return jsonb_build_object('status', 'invalid', 'field', 'format');
  end if;
  if p_price_millimes is null or p_price_millimes <= 0 or p_price_millimes > 10000000 then
    return jsonb_build_object('status', 'invalid', 'field', 'price_millimes');
  end if;
  if char_length(v_path) not between 1 and 200 then
    return jsonb_build_object('status', 'invalid', 'field', 'storage_path');
  end if;
  if p_mime_type is null or p_mime_type not in ('image/png', 'image/jpeg') then
    return jsonb_build_object('status', 'invalid', 'field', 'mime_type');
  end if;

  insert into public.shop_products (
    id, title, description, category, format, price_millimes, storage_path, mime_type, active
  )
  values (
    coalesce(p_id, gen_random_uuid()),
    v_title, v_desc, v_cat, v_fmt, p_price_millimes, v_path, p_mime_type, true
  )
  returning * into v_row;

  return jsonb_build_object(
    'status', 'ok',
    'product', jsonb_build_object(
      'id', v_row.id,
      'title', v_row.title,
      'description', v_row.description,
      'category', v_row.category,
      'format', v_row.format,
      'price_millimes', v_row.price_millimes,
      'storage_path', v_row.storage_path,
      'mime_type', v_row.mime_type,
      'active', v_row.active,
      'created_at', v_row.created_at
    )
  );
end;
$$;

create or replace function public.admin_update_shop_product(
  p_id             uuid,
  p_title          text,
  p_description    text,
  p_category       text,
  p_format         text,
  p_price_millimes integer
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_desc  text := btrim(coalesce(p_description, ''));
  v_cat   text := btrim(coalesce(p_category, ''));
  v_fmt   text := btrim(coalesce(p_format, ''));
  v_row   public.shop_products%rowtype;
begin
  if char_length(v_title) not between 2 and 100 then
    return jsonb_build_object('status', 'invalid', 'field', 'title');
  end if;
  if char_length(v_desc) > 500 then
    return jsonb_build_object('status', 'invalid', 'field', 'description');
  end if;
  if v_cat not in ('cafe_chill', 'mandala', 'tunisie', 'pack', 'autre') then
    return jsonb_build_object('status', 'invalid', 'field', 'category');
  end if;
  if v_fmt not in ('A4', 'A3', 'A5', 'Pack') then
    return jsonb_build_object('status', 'invalid', 'field', 'format');
  end if;
  if p_price_millimes is null or p_price_millimes <= 0 or p_price_millimes > 10000000 then
    return jsonb_build_object('status', 'invalid', 'field', 'price_millimes');
  end if;

  update public.shop_products
     set title = v_title,
         description = v_desc,
         category = v_cat,
         format = v_fmt,
         price_millimes = p_price_millimes
   where id = p_id
  returning * into v_row;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'product', jsonb_build_object(
      'id', v_row.id,
      'title', v_row.title,
      'description', v_row.description,
      'category', v_row.category,
      'format', v_row.format,
      'price_millimes', v_row.price_millimes,
      'storage_path', v_row.storage_path,
      'mime_type', v_row.mime_type,
      'active', v_row.active,
      'created_at', v_row.created_at
    )
  );
end;
$$;

create or replace function public.admin_toggle_shop_product_active(
  p_id     uuid,
  p_active boolean
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if p_active is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.shop_products
     set active = p_active
   where id = p_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok', 'id', p_id, 'active', p_active);
end;
$$;

create or replace function public.list_active_shop_products(
  p_category text default null
) returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with rows as (
    select id, title, description, category, format, price_millimes, mime_type, created_at
      from public.shop_products
     where active = true
       and (
         nullif(btrim(coalesce(p_category, '')), '') is null
         or category = btrim(p_category)
       )
     order by created_at desc, lower(title) asc
     limit 100
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'title', title,
        'description', description,
        'category', category,
        'format', format,
        'price_millimes', price_millimes,
        'mime_type', mime_type,
        'created_at', created_at
      )
    ),
    '[]'::jsonb
  )
  from rows;
$$;

create or replace function public.get_shop_product(p_id uuid)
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
        'product', jsonb_build_object(
          'id', p.id,
          'title', p.title,
          'description', p.description,
          'category', p.category,
          'format', p.format,
          'price_millimes', p.price_millimes,
          'storage_path', p.storage_path,
          'mime_type', p.mime_type,
          'active', p.active,
          'created_at', p.created_at
        )
      )
        from public.shop_products p
       where p.id = p_id
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. COD order creation, Telegram alert flag, and admin status lifecycle.
-- ---------------------------------------------------------------------------
create or replace function public.create_shop_order(
  p_product_id     uuid,
  p_quantity       integer,
  p_customer_name  text,
  p_customer_phone text,
  p_governorate    text,
  p_address        text,
  p_notes          text default ''
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_prod      public.shop_products%rowtype;
  v_name      text := btrim(coalesce(p_customer_name, ''));
  v_phone     text := btrim(coalesce(p_customer_phone, ''));
  v_gov       text := btrim(coalesce(p_governorate, ''));
  v_addr      text := btrim(coalesce(p_address, ''));
  v_notes     text := btrim(coalesce(p_notes, ''));
  v_total     integer;
  v_alphabet  constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes     bytea;
  v_ref       text;
  v_order     public.shop_orders%rowtype;
  v_attempt   integer;
  v_i         integer;
begin
  select * into v_prod
    from public.shop_products
   where id = p_product_id
     and active = true;
  if not found then
    return jsonb_build_object('status', 'product_unavailable');
  end if;

  if p_quantity is null or p_quantity not between 1 and 20 then
    return jsonb_build_object('status', 'invalid', 'field', 'quantity');
  end if;
  if char_length(v_name) not between 2 and 100 then
    return jsonb_build_object('status', 'invalid', 'field', 'customer_name');
  end if;
  if v_phone !~ '^\+216[2-9][0-9]{7}$' then
    return jsonb_build_object('status', 'invalid', 'field', 'customer_phone');
  end if;
  if v_gov not in (
    'Ariana', 'Béja', 'Ben Arous', 'Bizerte', 'Gabès', 'Gafsa',
    'Jendouba', 'Kairouan', 'Kasserine', 'Kébili', 'La Manouba', 'Le Kef',
    'Mahdia', 'Médenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bouzid',
    'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan'
  ) then
    return jsonb_build_object('status', 'invalid', 'field', 'governorate');
  end if;
  if char_length(v_addr) not between 5 and 300 then
    return jsonb_build_object('status', 'invalid', 'field', 'address');
  end if;
  if char_length(v_notes) > 300 then
    return jsonb_build_object('status', 'invalid', 'field', 'notes');
  end if;

  v_total := v_prod.price_millimes * p_quantity;

  -- Generate a short, human-readable CSPRNG reference ATH-XXXXXX (retry on rare clash).
  for v_attempt in 1..5 loop
    v_bytes := gen_random_bytes(6);
    v_ref := 'ATH-';
    for v_i in 0..5 loop
      v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
    end loop;

    begin
      insert into public.shop_orders (
        reference,
        product_id,
        product_title_snapshot,
        product_format_snapshot,
        unit_price_millimes,
        quantity,
        total_millimes,
        customer_name,
        customer_phone,
        governorate,
        address,
        notes
      )
      values (
        v_ref,
        v_prod.id,
        v_prod.title,
        v_prod.format,
        v_prod.price_millimes,
        p_quantity,
        v_total,
        v_name,
        v_phone,
        v_gov,
        v_addr,
        v_notes
      )
      returning * into v_order;

      return jsonb_build_object(
        'status', 'ok',
        'order', jsonb_build_object(
          'id', v_order.id,
          'reference', v_order.reference,
          'product_id', v_order.product_id,
          'product_title_snapshot', v_order.product_title_snapshot,
          'product_format_snapshot', v_order.product_format_snapshot,
          'unit_price_millimes', v_order.unit_price_millimes,
          'quantity', v_order.quantity,
          'total_millimes', v_order.total_millimes,
          'customer_name', v_order.customer_name,
          'customer_phone', v_order.customer_phone,
          'governorate', v_order.governorate,
          'address', v_order.address,
          'notes', v_order.notes,
          'status', v_order.status,
          'alert_sent', v_order.alert_sent,
          'created_at', v_order.created_at
        )
      );
    exception
      when unique_violation then
        -- Retry with a fresh random reference.
        null;
    end;
  end loop;

  raise exception 'Could not allocate unique shop order reference';
end;
$$;

create or replace function public.mark_shop_order_alert_sent(p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  update public.shop_orders
     set alert_sent = true
   where id = p_order_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.admin_update_shop_order_status(
  p_order_id uuid,
  p_status   text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_current text;
  v_allowed boolean := false;
begin
  if p_status is null or p_status not in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled') then
    return jsonb_build_object('status', 'invalid');
  end if;

  select status into v_current
    from public.shop_orders
   where id = p_order_id
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_current = 'pending' and p_status in ('confirmed', 'cancelled') then
    v_allowed := true;
  elsif v_current = 'confirmed' and p_status in ('shipped', 'cancelled') then
    v_allowed := true;
  elsif v_current = 'shipped' and p_status in ('delivered', 'cancelled') then
    v_allowed := true;
  end if;

  if not v_allowed then
    return jsonb_build_object(
      'status', 'invalid_transition',
      'from', v_current,
      'to', p_status
    );
  end if;

  update public.shop_orders
     set status = p_status
   where id = p_order_id;

  return jsonb_build_object('status', 'ok', 'order_status', p_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Extend admin_overview() with shop_products and shop_orders.
-- ---------------------------------------------------------------------------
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
  ),
  shop_product_rows as (
    select id, title, description, category, format, price_millimes, storage_path, mime_type, active, created_at
      from public.shop_products
     order by active desc, created_at desc
     limit 100
  ),
  shop_order_rows as (
    select id,
           reference,
           product_id,
           product_title_snapshot,
           product_format_snapshot,
           unit_price_millimes,
           quantity,
           total_millimes,
           customer_name,
           customer_phone,
           governorate,
           address,
           notes,
           status,
           alert_sent,
           created_at
      from public.shop_orders
     order by created_at desc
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
    ), '[]'::jsonb),
    'shop_products', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'title', title,
          'description', description,
          'category', category,
          'format', format,
          'price_millimes', price_millimes,
          'storage_path', storage_path,
          'mime_type', mime_type,
          'active', active,
          'created_at', created_at
        )
      )
      from shop_product_rows
    ), '[]'::jsonb),
    'shop_orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'reference', reference,
          'product_id', product_id,
          'product_title_snapshot', product_title_snapshot,
          'product_format_snapshot', product_format_snapshot,
          'unit_price_millimes', unit_price_millimes,
          'quantity', quantity,
          'total_millimes', total_millimes,
          'customer_name', customer_name,
          'customer_phone', customer_phone,
          'governorate', governorate,
          'address', address,
          'notes', notes,
          'status', status,
          'alert_sent', alert_sent,
          'created_at', created_at
        )
      )
      from shop_order_rows
    ), '[]'::jsonb)
  );
$$;

-- Server only.
revoke all on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.admin_update_shop_product(uuid, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.admin_toggle_shop_product_active(uuid, boolean) from public, anon, authenticated;
revoke all on function public.list_active_shop_products(text) from public, anon, authenticated;
revoke all on function public.get_shop_product(uuid) from public, anon, authenticated;
revoke all on function public.create_shop_order(uuid, integer, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.mark_shop_order_alert_sent(uuid) from public, anon, authenticated;
revoke all on function public.admin_update_shop_order_status(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text) to service_role;
grant execute on function public.admin_update_shop_product(uuid, text, text, text, text, integer) to service_role;
grant execute on function public.admin_toggle_shop_product_active(uuid, boolean) to service_role;
grant execute on function public.list_active_shop_products(text) to service_role;
grant execute on function public.get_shop_product(uuid) to service_role;
grant execute on function public.create_shop_order(uuid, integer, text, text, text, text, text) to service_role;
grant execute on function public.mark_shop_order_alert_sent(uuid) to service_role;
grant execute on function public.admin_update_shop_order_status(uuid, text) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
