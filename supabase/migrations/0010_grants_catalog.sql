-- 0010 · Permisos de los roles de PostgREST sobre el esquema catalog
--
-- Contexto: al crear `catalog.sellers` (0009) no se otorgaron privilegios a
-- `service_role`, que es el rol con el que el panel escribe. Resultado: la
-- pantalla de vendedores fallaba con "permission denied for table sellers"
-- aunque la tabla existiera y RLS estuviera desactivado.
--
-- En PostgreSQL el privilegio no viene con la creación: hay que concederlo.
-- Las tablas antiguas (products, variants...) sí lo tenían porque se crearon
-- con el editor de Supabase, que aplica los grants por defecto.

begin;

grant select, insert, update, delete on catalog.sellers to service_role;
grant select on catalog.sellers to anon, authenticated;

grant select on catalog.seller_liquidations to service_role, authenticated;

-- Que no vuelva a pasar con tablas y vistas nuevas del esquema.
alter default privileges in schema catalog
    grant select, insert, update, delete on tables to service_role;

alter default privileges in schema catalog
    grant select on tables to authenticated, anon;

commit;

-- Comprobación:
--   select grantee, string_agg(privilege_type, ',' order by privilege_type)
--     from information_schema.role_table_grants
--    where table_schema = 'catalog' and table_name = 'sellers'
--    group by grantee;
