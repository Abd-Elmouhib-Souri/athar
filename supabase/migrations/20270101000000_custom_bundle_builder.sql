-- Build-Your-Own-Pack custom bundle configurator (5 / 10 / 15 sheets):
-- 1. Sheet-level metadata (title, universe) on public.shop_product_images +
--    expanded universe categories on public.shop_products.
-- 2. Pack tier columns & constraints on public.shop_custom_bundles (5 -> 18 DT,
--    10 -> 29 DT, 15 -> 45 DT with free shipping) and 44 DT free shipping rule.
-- 3. RPCs: list_active_shop_sheets, admin_update_shop_product_image_meta,
--    updated create_shop_custom_bundle_order, create_shop_order,
--    get_shop_custom_bundle_summary, get_shop_product_gallery, admin_overview.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Expand shop_products.category to include custom-pack universes cleanly
--    while keeping all existing categories valid.
-- ---------------------------------------------------------------------------
do $$
declare
  v_con text;
begin
  for v_con in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.shop_products'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%category%'
  loop
    execute format('alter table public.shop_products drop constraint %I', v_con);
  end loop;

  alter table public.shop_products
    add constraint shop_products_category_check
    check (category in ('velours', 'cafe_chill', 'cozy', 'educatif', 'mandala', 'tunisie', 'pack', 'autre'));
end $$;

-- ---------------------------------------------------------------------------
-- 2. Add optional sheet-level title & universe on public.shop_product_images.
-- ---------------------------------------------------------------------------
alter table public.shop_product_images
  add column if not exists title    text not null default '',
  add column if not exists universe text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_product_images_title_len') then
    alter table public.shop_product_images
      add constraint shop_product_images_title_len
      check (char_length(title) <= 100);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'shop_product_images_universe_check') then
    alter table public.shop_product_images
      add constraint shop_product_images_universe_check
      check (universe in ('', 'velours', 'cafe_chill', 'cozy', 'educatif'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Evolve public.shop_custom_bundles for 5 / 10 / 15-sheet pack tiers.
--    Keep item_count between 2 and 15 at table level so pre-existing historical
--    rows stay valid; RPC strictly enforces (5, 10, 15) for new orders.
-- ---------------------------------------------------------------------------
do $$
declare
  v_con text;
begin
  for v_con in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.shop_custom_bundles'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%item_count%'
  loop
    execute format('alter table public.shop_custom_bundles drop constraint %I', v_con);
  end loop;

  alter table public.shop_custom_bundles
    add constraint shop_custom_bundles_item_count_check
    check (item_count between 2 and 15);
end $$;

alter table public.shop_custom_bundles
  add column if not exists tier_code text not null default 'legacy';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_custom_bundles_tier_code_check') then
    alter table public.shop_custom_bundles
      add constraint shop_custom_bundles_tier_code_check
      check (tier_code in ('decouverte', 'duo', 'atelier', 'legacy'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Update admin_create_shop_product & admin_update_shop_product with the
--    expanded category list.
-- ---------------------------------------------------------------------------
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
  if v_cat not in ('velours', 'cafe_chill', 'cozy', 'educatif', 'mandala', 'tunisie', 'pack', 'autre') then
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
  if v_cat not in ('velours', 'cafe_chill', 'cozy', 'educatif', 'mandala', 'tunisie', 'pack', 'autre') then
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
-- 5. Admin helper to name and categorize individual sheets inside a pack.
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_shop_product_image_meta(
  p_product_id uuid,
  p_image_id   uuid,
  p_title      text,
  p_universe   text default ''
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_univ  text := btrim(coalesce(p_universe, ''));
begin
  if char_length(v_title) > 100 then
    return jsonb_build_object('status', 'invalid', 'field', 'title');
  end if;
  if v_univ not in ('', 'velours', 'cafe_chill', 'cozy', 'educatif') then
    return jsonb_build_object('status', 'invalid', 'field', 'universe');
  end if;

  update public.shop_product_images
     set title = v_title,
         universe = v_univ
   where id = p_image_id
     and product_id = p_product_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. list_active_shop_sheets: unfolds every sheet in shop_product_images of
--    active shop products for the sheet-by-sheet custom pack builder.
-- ---------------------------------------------------------------------------
create or replace function public.list_active_shop_sheets()
returns jsonb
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
  sheets as (
    select i.id as image_id,
           p.id as product_id,
           p.title as product_title,
           i.position,
           case
             when nullif(btrim(i.title), '') is not null then btrim(i.title)
             when coalesce(ic.n, 1) > 1 then p.title || ' — Planche ' || (i.position + 1)
             else p.title
           end as title,
           case
             when nullif(btrim(i.universe), '') is not null then btrim(i.universe)
             when p.category in ('velours', 'cafe_chill', 'cozy', 'educatif') then p.category
             when lower(p.title) ~ 'velours' then 'velours'
             when lower(p.title) ~ 'caf[eé]|chill|barista|terrasse' then 'cafe_chill'
             when lower(p.title) ~ '[eé]ducatif|enfant|alphabet|chiffre' then 'educatif'
             when p.category = 'mandala' or lower(p.title) ~ 'cozy|cosy|mandala|douceur' then 'cozy'
             else 'cozy'
           end as universe,
           p.created_at as product_created_at,
           i.created_at as image_created_at
      from public.shop_product_images i
      join public.shop_products p on p.id = i.product_id
      left join img_counts ic on ic.product_id = p.id
     where p.active = true
     order by p.created_at desc, i.position asc, i.created_at asc
     limit 200
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'image_id', image_id,
        'product_id', product_id,
        'product_title', product_title,
        'position', position,
        'title', title,
        'universe', universe
      )
    ),
    '[]'::jsonb
  )
  from sheets;
$$;

-- ---------------------------------------------------------------------------
-- 7. Harmonize create_shop_order free shipping threshold at 44 DT (44000).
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

  -- Free shipping when 2+ packs OR net subtotal >= 44 DT (44000 millimes); else 8 DT.
  if (v_prod.format = 'Pack' and p_quantity >= 2) or v_after_discount >= 44000 then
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

-- ---------------------------------------------------------------------------
-- 8. Update create_shop_custom_bundle_order for fixed pack tiers:
--    - 5 sheets  (Pack Découverte) : 18 DT + 8 DT shipping = 26 DT
--    - 10 sheets (Pack Duo)        : 29 DT + 8 DT shipping = 37 DT
--    - 15 sheets (Pack Atelier)    : 45 DT + 0 DT shipping = 45 DT
--    Accepts individual sheet image_id (or fallback product_id -> cover sheet).
-- ---------------------------------------------------------------------------
drop function if exists public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text);

create or replace function public.create_shop_custom_bundle_order(
  p_items          jsonb,
  p_bundle_format  text,
  p_customer_name  text,
  p_customer_phone text,
  p_governorate    text,
  p_address        text,
  p_notes          text default '',
  p_pack_size      integer default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_fmt          text := btrim(coalesce(p_bundle_format, ''));
  v_name         text := btrim(coalesce(p_customer_name, ''));
  v_phone        text := btrim(coalesce(p_customer_phone, ''));
  v_gov          text := btrim(coalesce(p_governorate, ''));
  v_addr         text := btrim(coalesce(p_address, ''));
  v_notes        text := btrim(coalesce(p_notes, ''));
  v_elem         jsonb;
  v_img_id_raw   text;
  v_pid_raw      text;
  v_img_id       uuid;
  v_pid          uuid;
  v_qty_raw      text;
  v_qty          integer;
  v_sheet_title  text;
  v_sheet_univ   text;
  v_prod_id      uuid;
  v_img_count    integer;
  v_item_count   integer := 0;
  v_tier_code    text;
  v_subtotal     integer := 0;
  v_discount     integer := 0;
  v_shipping     integer := 0;
  v_total        integer := 0;
  v_snapshot     jsonb := '[]'::jsonb;
  v_seen         uuid[] := array[]::uuid[];
  v_alphabet     constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes        bytea;
  v_ref          text;
  v_bundle       public.shop_custom_bundles%rowtype;
  v_attempt      integer;
  v_i            integer;
begin
  if v_fmt not in ('A4', 'A3', 'A5') then
    return jsonb_build_object('status', 'invalid', 'field', 'bundle_format');
  end if;
  if p_pack_size is not null and p_pack_size not in (5, 10, 15) then
    return jsonb_build_object('status', 'invalid', 'field', 'pack_size');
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
    v_img_id_raw := btrim(coalesce(v_elem->>'image_id', ''));
    v_pid_raw    := btrim(coalesce(v_elem->>'product_id', ''));
    v_qty_raw    := btrim(coalesce(v_elem->>'quantity', ''));

    if v_qty_raw !~ '^[0-9]+$' then
      return jsonb_build_object('status', 'invalid', 'field', 'items');
    end if;
    v_qty := v_qty_raw::integer;
    if v_qty not between 1 and 15 then
      return jsonb_build_object('status', 'invalid', 'field', 'items');
    end if;

    if v_img_id_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_img_id := v_img_id_raw::uuid;
      if v_img_id = any(v_seen) then
        return jsonb_build_object('status', 'invalid', 'field', 'items');
      end if;
      v_seen := array_append(v_seen, v_img_id);

      select p.id,
             (select count(*)::integer from public.shop_product_images si where si.product_id = p.id),
             case
               when nullif(btrim(i.title), '') is not null then btrim(i.title)
               when (select count(*) from public.shop_product_images si where si.product_id = p.id) > 1
                 then p.title || ' — Planche ' || (i.position + 1)
               else p.title
             end,
             coalesce(nullif(btrim(i.universe), ''), p.category)
        into v_prod_id, v_img_count, v_sheet_title, v_sheet_univ
        from public.shop_product_images i
        join public.shop_products p on p.id = i.product_id
       where i.id = v_img_id
         and p.active = true;

      if not found then
        return jsonb_build_object('status', 'product_unavailable', 'image_id', v_img_id);
      end if;
    elsif v_pid_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_pid := v_pid_raw::uuid;
      select i.id,
             p.id,
             coalesce(nullif(btrim(i.title), ''), p.title),
             coalesce(nullif(btrim(i.universe), ''), p.category)
        into v_img_id, v_prod_id, v_sheet_title, v_sheet_univ
        from public.shop_products p
        join public.shop_product_images i on i.product_id = p.id
       where p.id = v_pid
         and p.active = true
       order by i.position asc, i.created_at asc
       limit 1;

      if not found then
        return jsonb_build_object('status', 'product_unavailable', 'product_id', v_pid);
      end if;
      if v_img_id = any(v_seen) then
        return jsonb_build_object('status', 'invalid', 'field', 'items');
      end if;
      v_seen := array_append(v_seen, v_img_id);
    else
      return jsonb_build_object('status', 'invalid', 'field', 'items');
    end if;

    v_item_count := v_item_count + v_qty;
    v_snapshot := v_snapshot || jsonb_build_array(
      jsonb_build_object(
        'image_id', v_img_id,
        'product_id', v_prod_id,
        'title', v_sheet_title,
        'universe', v_sheet_univ,
        'format', v_fmt,
        'quantity', v_qty,
        'unit_price_millimes', 0
      )
    );
  end loop;

  if v_item_count not in (5, 10, 15) then
    return jsonb_build_object('status', 'invalid', 'field', 'item_count');
  end if;
  if p_pack_size is not null and v_item_count <> p_pack_size then
    return jsonb_build_object('status', 'invalid', 'field', 'item_count');
  end if;

  if v_item_count = 5 then
    v_tier_code := 'decouverte';
    v_subtotal  := 18000;
    v_shipping  := 8000;
  elsif v_item_count = 10 then
    v_tier_code := 'duo';
    v_subtotal  := 29000;
    v_shipping  := 8000;
  else
    v_tier_code := 'atelier';
    v_subtotal  := 45000;
    v_shipping  := 0;
  end if;

  v_discount := 0;
  v_total := v_subtotal - v_discount + v_shipping;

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
        tier_code,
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
        v_tier_code,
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
          'tier_code', v_bundle.tier_code,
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
-- 9. Update get_shop_custom_bundle_summary, get_shop_product_gallery, admin_overview.
-- ---------------------------------------------------------------------------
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
          'tier_code', b.tier_code,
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
              'title', i.title,
              'universe', i.universe,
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
             jsonb_build_object(
               'id', id,
               'title', title,
               'universe', universe,
               'position', position
             )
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
           coalesce(img_agg.image_count, 1) as image_count,
           coalesce(img_agg.images, '[]'::jsonb) as images
      from public.shop_products p
      left join shop_product_img_agg img_agg on img_agg.product_id = p.id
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
           tier_code,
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
          'tier_code', tier_code,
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
revoke all on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.admin_update_shop_product(uuid, text, text, text, text, integer, integer, text) from public, anon, authenticated;
revoke all on function public.admin_update_shop_product_image_meta(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.list_active_shop_sheets() from public, anon, authenticated;
revoke all on function public.create_shop_order(uuid, integer, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.get_shop_custom_bundle_summary(text) from public, anon, authenticated;
revoke all on function public.get_shop_product_gallery(uuid) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text, integer, text) to service_role;
grant execute on function public.admin_update_shop_product(uuid, text, text, text, text, integer, integer, text) to service_role;
grant execute on function public.admin_update_shop_product_image_meta(uuid, uuid, text, text) to service_role;
grant execute on function public.list_active_shop_sheets() to service_role;
grant execute on function public.create_shop_order(uuid, integer, text, text, text, text, text) to service_role;
grant execute on function public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text, integer) to service_role;
grant execute on function public.get_shop_custom_bundle_summary(text) to service_role;
grant execute on function public.get_shop_product_gallery(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
