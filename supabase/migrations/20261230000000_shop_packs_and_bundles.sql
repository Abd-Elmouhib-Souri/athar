-- Tranche 11: Multi-image shop packs (shop_product_images) and client-composed
-- custom bundles (shop_custom_bundles) with server-computed tiered pricing,
-- COD lifecycle, and admin_overview integration.
-- Idempotent migration; safe to validate inside BEGIN; ... ROLLBACK;.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. public.shop_product_images (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.shop_product_images (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.shop_products(id) on delete cascade,
  storage_path text not null check (char_length(btrim(storage_path)) between 1 and 200),
  mime_type    text not null check (mime_type in ('image/png', 'image/jpeg')),
  position     integer not null default 0 check (position >= 0),
  created_at   timestamptz not null default now()
);

grant select, insert, update, delete on public.shop_product_images to service_role;
revoke all on public.shop_product_images from public, anon, authenticated;
alter table public.shop_product_images enable row level security;

create index if not exists shop_product_images_product_pos_idx
  on public.shop_product_images (product_id, position asc, created_at asc);

-- Idempotent backfill: ensure every existing shop product has a cover row at position 0.
insert into public.shop_product_images (product_id, storage_path, mime_type, position)
select p.id, p.storage_path, p.mime_type, 0
  from public.shop_products p
 where not exists (
   select 1
     from public.shop_product_images i
    where i.product_id = p.id
 );

-- ---------------------------------------------------------------------------
-- 2. public.shop_custom_bundles (RLS enabled, no public policies, service_role only).
-- ---------------------------------------------------------------------------
create table if not exists public.shop_custom_bundles (
  id                uuid primary key default gen_random_uuid(),
  reference         text not null unique check (reference ~ '^ATH-[A-Z0-9]{6}$'),
  bundle_format     text not null check (bundle_format in ('A4', 'A3', 'A5')),
  item_count        integer not null check (item_count between 2 and 12),
  items_snapshot    jsonb not null
                      check (jsonb_typeof(items_snapshot) = 'array' and jsonb_array_length(items_snapshot) >= 1),
  subtotal_millimes integer not null check (subtotal_millimes > 0),
  discount_millimes integer not null default 0 check (discount_millimes >= 0),
  total_millimes    integer not null check (total_millimes > 0),
  customer_name     text not null check (char_length(btrim(customer_name)) between 2 and 100),
  customer_phone    text not null check (customer_phone ~ '^\+216[2-9][0-9]{7}$'),
  governorate       text not null check (governorate in (
                      'Ariana', 'Béja', 'Ben Arous', 'Bizerte', 'Gabès', 'Gafsa',
                      'Jendouba', 'Kairouan', 'Kasserine', 'Kébili', 'La Manouba', 'Le Kef',
                      'Mahdia', 'Médenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bouzid',
                      'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan'
                    )),
  address           text not null check (char_length(btrim(address)) between 5 and 300),
  notes             text not null default '' check (char_length(notes) <= 300),
  status            text not null default 'pending'
                      check (status in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  alert_sent        boolean not null default false,
  created_at        timestamptz not null default now()
);

grant select, insert, update, delete on public.shop_custom_bundles to service_role;
revoke all on public.shop_custom_bundles from public, anon, authenticated;
alter table public.shop_custom_bundles enable row level security;

create index if not exists shop_custom_bundles_created_idx
  on public.shop_custom_bundles (created_at desc);

create index if not exists shop_custom_bundles_status_created_idx
  on public.shop_custom_bundles (status, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Keep admin_create_shop_product synchronized with shop_product_images
--    so every new product automatically gets its cover image at position 0.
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
      'storage_path', v_row.storage_path,
      'mime_type', v_row.mime_type,
      'active', v_row.active,
      'created_at', v_row.created_at
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Multi-image gallery management RPCs.
-- ---------------------------------------------------------------------------
create or replace function public.admin_add_shop_product_images(
  p_product_id uuid,
  p_images     jsonb
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing integer;
  v_incoming integer;
  v_next_pos integer;
  v_elem     jsonb;
  v_img_id   uuid;
  v_path     text;
  v_mime     text;
begin
  perform 1 from public.shop_products where id = p_product_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if p_images is null or jsonb_typeof(p_images) <> 'array' then
    return jsonb_build_object('status', 'invalid', 'field', 'images');
  end if;

  v_incoming := jsonb_array_length(p_images);
  if v_incoming < 1 or v_incoming > 12 then
    return jsonb_build_object('status', 'invalid', 'field', 'images');
  end if;

  select count(*)::integer, coalesce(max(position) + 1, 0)
    into v_existing, v_next_pos
    from public.shop_product_images
   where product_id = p_product_id;

  if v_existing + v_incoming > 12 then
    return jsonb_build_object('status', 'too_many_images', 'max', 12, 'existing', v_existing);
  end if;

  for v_elem in select value from jsonb_array_elements(p_images)
  loop
    v_path := btrim(coalesce(v_elem->>'storage_path', ''));
    v_mime := btrim(coalesce(v_elem->>'mime_type', ''));
    if char_length(v_path) not between 1 and 200 or v_mime not in ('image/png', 'image/jpeg') then
      return jsonb_build_object('status', 'invalid', 'field', 'images');
    end if;

    v_img_id := case
      when nullif(btrim(coalesce(v_elem->>'id', '')), '') is not null
        and (v_elem->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (v_elem->>'id')::uuid
      else gen_random_uuid()
    end;

    insert into public.shop_product_images (id, product_id, storage_path, mime_type, position)
    values (v_img_id, p_product_id, v_path, v_mime, v_next_pos);

    v_next_pos := v_next_pos + 1;
  end loop;

  return jsonb_build_object(
    'status', 'ok',
    'added', v_incoming,
    'total', v_existing + v_incoming
  );
end;
$$;

create or replace function public.admin_reorder_or_delete_shop_product_image(
  p_product_id uuid,
  p_image_id   uuid,
  p_action     text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_img    public.shop_product_images%rowtype;
  v_cover  public.shop_product_images%rowtype;
  v_count  integer;
begin
  perform 1 from public.shop_products where id = p_product_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if p_action is null or p_action not in ('delete', 'set_cover') then
    return jsonb_build_object('status', 'invalid', 'field', 'action');
  end if;

  select * into v_img
    from public.shop_product_images
   where id = p_image_id
     and product_id = p_product_id;
  if not found then
    return jsonb_build_object('status', 'image_not_found');
  end if;

  if p_action = 'delete' then
    select count(*)::integer into v_count
      from public.shop_product_images
     where product_id = p_product_id;
    if v_count <= 1 then
      return jsonb_build_object('status', 'cannot_delete_last');
    end if;

    delete from public.shop_product_images where id = p_image_id;

    -- Re-normalize remaining positions to 0..N-1.
    with ordered as (
      select id, row_number() over (order by position asc, created_at asc, id asc) - 1 as new_pos
        from public.shop_product_images
       where product_id = p_product_id
    )
    update public.shop_product_images i
       set position = o.new_pos
      from ordered o
     where i.id = o.id;

    select * into v_cover
      from public.shop_product_images
     where product_id = p_product_id
     order by position asc, created_at asc
     limit 1;

    update public.shop_products
       set storage_path = v_cover.storage_path,
           mime_type = v_cover.mime_type
     where id = p_product_id;

    return jsonb_build_object(
      'status', 'ok',
      'action', 'delete',
      'deleted_storage_path', v_img.storage_path,
      'cover_image_id', v_cover.id
    );
  end if;

  -- Action: set_cover -> move selected image to position 0, others to 1..N-1,
  -- and synchronize shop_products.storage_path / mime_type.
  with ordered as (
    select id,
           case when id = p_image_id then 0
                else row_number() over (
                  order by (id = p_image_id) desc, position asc, created_at asc, id asc
                ) - 1
           end as new_pos
      from public.shop_product_images
     where product_id = p_product_id
  )
  update public.shop_product_images i
     set position = o.new_pos
    from ordered o
   where i.id = o.id;

  update public.shop_products
     set storage_path = v_img.storage_path,
         mime_type = v_img.mime_type
   where id = p_product_id;

  return jsonb_build_object(
    'status', 'ok',
    'action', 'set_cover',
    'cover_image_id', p_image_id
  );
end;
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

-- ---------------------------------------------------------------------------
-- 5. Update list_active_shop_products to include image_count.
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
        'mime_type', mime_type,
        'image_count', image_count,
        'created_at', created_at
      )
    ),
    '[]'::jsonb
  )
  from rows;
$$;

-- ---------------------------------------------------------------------------
-- 6. Custom bundle COD order creation, alert tracking, and status lifecycle.
--    Server-side tiered discount: 0% for 2 items, 10% for 3-4 items, 15% for 5+ items.
-- ---------------------------------------------------------------------------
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
  v_fmt        text := btrim(coalesce(p_bundle_format, ''));
  v_name       text := btrim(coalesce(p_customer_name, ''));
  v_phone      text := btrim(coalesce(p_customer_phone, ''));
  v_gov        text := btrim(coalesce(p_governorate, ''));
  v_addr       text := btrim(coalesce(p_address, ''));
  v_notes      text := btrim(coalesce(p_notes, ''));
  v_elem       jsonb;
  v_pid_raw    text;
  v_pid        uuid;
  v_qty_raw    text;
  v_qty        integer;
  v_prod       public.shop_products%rowtype;
  v_item_count integer := 0;
  v_subtotal   integer := 0;
  v_discount   integer := 0;
  v_total      integer := 0;
  v_snapshot   jsonb := '[]'::jsonb;
  v_seen       uuid[] := array[]::uuid[];
  v_alphabet   constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes      bytea;
  v_ref        text;
  v_bundle     public.shop_custom_bundles%rowtype;
  v_attempt    integer;
  v_i          integer;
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

  -- Tiered bundle discount computed strictly server-side in integer millimes.
  if v_item_count >= 5 then
    v_discount := (v_subtotal * 15) / 100;
  elsif v_item_count >= 3 then
    v_discount := (v_subtotal * 10) / 100;
  else
    v_discount := 0;
  end if;
  v_total := v_subtotal - v_discount;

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

create or replace function public.mark_shop_custom_bundle_alert_sent(p_bundle_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  update public.shop_custom_bundles
     set alert_sent = true
   where id = p_bundle_id;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.admin_update_shop_custom_bundle_status(
  p_bundle_id uuid,
  p_status    text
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
    from public.shop_custom_bundles
   where id = p_bundle_id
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

  update public.shop_custom_bundles
     set status = p_status
   where id = p_bundle_id;

  return jsonb_build_object('status', 'ok', 'bundle_status', p_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Extend admin_overview() with shop_custom_bundles and product images/counts.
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
revoke all on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.admin_add_shop_product_images(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_reorder_or_delete_shop_product_image(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.get_shop_product_gallery(uuid) from public, anon, authenticated;
revoke all on function public.list_active_shop_products(text) from public, anon, authenticated;
revoke all on function public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.mark_shop_custom_bundle_alert_sent(uuid) from public, anon, authenticated;
revoke all on function public.admin_update_shop_custom_bundle_status(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon, authenticated;

grant execute on function public.admin_create_shop_product(uuid, text, text, text, text, integer, text, text) to service_role;
grant execute on function public.admin_add_shop_product_images(uuid, jsonb) to service_role;
grant execute on function public.admin_reorder_or_delete_shop_product_image(uuid, uuid, text) to service_role;
grant execute on function public.get_shop_product_gallery(uuid) to service_role;
grant execute on function public.list_active_shop_products(text) to service_role;
grant execute on function public.create_shop_custom_bundle_order(jsonb, text, text, text, text, text, text) to service_role;
grant execute on function public.mark_shop_custom_bundle_alert_sent(uuid) to service_role;
grant execute on function public.admin_update_shop_custom_bundle_status(uuid, text) to service_role;
grant execute on function public.admin_overview() to service_role;

notify pgrst, 'reload schema';
