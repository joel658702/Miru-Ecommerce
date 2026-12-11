-- 0012 · Carga masiva de inventario por CSV
--
-- El archivo es la FOTO COMPLETA del inventario: lo que está, existe; lo que no
-- está, se desactiva (no se borra). La clave es el SKU (`codigo`), que no
-- cambia aunque el proveedor renombre el producto.
--
-- Reemplaza al importador de PDF: sin heurísticas de nombres, sin dudas.

begin;

create or replace function catalog.aplicar_inventario(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'catalog', 'public'
as $function$
declare
    v_channel       record;
    v_fila          jsonb;
    v_sku           text;
    v_nombre        text;
    v_marca         text;
    v_present       text;
    v_costo         bigint;
    v_cantidad      int;
    v_activo        boolean;
    v_mult          numeric;
    v_precio        bigint;
    v_variante      uuid;
    v_producto      uuid;
    v_slug          text;
    v_nuevas        int := 0;
    v_actualizadas  int := 0;
    v_reactivadas   int := 0;
    v_desactivadas  int := 0;
    v_ignoradas     int := 0;
    v_estaba_activo boolean;
    v_lote          uuid;
    v_tenant        uuid;
    v_marcados      text[] := '{}';
begin
    v_mult := coalesce((p_payload->>'multiplicador')::numeric, 3);

    select c.* into v_channel
      from catalog.channels c
     where c.slug = coalesce(p_payload->>'channel_slug', 'rumi')
     limit 1;

    if not found then
        raise exception 'canal desconocido' using errcode = '22023';
    end if;
    v_tenant := v_channel.tenant_id;

    for v_fila in select * from jsonb_array_elements(coalesce(p_payload->'filas', '[]'::jsonb))
    loop
        v_sku := nullif(trim(v_fila->>'codigo'), '');
        if v_sku is null then
            v_ignoradas := v_ignoradas + 1;
            continue;
        end if;

        v_marcados := v_marcados || v_sku;

        v_nombre   := nullif(trim(v_fila->>'nombre'), '');
        v_marca    := nullif(trim(v_fila->>'marca'), '');
        v_present  := coalesce(nullif(trim(v_fila->>'presentacion'), ''), '100 ml');
        v_costo    := nullif(v_fila->>'costo_cents', '')::bigint;
        v_cantidad := coalesce(nullif(v_fila->>'cantidad', '')::int, 0);
        v_activo   := coalesce((v_fila->>'activo')::boolean, true);
        v_precio   := case when v_costo is null then null
                           else greatest(1, round(v_costo * v_mult)) end;

        select vv.id, vv.product_id into v_variante, v_producto
          from catalog.variants vv
         where vv.sku = v_sku
         limit 1;

        -- ---------------- existe: actualizar ----------------
        if v_variante is not null then
            select p.active into v_estaba_activo from catalog.products p
             where p.id = v_producto;

            update catalog.products p
               set name             = coalesce(v_nombre, p.name),
                   cost_cents       = coalesce(v_costo, p.cost_cents),
                   price_from_cents = coalesce(v_precio, p.price_from_cents),
                   active           = coalesce((v_fila->>'activo')::boolean, true),
                   last_seen_at     = now(),
                   updated_at       = now()
             where p.id = v_producto;

            update catalog.variants vv
               set price_cents = coalesce(v_precio, vv.price_cents),
                   stock       = v_cantidad,
                   label       = v_present,
                   active      = coalesce((v_fila->>'activo')::boolean, true),
                   updated_at  = now()
             where vv.id = v_variante;

            if coalesce((v_fila->>'activo')::boolean, true) then
                if coalesce(v_estaba_activo, false) then v_actualizadas := v_actualizadas + 1;
                else v_reactivadas := v_reactivadas + 1; end if;
            end if;
            continue;
        end if;

        -- ---------------- no existe: crear ----------------
        if v_nombre is null then
            v_nombre := v_sku;
        end if;

        v_slug := catalog.slugify(coalesce(v_marca || ' ', '') || v_nombre);
        if exists (select 1 from catalog.products p where p.slug = v_slug) then
            v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5);
        end if;

        insert into catalog.products (
            tenant_id, slug, name, short_name, subtitle, category, tagline, description,
            images, attributes, cost_cents, price_from_cents, active, last_seen_at
        ) values (
            v_tenant, v_slug, coalesce(v_marca || ' ', '') || v_nombre, v_nombre, '', 'General', '', '',
            '[]'::jsonb, jsonb_build_object('marca', v_marca), v_costo,
            coalesce(v_precio, 0), true, now()
        ) returning id into v_producto;

        insert into catalog.variants (
            product_id, variant_ref, label, sku, volume_ml, price_cents, compare_at_cents, stock, active
        ) values (
            v_producto, 'default', v_present, v_sku,
            nullif(regexp_replace(v_present, '[^0-9]', '', 'g'), '')::int,
            coalesce(v_precio, 0), 0, v_cantidad, true
        );

        insert into catalog.assignments (channel_id, product_id, is_published)
        values (v_channel.id, v_producto, true)
        on conflict do nothing;

        v_nuevas := v_nuevas + 1;
    end loop;

    -- ------------- los que no vinieron en el archivo -------------
    if coalesce((p_payload->>'desactivar_ausentes')::boolean, true) then
        update catalog.variants vv
           set active = false, updated_at = now()
         where vv.active
           and not (vv.sku = any(v_marcados))
           and exists (
                 select 1 from catalog.assignments a
                  where a.product_id = vv.product_id
                    and a.channel_id = v_channel.id
                    and a.is_published);

        update catalog.products p
           set active = false, updated_at = now()
         where p.active
           and exists (select 1 from catalog.variants vv
                        where vv.product_id = p.id and not vv.active);
        get diagnostics v_desactivadas = row_count;
    end if;

    insert into catalog.import_batches (
        tenant_id, channel_slug, archivo, total_filas, nuevas, actualizadas, reactivadas, desactivadas, detalle
    ) values (
        v_tenant, v_channel.slug, coalesce(p_payload->>'archivo', ''),
        jsonb_array_length(coalesce(p_payload->'filas', '[]'::jsonb)),
        v_nuevas, v_actualizadas, v_reactivadas, v_desactivadas,
        jsonb_build_object('multiplicador', v_mult, 'ignoradas', v_ignoradas)
    ) returning id into v_lote;

    return jsonb_build_object(
        'batch_id', v_lote,
        'nuevas', v_nuevas,
        'actualizadas', v_actualizadas,
        'reactivadas', v_reactivadas,
        'desactivadas', v_desactivadas,
        'ignoradas', v_ignoradas
    );
end;
$function$;

grant execute on function catalog.aplicar_inventario(jsonb) to service_role;

commit;
