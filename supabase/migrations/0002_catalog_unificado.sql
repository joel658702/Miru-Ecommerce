-- =====================================================================
-- Catálogo unificado y administración de landings
--
-- Vive en el proyecto Supabase del panel (Miru-Ecommerce), que es el único
-- con autenticación y pedidos. Va en el esquema `catalog` para NO chocar con
-- `public.products` / `public.orders`, que siguen siendo los de marketplaces.
--
-- Reglas del negocio (fijadas por el dueño):
--   · Cada landing (canal) tiene un usuario dueño y un WhatsApp propio.
--   · Un mismo producto del catálogo maestro se publica en varias landings,
--     con precio propio, descontando del MISMO stock.
--   · El dueño de la landing gana el 30 % del valor del artículo vendido.
--     La tasa es configurable por canal (commission_rate).
-- =====================================================================

create schema if not exists catalog;
grant usage on schema catalog to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Landings (canales de venta)
-- ---------------------------------------------------------------------
create table if not exists catalog.channels (
    id               uuid primary key default gen_random_uuid(),
    tenant_id        uuid not null references public.tenants(id) on delete cascade,
    -- Usuario que administra la landing y cobra su comisión.
    owner_id         uuid references auth.users(id) on delete set null,
    slug             text not null unique,
    name             text not null,
    domain           text,
    -- Número que atiende los pedidos de ESTA landing.
    whatsapp_e164    text not null,
    -- 30 % del valor del artículo vendido para el dueño.
    commission_rate  numeric(5,4) not null default 0.30,
    is_active        boolean not null default true,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    constraint channels_slug_formato check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
    constraint channels_wa_formato   check (whatsapp_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    constraint channels_comision_rango check (commission_rate between 0 and 1)
);

create index if not exists channels_owner_idx on catalog.channels (owner_id) where is_active;

-- ---------------------------------------------------------------------
-- 2. Catálogo maestro
-- ---------------------------------------------------------------------
create table if not exists catalog.products (
    id                uuid primary key default gen_random_uuid(),
    tenant_id         uuid not null references public.tenants(id) on delete cascade,
    slug              text not null unique,
    name              text not null,
    short_name        text not null default '',
    subtitle          text not null default '',
    category          text not null default 'General',
    tagline           text not null default '',
    description       text not null default '',
    images            jsonb not null default '[]'::jsonb,
    -- atributos públicos de la ficha (notas, specs, reseñas…)
    attributes        jsonb not null default '{}'::jsonb,
    -- Costo interno: NUNCA se expone por la API pública.
    cost_cents        bigint check (cost_cents is null or cost_cents >= 0),
    price_from_cents  bigint not null default 0 check (price_from_cents >= 0),
    sort_order        integer not null default 0,
    active            boolean not null default true,
    created_at        timestamptz not null default now(),
    updated_at        timestamptz not null default now()
);

create index if not exists catalog_products_tenant_idx on catalog.products (tenant_id, active, sort_order);

create table if not exists catalog.variants (
    id                uuid primary key default gen_random_uuid(),
    product_id        uuid not null references catalog.products(id) on delete cascade,
    variant_ref       text not null,
    label             text not null,
    sku               text not null unique,
    volume_ml         integer,
    concentration     text,
    swatch_hex        text,
    price_cents       bigint not null check (price_cents > 0),
    compare_at_cents  bigint not null default 0 check (compare_at_cents >= 0),
    stock             integer not null default 0 check (stock >= 0),
    active            boolean not null default true,
    sort_order        integer not null default 0,
    created_at        timestamptz not null default now(),
    updated_at        timestamptz not null default now(),
    unique (product_id, variant_ref)
);

create index if not exists catalog_variants_product_idx on catalog.variants (product_id, sort_order);
create index if not exists catalog_variants_stock_idx   on catalog.variants (stock) where active;

create table if not exists catalog.movements (
    id           uuid primary key default gen_random_uuid(),
    variant_id   uuid not null references catalog.variants(id) on delete cascade,
    delta        integer not null check (delta <> 0),
    reason       text not null check (reason in ('restock', 'sale', 'release', 'adjustment')),
    order_id     uuid,
    channel_id   uuid references catalog.channels(id) on delete set null,
    note         text not null default '',
    created_at   timestamptz not null default now()
);

create index if not exists catalog_movements_variant_idx on catalog.movements (variant_id, created_at desc);

-- ---------------------------------------------------------------------
-- 3. Publicación por landing
-- ---------------------------------------------------------------------
create table if not exists catalog.assignments (
    id                 uuid primary key default gen_random_uuid(),
    channel_id         uuid not null references catalog.channels(id) on delete cascade,
    product_id         uuid not null references catalog.products(id) on delete cascade,
    custom_title       text,
    custom_price_cents bigint check (custom_price_cents is null or custom_price_cents >= 0),
    is_published       boolean not null default false,
    created_at         timestamptz not null default now(),
    unique (channel_id, product_id)
);

create index if not exists catalog_assignments_pub_idx on catalog.assignments (channel_id) where is_published;

-- ---------------------------------------------------------------------
-- 4. Pedidos de landing
-- ---------------------------------------------------------------------
create table if not exists catalog.orders (
    id               uuid primary key default gen_random_uuid(),
    tenant_id        uuid not null references public.tenants(id) on delete cascade,
    channel_id       uuid not null references catalog.channels(id) on delete restrict,
    reference        text not null unique,
    external_event_id text,
    customer_name    text not null,
    customer_phone   text not null,
    customer_email   text not null default '',
    department       text not null default 'Antioquia',
    city             text not null default 'Medellín',
    address          text not null,
    notes            text not null default '',
    -- dinero en centavos COP
    subtotal_cents   bigint not null check (subtotal_cents >= 0),
    shipping_cents   bigint not null default 0 check (shipping_cents >= 0),
    total_cents      bigint not null check (total_cents >= 0),
    -- comisión del dueño de la landing, congelada al momento de la venta
    commission_rate  numeric(5,4) not null default 0.30,
    commission_cents bigint generated always as (round(subtotal_cents * commission_rate)) stored,
    payment_method   text not null default 'cod' check (payment_method in ('cod', 'pagui', 'wompi')),
    status           text not null default 'pending_confirmation'
                     check (status in ('pending_confirmation', 'confirmed', 'dispatched', 'delivered', 'returned', 'cancelled')),
    seller_id        uuid,
    attribution_code text,
    utm              jsonb not null default '{}'::jsonb,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    unique (channel_id, external_event_id)
);

create index if not exists catalog_orders_channel_idx on catalog.orders (channel_id, created_at desc);
create index if not exists catalog_orders_status_idx  on catalog.orders (tenant_id, status, created_at desc);

create table if not exists catalog.order_items (
    id               uuid primary key default gen_random_uuid(),
    order_id         uuid not null references catalog.orders(id) on delete cascade,
    variant_id       uuid references catalog.variants(id) on delete set null,
    sku              text not null,
    product_name     text not null default '',
    quantity         integer not null check (quantity > 0),
    unit_price_cents bigint not null check (unit_price_cents >= 0),
    line_total_cents bigint generated always as (quantity * unit_price_cents) stored
);

create index if not exists catalog_order_items_order_idx on catalog.order_items (order_id);

-- ---------------------------------------------------------------------
-- 5. Reserva de stock atómica
-- ---------------------------------------------------------------------
create or replace function catalog.reserve_stock(
    p_sku     text,
    p_qty     integer,
    p_order   uuid,
    p_channel uuid default null
) returns boolean
language plpgsql
security definer
set search_path = catalog, public
as $$
declare
    v_variant uuid;
    v_stock   integer;
begin
    if p_qty is null or p_qty <= 0 then
        return false;
    end if;

    select id, stock into v_variant, v_stock
      from catalog.variants
     where sku = p_sku and active
       for update;                       -- serializa compras concurrentes

    if not found or v_stock < p_qty then
        return false;
    end if;

    update catalog.variants set stock = stock - p_qty, updated_at = now()
     where id = v_variant;

    insert into catalog.movements (variant_id, delta, reason, order_id, channel_id)
    values (v_variant, -p_qty, 'sale', p_order, p_channel);

    return true;
end;
$$;

create or replace function catalog.release_stock(p_order uuid)
returns integer
language plpgsql
security definer
set search_path = catalog, public
as $$
declare
    v_linea record;
    v_total integer := 0;
begin
    for v_linea in
        select i.variant_id, i.quantity
          from catalog.order_items i
         where i.order_id = p_order
    loop
        update catalog.variants set stock = stock + v_linea.quantity, updated_at = now()
         where id = v_linea.variant_id;

        insert into catalog.movements (variant_id, delta, reason, order_id)
        values (v_linea.variant_id, v_linea.quantity, 'release', p_order);

        v_total := v_total + 1;
    end loop;

    return v_total;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Alta de pedido desde una landing
-- ---------------------------------------------------------------------
create or replace function catalog.create_landing_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = catalog, public
as $$
declare
    v_channel  record;
    v_items    jsonb;
    v_item     jsonb;
    v_ref      text;
    v_order    uuid;
    v_previo   record;
    v_subtotal bigint := 0;
    v_lineas   jsonb := '[]'::jsonb;
    v_sku      text;
    v_qty      int;
    v_precio   bigint;
    v_nombre   text;
    v_variant  uuid;
    v_evt      text;
    v_envio    bigint;
begin
    v_evt := nullif(trim(p_payload->>'external_event_id'), '');

    select c.* into v_channel
      from catalog.channels c
     where c.slug = p_payload->>'channel_slug' and c.is_active;

    if not found then
        raise exception 'canal desconocido' using errcode = '22023';
    end if;

    if v_evt is not null then
        select o.id, o.reference, o.total_cents, o.status into v_previo
          from catalog.orders o
         where o.channel_id = v_channel.id and o.external_event_id = v_evt;
        if found then
            return jsonb_build_object('status', 'duplicate', 'order_id', v_previo.id,
                                      'reference', v_previo.reference, 'total_cents', v_previo.total_cents);
        end if;
    end if;

    v_items := p_payload->'items';
    if v_items is null or jsonb_array_length(v_items) = 0 then
        raise exception 'items requerido' using errcode = '22023';
    end if;
    if nullif(trim(p_payload->>'customer_phone'), '') is null then
        raise exception 'customer_phone requerido' using errcode = '22023';
    end if;
    if nullif(trim(p_payload->>'address'), '') is null then
        raise exception 'address requerido' using errcode = '22023';
    end if;

    v_ref := 'ORD-' || to_char(now(), 'YYMMDD') || '-' ||
             upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

    insert into catalog.orders (
        tenant_id, channel_id, reference, external_event_id,
        customer_name, customer_phone, customer_email, department, city, address, notes,
        subtotal_cents, total_cents, commission_rate, payment_method, status,
        attribution_code, utm
    ) values (
        v_channel.tenant_id, v_channel.id, v_ref, v_evt,
        coalesce(nullif(trim(p_payload->>'customer_name'), ''), 'Cliente'),
        p_payload->>'customer_phone',
        coalesce(p_payload->>'customer_email', ''),
        coalesce(nullif(p_payload->>'department', ''), 'Antioquia'),
        coalesce(nullif(p_payload->>'city', ''), 'Medellín'),
        p_payload->>'address',
        coalesce(p_payload->>'notes', ''),
        0, 0, v_channel.commission_rate,
        coalesce(p_payload->>'payment_method', 'cod'),
        'pending_confirmation',
        p_payload->'attribution'->>'code',
        coalesce(p_payload->'utm', '{}'::jsonb)
    )
    returning id into v_order;

    for v_item in select * from jsonb_array_elements(v_items)
    loop
        v_sku := nullif(trim(v_item->>'sku'), '');
        v_qty := coalesce((v_item->>'quantity')::int, 0);
        if v_sku is null or v_qty <= 0 then
            raise exception 'item invalido' using errcode = '22023';
        end if;

        -- El precio sale de la base. Si el canal tiene precio propio publicado,
        -- ese manda; si no, el precio del catálogo maestro.
        select coalesce(a.custom_price_cents, v.price_cents), p.name, v.id
          into v_precio, v_nombre, v_variant
          from catalog.variants v
          join catalog.products p on p.id = v.product_id
          left join catalog.assignments a
                 on a.product_id = p.id
                and a.channel_id = v_channel.id
                and a.is_published
         where v.sku = v_sku and v.active and p.active;

        if not found then
            raise exception 'sku inexistente o no publicado: %', v_sku using errcode = '22023';
        end if;

        if not catalog.reserve_stock(v_sku, v_qty, v_order, v_channel.id) then
            raise exception 'stock insuficiente para %', v_sku using errcode = 'P0001';
        end if;

        v_subtotal := v_subtotal + (coalesce(v_precio, 0) * v_qty);
        v_lineas := v_lineas || jsonb_build_object('var', v_variant, 'sku', v_sku,
                                                  'name', v_nombre, 'qty', v_qty, 'price', v_precio);
    end loop;

    insert into catalog.order_items (order_id, variant_id, sku, product_name, quantity, unit_price_cents)
    select v_order, (l->>'var')::uuid, l->>'sku', l->>'name',
           (l->>'qty')::int, (l->>'price')::bigint
      from jsonb_array_elements(v_lineas) l;

    v_envio := coalesce((p_payload->>'shipping_cents')::bigint, 0);

    update catalog.orders
       set subtotal_cents = v_subtotal,
           shipping_cents = v_envio,
           total_cents = v_subtotal + v_envio
     where id = v_order;

    return jsonb_build_object('status', 'created', 'order_id', v_order, 'reference', v_ref,
                              'subtotal_cents', v_subtotal, 'total_cents', v_subtotal + v_envio,
                              'commission_cents', round(v_subtotal * v_channel.commission_rate));
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Liquidación por landing y por usuario
-- ---------------------------------------------------------------------
create or replace view catalog.liquidations as
select
    c.id                                   as channel_id,
    c.slug                                 as landing,
    c.owner_id,
    u.email                                as owner_email,
    date_trunc('month', o.created_at)      as periodo,
    count(*)                               as pedidos,
    sum(o.subtotal_cents)                  as bruto_cents,
    sum(o.commission_cents)                as comision_dueno_cents,
    sum(o.subtotal_cents - o.commission_cents) as ingreso_miru_cents
  from catalog.orders o
  join catalog.channels c on c.id = o.channel_id
  left join auth.users u on u.id = c.owner_id
 where o.status in ('confirmed', 'dispatched', 'delivered')
 group by c.id, c.slug, c.owner_id, u.email, date_trunc('month', o.created_at);

-- ---------------------------------------------------------------------
-- 8. Semilla: Rumi-Conect como primera landing
-- ---------------------------------------------------------------------
insert into catalog.channels (tenant_id, owner_id, slug, name, domain, whatsapp_e164, commission_rate)
values (
    '47b00942-9326-4608-a3e6-ceca3f246220',
    (select id from auth.users where email = 'joe.miranda02z@gmail.com' limit 1),
    'rumi', 'Rumi-Conect', 'rumi.mirugrow.co', '+573192751421', 0.30
)
on conflict (slug) do update
   set whatsapp_e164 = excluded.whatsapp_e164,
       owner_id = coalesce(excluded.owner_id, catalog.channels.owner_id),
       updated_at = now();

-- ---------------------------------------------------------------------
-- 9. Permisos y RLS
-- ---------------------------------------------------------------------
grant select on catalog.products, catalog.variants, catalog.assignments to anon, authenticated, service_role;
grant select, insert, update, delete on
    catalog.channels, catalog.products, catalog.variants, catalog.movements,
    catalog.assignments, catalog.orders, catalog.order_items
to service_role;
grant select on catalog.orders, catalog.order_items to authenticated;
grant select on catalog.liquidations to authenticated, service_role;

grant execute on function catalog.reserve_stock(text, integer, uuid, uuid) to service_role;
grant execute on function catalog.release_stock(uuid) to service_role;
grant execute on function catalog.create_landing_order(jsonb) to service_role;

alter table catalog.channels enable row level security;
alter table catalog.orders   enable row level security;

-- El dueño de una landing solo ve lo suyo; el panel con service_role ve todo.
drop policy if exists channels_propio on catalog.channels;
create policy channels_propio on catalog.channels
    for select using (owner_id = auth.uid() or is_active);

drop policy if exists orders_del_dueno on catalog.orders;
create policy orders_del_dueno on catalog.orders
    for select using (
        exists (select 1 from catalog.channels c
                 where c.id = catalog.orders.channel_id
                   and c.owner_id = auth.uid())
    );
