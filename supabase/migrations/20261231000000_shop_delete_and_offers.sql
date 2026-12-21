-- Tranche 12: Permanent admin product/pack deletion (preserving past COD order
-- history), optional promo badges & compare-at prices, and server-side COD
-- shipping (8 DT default, free at 2+ packs or >= 42 DT) + Trio pack -10% offer.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Preserve past COD shop_orders history when a product/pack is deleted.
--    Ensure product_title_snapshot exists, backfilled, and product_id is
--    nullable with ON DELETE SET NULL.
-- ---------------------------------------------------------------------------
alter table public.shop_orders
  add column if not exists product_title_snapshot text;

update public.shop_orders o
   set product_title_snapshot = coalesce(
         nullif(btrim(o.product_title_snapshot), ''),
         (select p.title from public.shop_products p where p.id = o.product_id),
         'Article supprimé'
       )
 where o.product_title_snapshot is null
    or btrim(o.product_title_snapshot) = '';

alter table public.shop_orders
  alter column product_title_snapshot set not null,
  alter column product_id drop not null;

do $$
declare
  v_fk_name text;
begin
  -- Recreate FK on shop_orders(product_id) with ON DELETE SET NULL if needed.
  select c.conname into v_fk_name
    from pg_constraint c
   where c.conrelid = 'public.shop_orders'::regclass
     and c.contype = 'f'
     and c.confrelid = 'public.shop_products'::regclass
     and c.confdeltype <> 'n'
   limit 1;

  if v_fk_name is not null then
    execute format('alter table public.shop_orders drop constraint %I', v_fk_name);
    alter table public.shop_orders
      add constraint shop_orders_product_id_fkey
      foreign key (product_id) references public.shop_products(id) on delete set null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Promo offer fields on public.shop_products & pricing breakdown columns on
--    public.shop_orders and public.shop_custom_bundles.
-- ---------------------------------------------------------------------------
alter table public.shop_products
  add column if not exists compare_at_price_millimes integer,
  add column if not exists promo_label text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_products_compare_at_check') then
    alter table public.shop_products
      add constraint shop_products_compare_at_check
      check (compare_at_price_millimes is null or compare_at_price_millimes > price_millimes);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'shop_products_promo_label_len') then
    alter table public.shop_products
      add constraint shop_products_promo_label_len
      check (char_length(promo_label) <= 40);
  end if;
end $$;

alter table public.shop_orders
  add column if not exists subtotal_millimes integer,
  add column if not exists discount_millimes integer not null default 0,
  add column if not exists shipping_millimes integer not null default 0;

update public.shop_orders
   set subtotal_millimes = unit_price_millimes * quantity
 where subtotal_millimes is null;

alter table public.shop_orders
  alter column subtotal_millimes set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_subtotal_pos') then
    alter table public.shop_orders
      add constraint shop_orders_subtotal_pos check (subtotal_millimes > 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'shop_orders_discount_nonneg') then
    alter table public.shop_orders
      add constraint shop_orders_discount_nonneg check (discount_millimes >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'shop_orders_shipping_nonneg') then
    alter table public.shop_orders
      add constraint shop_orders_shipping_nonneg check (shipping_millimes >= 0);
  end if;
end $$;

alter table public.shop_custom_bundles
  add column if not exists shipping_millimes integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_custom_bundles_shipping_nonneg') then
    alter table public.shop_custom_bundles
      add constraint shop_custom_bundles_shipping_nonneg check (shipping_millimes >= 0);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. admin_delete_shop_product: collects all Storage paths (cover + gallery)
--    before deleting the product row (cascades images, preserves shop_orders).
-- ---------------------------------------------------------------------------
create or replace function public.admin_delete_shop_product(p_product_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_prod  public.shop_products%rowtype;
  v_paths jsonb;
begin
  select * into v_prod
    from public.shop_products
   where id = p_product_id
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  with all_paths as (
    select distinct btrim(path) as path
      from (
        select v_prod.storage_path as path
        union all
        select i.storage_path as path
          from public.shop_product_images i
         where i.product_id = p_product_id
      ) src
     where nullif(btrim(path), '') is not null
  )
  select coalesce(jsonb_agg(path order by path), '[]'::jsonb)
    into v_paths
    from all_paths;

  delete from public.shop_products where id = p_product_id;

  return jsonb_build_object(
    'status', 'ok',
    'product_id', p_product_id,
    'storage_paths', v_paths
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Update admin_create_shop_product & admin_update_shop_product with optional
--    compare_at_price_millimes and promo_label (drop older overloads cleanly).
-- ---------------------------------------------------------------------------
drop function if exists public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text);

create or replace function public.admin_create_shop_product(
  p_id                        uuid,
  p_title                     text,
  p_description               text,
  p_category                  text,
  p_format                    text,
  p_price_millimes            integer,
  p_storage_path              text,
  p_mime_type                 text,
  p_compare_at_price_millimes integer default null,
  p_promo_label               text default ''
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
  v_promo text := btrim(coalesce(p_promo_label, ''));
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
  if p_compare_at_price_millimes is not null
     and (p_compare_at_price_millimes <= p_price_millimes or p_compare_at_price_millimes > 10000000) then
    return jsonb_build_object('status', 'invalid', 'field', 'compare_at_price_millimes');
  end if;
  if char_length(v_promo) > 40 then
    return jsonb_build_object('status', 'invalid', 'field', 'promo_label');
  end if;
  if char_length(v_path) not between 1 and 200 then
    return jsonb_build_object('status', 'invalid', 'field', 'storage_path');
  end if;
  if p_mime_type is null or p_mime_type not in ('image/png', 'image/jpeg') then
    return jsonb_build_object('status', 'invalid', 'field', 'mime_type');
  end if;

  insert into public.shop_products (
    id, title, description, category, format, price_millimes,
    compare_at_price_millimes, promo_label, storage_path, mime_type, active
  )
  values (
    coalesce(p_id, gen_random_uuid()),
    v_title, v_desc, v_cat, v_fmt, p_price_millimes,
    p_compare_at_price_millimes, v_promo, v_path, p_mime_type, true
  )
  returning * into v_row;

  insert into public.shop_product_images (product_id, storage_path, mime_type, position)
  values (v_row.id, v_row.storage_path, v_row.mime_type, 0);

  return jsonb_build_object(
    'status', 'ok',
    'product', jsonb_build_object(
      'id', v_row.id,
      'title', v_row.title,
      'description', v_row.description,
      'category', v_row.category,
      'format', v_row.format,
      'price_millimes', v_row.price_millimes,
      'compare_at_price_millimes', v_row.compare_at_price_millimes,
      'promo_label', v_row.promo_label,
      'storage_path', v_row.storage_path,
      'mime_type', v_row.mime_type,
      'active', v_row.active,
      'created_at', v_row.created_at
    )
  );
end;
$$;

drop function if exists public.admin_update_shop_product(uuid, text, text, text, text, integer);

create or replace function public.admin_update_shop_product(
  p_id                        uuid,
  p_title                     text,
  p_description               text,
  p_category                  text,
  p_format                    text,
  p_price_millimes            integer,
  p_compare_at_price_millimes integer default null,
  p_promo_label               text default ''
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
  v_promo text := btrim(coalesce(p_promo_label, ''));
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
  if p_compare_at_price_millimes is not null
     and (p_compare_at_price_millimes <= p_price_millimes or p_compare_at_price_millimes > 10000000) then
    return jsonb_build_object('status', 'invalid', 'field', 'compare_at_price_millimes');
  end if;
  if char_length(v_promo) > 40 then
    return jsonb_build_object('status', 'invalid', 'field', 'promo_label');
  end if;

  update public.shop_products
     set title = v_title,
         description = v_desc,
         category = v_cat,
         format = v_fmt,
         price_millimes = p_price_millimes,
         compare_at_price_millimes = p_compare_at_price_millimes,
         promo_label = v_promo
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
      'compare_at_price_millimes', v_row.compare_at_price_millimes,
      'promo_label', v_row.promo_label,
      'storage_path', v_row.storage_path,
      'mime_type', v_row.mime_type,
      'active', v_row.active,
      'created_at', v_row.created_at
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Update create_shop_order & create_shop_custom_bundle_order with server-side
--    shipping (8000 millimes default, 0 when >=2 packs or subtotal-discount >= 42000)
--    and Trio pack offer (-10% when format='Pack' and quantity >= 3).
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
  v_prod           public.shop_products%rowtype;
  v_name           text := btrim(coalesce(p_customer_name, ''));
  v_phone          text := btrim(coalesce(p_customer_phone, ''));
  v_gov            text := btrim(coalesce(p_governorate, ''));
  v_addr           text := btrim(coalesce(p_address, ''));
  v_notes          text := btrim(coalesce(p_notes, ''));
  v_subtotal       integer;
  v_discount       integer;
  v_after_discount integer;
  v_shipping       integer;
  v_total          integer;
  v_alphabet       constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes          bytea;
  v_ref            text;
  v_order          public.shop_orders%rowtype;
  v_attempt        integer;
  v_i              integer;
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

  v_subtotal := v_prod.price_millimes * p_quantity;

  -- Trio pack offer: -10% when ordering 3+ units of a Pack product.
  if v_prod.format = 'Pack' and p_quantity >= 3 then
    v_discount := (v_subtotal * 10) / 100;
  else
    v_discount := 0;
  end if;

  v_after_discount := v_subtotal - v_discount;

  -- Free shipping when 2+ packs OR net subtotal >= 42 DT (42000 millimes); else 8 DT.
  if (v_prod.format = 'Pack' and p_quantity >= 2) or v_after_discount >= 42000 then
    v_shipping := 0;
  else
    v_shipping := 8000;
  end if;

  v_total := v_after_discount + v_shipping;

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
        subtotal_millimes,
        discount_millimes,
        shipping_millimes,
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
        v_subtotal,
        v_discount,
        v_shipping,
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
          'subtotal_millimes', v_order.subtotal_millimes,
          'discount_millimes', v_order.discount_millimes,
          'shipping_millimes', v_order.shipping_millimes,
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
        null;
    end;
  end loop;

  raise exception 'Could not allocate unique shop order reference';
end;
$$;

create or replace function public.create_shop_custom_bundle_order(
  p_items          jsonb,
  p_bundle_format  text,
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
  v_fmt            text := btrim(coalesce(p_bundle_format, ''));
  v_name           text := btrim(coalesce(p_customer_name, ''));
  v_phone          text := btrim(coalesce(p_customer_phone, ''));
  v_gov            text := btrim(coalesce(p_governorate, ''));
  v_addr           text := btrim(coalesce(p_address, ''));
  v_notes          text := btrim(coalesce(p_notes, ''));
  v_elem           jsonb;
  v_pid_raw        text;
  v_pid            uuid;
  v_qty_raw        text;
  v_qty            integer;
  v_prod           public.shop_products%rowtype;
  v_item_count     integer := 0;
  v_subtotal       integer := 0;
  v_discount       integer := 0;
  v_after_discount integer := 0;
  v_shipping       integer := 0;
  v_total          integer := 0;
  v_snapshot       jsonb := '[]'::jsonb;
  v_seen           uuid[] := array[]::uuid[];
  v_alphabet       constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes          bytea;
  v_ref            text;
  v_bundle         public.shop_custom_bundles%rowtype;
  v_attempt        integer;
  v_i              integer;
begin
  if v_fmt not in ('A4', 'A3', 'A5') then
    return jsonb_build_object('status', 'invalid', 'field', 'bundle_format');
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

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then
    return jsonb_build_object('status', 'invalid', 'field', 'items');
  end if;

  for v_elem in select value from jsonb_array_elements(p_items)
  loop
    v_pid_raw := btrim(coalesce(v_elem->>'product_id', ''));
    v_qty_raw := btrim(coalesce(v_elem->>'quantity', ''));
    if v_pid_raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or v_qty_raw !~ '^[0-9]+$' then
      return jsonb_build_object('status', 'invalid', 'field', 'items');
    end if;

    v_pid := v_pid_raw::uuid;
    v_qty := v_qty_raw::integer;
    if v_qty not between 1 and 5 then
      return jsonb_build_object('status', 'invalid', 'field', 'items');
    end if;
    if v_pid = any(v_seen) then
      return jsonb_build_object('status', 'invalid', 'field', 'items');
    end if;
    v_seen := array_append(v_seen, v_pid);

    select * into v_prod
      from public.shop_products
     where id = v_pid
       and active = true;
    if not found then
      return jsonb_build_object('status', 'product_unavailable', 'product_id', v_pid);
    end if;

    v_item_count := v_item_count + v_qty;
    v_subtotal := v_subtotal + (v_prod.price_millimes * v_qty);
    v_snapshot := v_snapshot || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_prod.id,
        'title', v_prod.title,
        'format', v_prod.format,
        'quantity', v_qty,
        'unit_price_millimes', v_prod.price_millimes
      )
    );
  end loop;

  if v_item_count not between 2 and 12 then
    return jsonb_build_object('status', 'invalid', 'field', 'item_count');
  end if;

  if v_item_count >= 5 then
    v_discount := (v_subtotal * 15) / 100;
  elsif v_item_count >= 3 then
    v_discount := (v_subtotal * 10) / 100;
  else
    v_discount := 0;
  end if;

  v_after_discount := v_subtotal - v_discount;

  -- Free shipping when net subtotal >= 42 DT (42000 millimes); else 8 DT.
  if v_after_discount >= 42000 then
    v_shipping := 0;
  else
    v_shipping := 8000;
  end if;

  v_total := v_after_discount + v_shipping;

  for v_attempt in 1..5 loop
    v_bytes := gen_random_bytes(6);
    v_ref := 'ATH-';
    for v_i in 0..5 loop
      v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
    end loop;

    begin
      insert into public.shop_custom_bundles (
        reference,
        bundle_format,
        item_count,
        items_snapshot,
        subtotal_millimes,
        discount_millimes,
        shipping_millimes,
        total_millimes,
        customer_name,
        customer_phone,
        governorate,
        address,
        notes
      )
      values (
        v_ref,
        v_fmt,
        v_item_count,
        v_snapshot,
        v_subtotal,
        v_discount,
        v_shipping,
        v_total,
        v_name,
        v_phone,
        v_gov,
        v_addr,
        v_notes
      )
      returning * into v_bundle;

      return jsonb_build_object(
        'status', 'ok',
        'bundle', jsonb_build_object(
          'id', v_bundle.id,
          'reference', v_bundle.reference,
          'bundle_format', v_bundle.bundle_format,
          'item_count', v_bundle.item_count,
          'items_snapshot', v_bundle.items_snapshot,
          'subtotal_millimes', v_bundle.subtotal_millimes,
          'discount_millimes', v_bundle.discount_millimes,
          'shipping_millimes', v_bundle.shipping_millimes,
          'total_millimes', v_bundle.total_millimes,
          'customer_name', v_bundle.customer_name,
          'customer_phone', v_bundle.customer_phone,
          'governorate', v_bundle.governorate,
          'address', v_bundle.address,
          'notes', v_bundle.notes,
          'status', v_bundle.status,
          'alert_sent', v_bundle.alert_sent,
          'created_at', v_bundle.created_at
        )
      );
    exception
      when unique_violation then
        null;
    end;
  end loop;

  raise exception 'Could not allocate unique custom bundle reference';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Non-PII order & bundle financial summaries for PRG confirmation pages.
-- ---------------------------------------------------------------------------
create or replace function public.get_shop_order_summary(
  p_reference  text,
  p_product_id uuid
) returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'status', 'ok',
        'summary', jsonb_build_object(
          'reference', o.reference,
          'quantity', o.quantity,
          'subtotal_millimes', o.subtotal_millimes,
          'discount_millimes', o.discount_millimes,
          'shipping_millimes', o.shipping_millimes,
          'total_millimes', o.total_millimes
        )
      )
        from public.shop_orders o
       where o.reference = p_reference
         and o.product_id = p_product_id
       limit 1
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

create or replace function public.get_shop_custom_bundle_summary(
  p_reference text
) returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'status', 'ok',
        'summary', jsonb_build_object(
          'reference', b.reference,
          'item_count', b.item_count,
          'bundle_format', b.bundle_format,
          'subtotal_millimes', b.subtotal_millimes,
          'discount_millimes', b.discount_millimes,
          'shipping_millimes', b.shipping_millimes,
          'total_millimes', b.total_millimes
        )
      )
        from public.shop_custom_bundles b
       where b.reference = p_reference
       limit 1
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

-- ---------------------------------------------------------------------------
-- 7. Update read RPCs (list_active_shop_products, get_shop_product,
--    get_shop_product_gallery, admin_overview) with promo & shipping fields.
-- ---------------------------------------------------------------------------
create or replace function public.list_active_shop_products(
  p_category text default null
) returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with img_counts as (
    select product_id, count(*)::integer as n
      from public.shop_product_images
     group by product_id
  ),
  rows as (
    select p.id,
           p.title,
           p.description,
           p.category,
           p.format,
           p.price_millimes,
           p.compare_at_price_millimes,
           p.promo_label,
           p.mime_type,
           p.created_at,
           greatest(coalesce(ic.n, 1), 1) as image_count
      from public.shop_products p
      left join img_counts ic on ic.product_id = p.id
     where p.active = true
       and (
         nullif(btrim(coalesce(p_category, '')), '') is null
         or p.category = btrim(p_category)
       )
     order by p.created_at desc, lower(p.title) asc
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
        'compare_at_price_millimes', compare_at_price_millimes,
        'promo_label', promo_label,
        'mime_type', mime_type,
        'image_count', image_count,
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
          'compare_at_price_millimes', p.compare_at_price_millimes,
          'promo_label', p.promo_label,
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

create or replace function public.get_shop_product_gallery(p_product_id uuid)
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
          'compare_at_price_millimes', p.compare_at_price_millimes,
          'promo_label', p.promo_label,
          'storage_path', p.storage_path,
          'mime_type', p.mime_type,
          'active', p.active,
          'created_at', p.created_at
        ),
        'images', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', i.id,
              'storage_path', i.storage_path,
              'mime_type', i.mime_type,
              'position', i.position,
              'created_at', i.created_at
            )
            order by i.position asc, i.created_at asc
          )
          from public.shop_product_images i
          where i.product_id = p.id
        ), '[]'::jsonb)
      )
        from public.shop_products p
       where p.id = p_product_id
    ),
    jsonb_build_object('status', 'not_found')
  );
$$;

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
  shop_product_img_agg as (
    select product_id,
           count(*)::integer as image_count,
           jsonb_agg(
             jsonb_build_object('id', id, 'position', position)
             order by position asc, created_at asc
           ) as images
      from public.shop_product_images
     group by product_id
  ),
  shop_product_rows as (
    select p.id,
           p.title,
           p.description,
           p.category,
           p.format,
           p.price_millimes,
           p.compare_at_price_millimes,
           p.promo_label,
           p.storage_path,
           p.mime_type,
           p.active,
           p.created_at,
           coalesce(ia.image_count, 1) as image_count,
           coalesce(ia.images, '[]'::jsonb) as images
      from public.shop_products p
      left join shop_product_img_agg ia on ia.product_id = p.id
     order by p.active desc, p.created_at desc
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
           subtotal_millimes,
           discount_millimes,
           shipping_millimes,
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
  ),
  shop_bundle_rows as (
    select id,
           reference,
           bundle_format,
           item_count,
           items_snapshot,
           subtotal_millimes,
           discount_millimes,
           shipping_millimes,
           total_millimes,
           customer_name,
           customer_phone,
           governorate,
           address,
           notes,
           status,
           alert_sent,
           created_at
      from public.shop_custom_bundles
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
          'compare_at_price_millimes', compare_at_price_millimes,
          'promo_label', promo_label,
          'storage_path', storage_path,
          'mime_type', mime_type,
          'active', active,
          'image_count', image_count,
          'images', images,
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
          'subtotal_millimes', subtotal_millimes,
          'discount_millimes', discount_millimes,
          'shipping_millimes', shipping_millimes,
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
    ), '[]'::jsonb),
    'shop_custom_bundles', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'reference', reference,
          'bundle_format', bundle_format,
          'item_count', item_count,
          'items_snapshot', items_snapshot,
          'subtotal_millimes', subtotal_millimes,
          'discount_millimes', discount_millimes,
          'shipping_millimes', shipping_millimes,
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
      from shop_bundle_rows
    ), '[]'::jsonb)
  );
$$;

-- Server only.
revoke all on function public.admin_delete_shop_product(uuid) from public, anon, authenticated;
revoke all on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.admin_update_shop_product(uuid, text, text, text, text, integer, integer, text) from public, anon, authenticated;
revoke all on function public.create_shop_order(uuid, integer, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_shop_order_summary(text, uuid) from public, anon, authenticated;
revoke all on function public.get_shop_custom_bundle_summary(text) from public, anon, authenticated;
revoke all on function public.list_active_shop_products(text) from public, anon, authenticated;
revoke all on function public.get_shop_product(uuid) from public, anon, authenticated;
revoke all on function public.get_shop_product_gallery(uuid) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_delete_shop_product(uuid) to service_role;
grant execute on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text, integer, text) to service_role;
grant execute on function public.admin_update_shop_product(uuid, text, text, text, text, integer, integer, text) to service_role;
grant execute on function public.create_shop_order(uuid, integer, text, text, text, text, text) to service_role;
grant execute on function public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text) to service_role;
grant execute on function public.get_shop_order_summary(text, uuid) to service_role;
grant execute on function public.get_shop_custom_bundle_summary(text) to service_role;
grant execute on function public.list_active_shop_products(text) to service_role;
grant execute on function public.get_shop_product(uuid) to service_role;
grant execute on function public.get_shop_product_gallery(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
