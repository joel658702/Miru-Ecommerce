-- 0009 · Vendedores (asesores) y comisión del 30 % a su nombre
--
-- Contexto: `create_landing_order` guardaba `attribution_code` pero nunca
-- resolvía al asesor ni le calculaba comisión; `commission_rate` salía del
-- canal, así que el 30 % quedaba atribuido al dueño de la landing.
--
-- Regla de negocio confirmada por el dueño: el 30 % del valor del artículo
-- lo cobra el ASESOR que trajo la venta, no el dueño del canal.

begin;

-- ---------------------------------------------------------------------------
-- 1. Vendedores dentro del esquema del panel
-- ---------------------------------------------------------------------------
create table if not exists catalog.sellers (
    id              uuid primary key default gen_random_uuid(),
    tenant_id       uuid not null references public.tenants(id),
    code            text not null,
    full_name       text not null,
    whatsapp_e164   text not null default '',
    email           text not null default '',
    commission_rate numeric(5,4) not null default 0.3000
                    check (commission_rate >= 0 and commission_rate <= 1),
    is_active       boolean not null default true,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    constraint sellers_code_unico unique (tenant_id, code)
);

-- El código de asesor viaja en la URL: solo mayúsculas, números y guion.
alter table catalog.sellers
    drop constraint if exists sellers_code_formato;
alter table catalog.sellers
    add constraint sellers_code_formato check (code ~ '^[A-Z0-9-]{4,16}$');

create index if not exists sellers_code_idx on catalog.sellers (upper(code));

-- ---------------------------------------------------------------------------
-- 2. Pedido: guardar el asesor y calcularle la comisión
-- ---------------------------------------------------------------------------
create or replace function catalog.create_landing_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'catalog', 'public'
as $function$
declare
    v_channel  record;
    v_seller   record;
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
    v_codigo   text;
    v_rate     numeric(5,4) := 0;
    v_comision bigint := 0;
begin
    v_evt := nullif(trim(p_payload->>'external_event_id'), '');

    select c.* into v_channel
      from catalog.channels c
     where c.slug = p_payload->>'channel_slug' and c.is_active;

    if not found then
        raise exception 'canal desconocido' using errcode = '22023';
    end if;

    -- Asesor: se resuelve por el código de la URL (?a=CODIGO), sin distinguir
    -- mayúsculas. Si no existe o está inactivo, la venta se registra sin
    -- asesor: nunca se cae un pedido por una atribución inválida.
    v_codigo := nullif(upper(trim(coalesce(p_payload->'attribution'->>'code', ''))), '');
    if v_codigo is not null then
        select s.* into v_seller
          from catalog.sellers s
         where upper(s.code) = v_codigo
           and s.tenant_id = v_channel.tenant_id
           and s.is_active
         limit 1;

        if found then
            v_rate := coalesce(v_seller.commission_rate, 0);
        else
            v_codigo := null;
        end if;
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
        seller_id, attribution_code, utm
    ) values (
        v_channel.tenant_id, v_channel.id, v_ref, v_evt,
        coalesce(nullif(trim(p_payload->>'customer_name'), ''), 'Cliente'),
        p_payload->>'customer_phone',
        coalesce(p_payload->>'customer_email', ''),
        coalesce(nullif(p_payload->>'department', ''), 'Antioquia'),
        coalesce(nullif(p_payload->>'city', ''), 'Medellín'),
        p_payload->>'address',
        coalesce(p_payload->>'notes', ''),
        0, 0, v_rate,
        coalesce(p_payload->>'payment_method', 'cod'),
        'pending_confirmation',
        case when v_codigo is null then null else v_seller.id end,
        v_codigo,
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

        -- El precio sale de la base: si el canal publicó un precio propio, manda
        -- ese; si no, el del catálogo maestro. Nunca el que envía el cliente.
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

        -- Descuento por pack (2 o 3 unidades) que aplica la landing. Solo puede
        -- BAJAR el precio: `least` impide que un cliente lo infle.
        if nullif(trim(v_item->>'unit_price_cents'), '') is not null then
            v_precio := greatest(1, least(v_precio, (v_item->>'unit_price_cents')::bigint));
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
    v_comision := round(v_subtotal * v_rate);

    -- `commission_cents` es una columna generada
    -- (round(subtotal_cents * commission_rate)): se recalcula sola al mover
    -- el subtotal, con el rate del asesor que se fijó en el insert.
    update catalog.orders
       set subtotal_cents = v_subtotal,
           shipping_cents = v_envio,
           total_cents    = v_subtotal + v_envio
     where id = v_order;

    return jsonb_build_object(
        'status', 'created',
        'order_id', v_order,
        'reference', v_ref,
        'subtotal_cents', v_subtotal,
        'total_cents', v_subtotal + v_envio,
        'seller_id', case when v_codigo is null then null else v_seller.id end,
        'seller_name', v_seller.full_name,
        'commission_rate', v_rate,
        'commission_cents', v_comision
    );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Liquidación por asesor (la anterior agrupaba por canal)
-- ---------------------------------------------------------------------------
create or replace view catalog.seller_liquidations as
select
    s.id                                   as seller_id,
    s.code                                 as seller_code,
    s.full_name                            as seller_name,
    s.email                                as seller_email,
    c.slug                                 as landing,
    date_trunc('month', o.created_at)      as periodo,
    count(*)                               as pedidos,
    sum(o.subtotal_cents)                  as bruto_cents,
    sum(o.commission_cents)                as comision_asesor_cents,
    sum(o.subtotal_cents - o.commission_cents) as ingreso_miru_cents
from catalog.orders o
join catalog.channels c on c.id = o.channel_id
join catalog.sellers  s on s.id = o.seller_id
where o.status in ('confirmed', 'dispatched', 'delivered')
group by s.id, s.code, s.full_name, s.email, c.slug, date_trunc('month', o.created_at);

comment on view catalog.seller_liquidations is
    'Comisión del 30 % por asesor y mes. Solo pedidos confirmados en adelante.';

commit;
