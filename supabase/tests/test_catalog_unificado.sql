-- Prueba end-to-end del catálogo unificado + comisión del 30 % + liquidación.
\set ON_ERROR_STOP on
set client_min_messages to notice;

do $$
declare
    v_prod uuid;
    v_var1 uuid;
    v_var2 uuid;
    v_res  jsonb;
    v_res2 jsonb;
    v_liq  record;
    v_fallo boolean := false;
    v_evt  text := 'evt-' || extract(epoch from clock_timestamp())::bigint::text;
begin
    -- ---------- catálogo de prueba ----------
    insert into catalog.products (tenant_id, slug, name, short_name, category, price_from_cents, active)
    values ('47b00942-9326-4608-a3e6-ceca3f246220', 'prueba-a', 'Perfume Prueba', 'Prueba', 'Hombre', 10000000, true)
    on conflict (slug) do update set name = excluded.name
    returning id into v_prod;

    insert into catalog.variants (product_id, variant_ref, label, sku, price_cents, stock, active)
    values (v_prod, '100', '100 ml', 'PRU-100', 10000000, 5, true)
    on conflict (sku) do update set stock = 5 returning id into v_var1;

    insert into catalog.variants (product_id, variant_ref, label, sku, price_cents, stock, active)
    values (v_prod, '050', '50 ml', 'PRU-050', 6000000, 5, true)
    on conflict (sku) do update set stock = 5 returning id into v_var2;

    insert into catalog.assignments (channel_id, product_id, is_published)
    select id, v_prod, true from catalog.channels where slug = 'rumi'
    on conflict (channel_id, product_id) do update set is_published = true;

    raise notice 'SKUs: PRU-100 (10.000.000 ct) y PRU-050 (6.000.000 ct)';

    -- ---------- 1. pedido de dos lineas ----------
    v_res := catalog.create_landing_order(jsonb_build_object(
        'external_event_id', v_evt,
        'channel_slug', 'rumi',
        'customer_name', 'Cliente Liquidación',
        'customer_phone', '+573001112233',
        'address', 'Calle 1 #2-3',
        'city', 'Medellín',
        'items', jsonb_build_array(
            jsonb_build_object('sku', 'PRU-100', 'quantity', 1),
            jsonb_build_object('sku', 'PRU-050', 'quantity', 2)
        ),
        'payment_method', 'cod'
    ));
    raise notice '1) alta: %', v_res;

    if (v_res->>'status') <> 'created' then
        raise notice '   FALLO: esperaba created'; v_fallo := true;
    end if;

    -- 10.000.000 + 2*6.000.000 = 22.000.000 ; 30% = 6.600.000
    if (v_res->>'subtotal_cents')::bigint <> 22000000 then
        raise notice '   FALLO: subtotal % (esperado 22000000)', v_res->>'subtotal_cents'; v_fallo := true;
    end if;
    if (v_res->>'commission_cents')::bigint <> 6600000 then
        raise notice '   FALLO: comision % (esperado 6600000 = 30%%)', v_res->>'commission_cents'; v_fallo := true;
    end if;

    -- ---------- 2. idempotencia ----------
    v_res2 := catalog.create_landing_order(jsonb_build_object(
        'external_event_id', v_evt, 'channel_slug', 'rumi',
        'customer_phone', '+573001112233', 'address', 'Calle 1',
        'items', jsonb_build_array(jsonb_build_object('sku', 'PRU-100', 'quantity', 1))
    ));
    if (v_res2->>'status') <> 'duplicate' then
        raise notice '   FALLO: reintento devolvio %', v_res2->>'status'; v_fallo := true;
    end if;

    -- ---------- 3. stock descontado ----------
    if (select stock from catalog.variants where sku = 'PRU-100') <> 4 then
        raise notice '   FALLO: stock PRU-100 = % (esperado 4)',
            (select stock from catalog.variants where sku = 'PRU-100'); v_fallo := true;
    end if;
    if (select stock from catalog.variants where sku = 'PRU-050') <> 3 then
        raise notice '   FALLO: stock PRU-050 = % (esperado 3)',
            (select stock from catalog.variants where sku = 'PRU-050'); v_fallo := true;
    end if;

    -- ---------- 4. stock insuficiente revierte todo ----------
    begin
        perform catalog.create_landing_order(jsonb_build_object(
            'external_event_id', v_evt || '-b', 'channel_slug', 'rumi',
            'customer_phone', '+573001112233', 'address', 'Calle 1',
            'items', jsonb_build_array(
                jsonb_build_object('sku', 'PRU-100', 'quantity', 1),
                jsonb_build_object('sku', 'PRU-050', 'quantity', 999)
            )
        ));
        raise notice '   FALLO: debio rechazar por stock'; v_fallo := true;
    exception when others then
        raise notice '4) stock insuficiente rechazado (%): %', sqlstate, sqlerrm;
    end;

    if (select stock from catalog.variants where sku = 'PRU-100') <> 4 then
        raise notice '   FALLO: el rollback no devolvio el stock de la linea valida'; v_fallo := true;
    end if;

    -- ---------- 5. la liquidacion del dueno ve la comision ----------
    update catalog.orders set status = 'delivered' where reference = (v_res->>'reference');

    select * into v_liq from catalog.liquidations where landing = 'rumi' order by periodo desc limit 1;
    if v_liq is null then
        raise notice '   FALLO: la liquidacion no devolvio filas'; v_fallo := true;
    else
        raise notice '5) liquidacion %: pedidos=% bruto=% comision_dueno=% ingreso_miru=%',
            v_liq.landing, v_liq.pedidos, v_liq.bruto_cents, v_liq.comision_dueno_cents, v_liq.ingreso_miru_cents;
        if v_liq.comision_dueno_cents <> 6600000 then
            raise notice '   FALLO: comision del dueno en liquidacion = %', v_liq.comision_dueno_cents;
            v_fallo := true;
        end if;
    end if;

    if v_fallo then
        raise exception 'PRUEBA FALLIDA';
    end if;
    raise notice '=== TODO OK: pedido, comision 30%%, idempotencia, rollback y liquidacion ===';
end $$;
