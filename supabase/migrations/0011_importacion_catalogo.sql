-- 0011 · Importación periódica del catálogo de bodega (PDF)
--
-- El dueño sube el PDF del proveedor; el sistema lo compara con lo que ya hay
-- y aplica: crea los nuevos, actualiza costo y precio, reactiva los que
-- volvieron y desactiva los ausentes SIN borrarlos (conservan sus imágenes).
--
-- Cada importación queda registrada en `import_batches` con su resumen, para
-- poder auditar qué cambió y cuándo.

begin;

-- ---------------------------------------------------------------------------
-- 1. Marcas de seguimiento en el producto
-- ---------------------------------------------------------------------------
alter table catalog.products add column if not exists last_seen_at timestamptz;
alter table catalog.products add column if not exists source_ref  text;

comment on column catalog.products.last_seen_at is
    'Última importación en la que el producto apareció en el PDF del proveedor.';
comment on column catalog.products.source_ref is
    'Código interno estable (MRA-NOMBRE-PRESENTACION). No cambia aunque el proveedor renombre.';

create index if not exists products_last_seen_idx on catalog.products (last_seen_at);

-- ---------------------------------------------------------------------------
-- 2. Bitácora de importaciones
-- ---------------------------------------------------------------------------
create table if not exists catalog.import_batches (
    id            uuid primary key default gen_random_uuid(),
    tenant_id     uuid not null references public.tenants(id),
    channel_slug  text not null default 'rumi',
    archivo       text not null default '',
    total_filas   int  not null default 0,
    nuevas        int  not null default 0,
    actualizadas  int  not null default 0,
    reactivadas   int  not null default 0,
    desactivadas  int  not null default 0,
    detalle       jsonb not null default '{}'::jsonb,
    created_at    timestamptz not null default now()
);

grant select on catalog.import_batches to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Slug estable para productos nuevos
-- ---------------------------------------------------------------------------
create or replace function catalog.slugify(p_texto text)
returns text
language sql
immutable
as $$
    select trim(both '-' from regexp_replace(
        lower(translate(p_texto,
            'áéíóúüñÁÉÍÓÚÜÑ',
            'aeiouunAEIOUUN')),
        '[^a-z0-9]+', '-', 'g'));
$$;

-- ---------------------------------------------------------------------------
-- 4. Aplicar una importación
-- ---------------------------------------------------------------------------
-- p_payload:
-- {
--   "channel_slug": "rumi",
--   "archivo": "CAT-Bodega.pdf",
--   "multiplicador": 3,
--   "stock_defecto": 3,
--   "desactivar_ausentes": true,
--   "filas": [
--     {"accion":"actualizar","slug":"p003-odyssey","costo_cents":4200000,
--      "presentacion":"100 ml","nombre":"Odyssey Aoud","marca":"Armaf"},
--     {"accion":"crear","nombre":"Onix","marca":"Bharara","costo_cents":6000000,
--      "presentacion":"100 ml"},
--     {"accion":"ignorar"}
--   ]
-- }
--
-- El stock solo se repone cuando el producto estaba inactivo; si ya estaba
-- activo se respeta lo que el dueño haya ajustado a mano.
create or replace function catalog.aplicar_importacion(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'catalog', 'public'
as $function$
declare
    v_channel     record;
    v_fila        jsonb;
    v_slug        text;
    v_nombre      text;
    v_marca       text;
    v_present     text;
    v_costo       bigint;
    v_mult        numeric;
    v_stock_def   int;
    v_precio      bigint;
    v_producto    uuid;
    v_activo      boolean;
    v_variante    uuid;
    v_nuevas      int := 0;
    v_actualizadas int := 0;
    v_reactivadas int := 0;
    v_desactivadas int := 0;
    v_lote        uuid;
    v_tenant      uuid;
begin
    v_mult      := coalesce((p_payload->>'multiplicador')::numeric, 3);
    v_stock_def := coalesce((p_payload->>'stock_defecto')::int, 3);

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
        if coalesce(v_fila->>'accion', 'ignorar') = 'ignorar' then
            continue;
        end if;

        v_slug    := nullif(trim(v_fila->>'slug'), '');
        v_nombre  := nullif(trim(v_fila->>'nombre'), '');
        v_marca   := nullif(trim(v_fila->>'marca'), '');
        v_present := coalesce(nullif(trim(v_fila->>'presentacion'), ''), '100 ml');
        v_costo   := nullif(v_fila->>'costo_cents', '')::bigint;
        v_precio  := case when v_costo is null then null
                          else greatest(1, round(v_costo * v_mult)) end;

        -- --- actualizar o reactivar un producto que ya existe ---------------
        if v_slug is not null and v_fila->>'accion' in ('actualizar', 'reactivar') then
            select p.id, p.active into v_producto, v_activo
              from catalog.products p where p.slug = v_slug;

            if not found then
                continue;
            end if;

            update catalog.products p
               set cost_cents   = coalesce(v_costo, p.cost_cents),
                   price_from_cents = coalesce(v_precio, p.price_from_cents),
                   name         = coalesce(v_nombre, p.name),
                   active       = true,
                   last_seen_at = now(),
                   updated_at   = now()
             where p.id = v_producto;

            -- La variante única del producto (este catálogo tiene una por producto)
            select vv.id into v_variante
              from catalog.variants vv where vv.product_id = v_producto
             order by vv.price_cents limit 1;

            if v_variante is not null then
                update catalog.variants vv
                   set price_cents      = coalesce(v_precio, vv.price_cents),
                       stock            = case when v_activo then vv.stock else v_stock_def end,
                       active           = true,
                       updated_at       = now()
                 where vv.id = v_variante;
            end if;

            if v_activo then v_actualizadas := v_actualizadas + 1;
            else v_reactivadas := v_reactivadas + 1; end if;
            continue;
        end if;

        -- --- crear un producto nuevo ---------------------------------------
        if v_fila->>'accion' = 'crear' and v_nombre is not null then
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
                v_producto, 'default', v_present,
                'IMP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
                nullif(regexp_replace(v_present, '[^0-9]', '', 'g'), '')::int,
                coalesce(v_precio, 0), 0, v_stock_def, true
            );

            -- publicado en el canal que importa
            insert into catalog.assignments (channel_id, product_id, is_published)
            values (v_channel.id, v_producto, true)
            on conflict do nothing;

            v_nuevas := v_nuevas + 1;
            continue;
        end if;
    end loop;

    -- --- desactivar los que no vinieron en este archivo --------------------
    if coalesce((p_payload->>'desactivar_ausentes')::boolean, true) then
        update catalog.products p
           set active = false, updated_at = now()
         where p.active
           and (p.last_seen_at is null or p.last_seen_at < now() - interval '1 minute')
           and exists (select 1 from catalog.assignments a
                        where a.product_id = p.id and a.channel_id = v_channel.id and a.is_published);
        get diagnostics v_desactivadas = row_count;
    end if;

    insert into catalog.import_batches (
        tenant_id, channel_slug, archivo, total_filas, nuevas, actualizadas, reactivadas, desactivadas, detalle
    ) values (
        v_tenant, v_channel.slug, coalesce(p_payload->>'archivo', ''),
        jsonb_array_length(coalesce(p_payload->'filas', '[]'::jsonb)),
        v_nuevas, v_actualizadas, v_reactivadas, v_desactivadas,
        jsonb_build_object('multiplicador', v_mult, 'stock_defecto', v_stock_def)
    ) returning id into v_lote;

    return jsonb_build_object(
        'batch_id', v_lote,
        'nuevas', v_nuevas,
        'actualizadas', v_actualizadas,
        'reactivadas', v_reactivadas,
        'desactivadas', v_desactivadas
    );
end;
$function$;

grant execute on function catalog.aplicar_importacion(jsonb) to service_role;

commit;
