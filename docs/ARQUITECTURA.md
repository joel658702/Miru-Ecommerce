# Miru-Ecommerce — Arquitectura

## 1. Sistema

Plataforma centralizada de pedidos, garantías, transportadoras y finanzas para dropshipping
(Dropi, MasterShop, Effi). WebApp responsiva PC/móvil, UI en español.

## 2. Topología

Internet → Cloudflare Free (DNS/CDN/TLS/WAF) → VPS Contabo (Docker: Caddy, Next.js
standalone, ingesta Fastify, Redis+worker, cron de backups) → Supabase (PostgreSQL + Auth +
Realtime). GitHub para código y CI. Google AI Studio solo con agregados anonimizados. Vercel
descartado para producción (plan Hobby prohíbe uso comercial).

Fase actual: LOCAL-FIRST. Supabase CLI + Redis en Docker del desarrollador. Sin cuentas nube
creadas todavía.

Estado actual (13-nov-2026): la WebApp demo está publicada en Vercel
(https://miru-ecommerce-1.vercel.app) solo para revisión de UI. No es producción, no se
conecta a Supabase y no cambia la topología objetivo.

## 3. Decisiones bloqueadas

Ver AGENTS.md (reglas operativas) y docs/CONTEXT.md (registro de decisiones). No duplicar aquí.

## 4. Mitigaciones del plan gratuito

- BD 500 MB: montos en BIGINT centavos, purga de webhook_events a 14 días, auditoría solo de
  cambios sensibles.
- Realtime (200 conexiones / cuota mensual de mensajes): suscripción a
  dashboard_metrics_daily (1 fila/día/tenant), pausa con pestaña oculta, debounce.
- Sin backups automáticos: cron en VPS con pg_dump cifrado → Cloudflare R2.
- Pausa por inactividad a 7 días: tráfico de webhooks + cron diario.
- IA gratuita entrena con datos: prohibido enviar PII o datos financieros.

## 5. Contrato canónico Miru v1

Se implementa en packages/shared (tarea P3). Validación HMAC-SHA256 sobre body crudo, ventana
de timestamp ±300s, idempotencia por unique(connection_id, external_event_id), orden por
external_updated_at.

Los payloads nativos de Dropi/MasterShop/Effi son DESCONOCIDOS: prohibido inventarlos; se
requieren sus documentos oficiales.

## 6. Enmiendas al esquema aprobado

### E-01 — guarda NULL en add_owner()

Motivo: al sembrar como superusuario, auth.uid() es NULL y viola el NOT NULL de
tenant_members. Reemplazar la función add_owner() por:

```sql
create function public.add_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    insert into tenant_members values (new.id, auth.uid(), 'owner');
  end if;
  return new;
end $$;
```

El resto del esquema permanece idéntico. El trigger trg_owner no cambia.

## 7. Diferidos (no implementar)

- Regla de cobro del 5% en devoluciones/cancelaciones: decisión del dueño, llegará como orden
  individual. El cálculo actual (5% por item sobre venta bruta, totalizado) permanece.
- Creación de cuentas nube y despliegue a VPS.

## 8. Esquema de base de datos

El SQL aprobado lo pega el humano en supabase/migrations/0001_init.sql, aplicando la enmienda
E-01. Ningún agente lo reescribe.

**Excepción registrada (18-nov-2026):** el dueño autorizó al agente a **redactar** el esquema y lo
**aprobó** el mismo día. El fee por ítem es 5 % redondeado al centavo más cercano (mitad hacia
arriba). Detalle en [`ESTADO.md`](ESTADO.md#3-esquema-de-base-de-datos).

## 9. Multi-tenant: alta de proveedores

**Modelo:** un proveedor que se inscribe (Naty Okis hoy; mañana otro en
MasterShop, Dropi o Effi) es **un tenant**. Cada tenant tiene su propia interfaz,
sus pedidos y sus conexiones; no se comparte nada entre tenants.

Lo que ya soporta el esquema aprobado:

- `tenants` + `tenant_members` (`owner`/`operador`) definen la pertenencia.
- `connections` tiene `unique (tenant_id, plataforma)`: un tenant puede tener
  MasterShop y Dropi a la vez, pero una sola conexión por plataforma.
- RLS en todas las tablas: cada usuario solo ve su tenant.
- El `connection_id` es por conexión, y el token de la URL del webhook se deriva
  de ese id con el secreto del servidor. **No se comparte entre tenants.**

Lo que falta para que sea operativo:

1. **Alta desde la WebApp.** `/conexiones` hoy es solo lectura sobre datos de
   demo. Falta el flujo que crea tenant + miembro + conexión y muestra la URL
   con su token.
2. **Credencial por conexión.** El esquema no tiene dónde guardar la API Key de
   cada proveedor. Sin eso no hay _pull_ multi-tenant: solo webhooks (que no
   necesitan llave, solo la URL).
3. **Onboarding.** Quien se inscribe debe poder conectar su cuenta solo, sin que
   el dueño de Miru toque el servidor.

### Decisión pendiente: dónde vive la API Key de cada conexión

| Opción                                                               | Ventaja                                      | Coste                             |
| -------------------------------------------------------------------- | -------------------------------------------- | --------------------------------- |
| Columna cifrada en `connections` (AES-256-GCM, clave en el servidor) | Una fila, lectura directa, RLS sin políticas | Migración; rotación manual        |
| Tabla `connection_credentials` separada                              | Aísla el secreto de la fila de conexión      | Migración; un join                |
| Supabase Vault (pgsodium)                                            | Cifrado gestionado por la plataforma         | Depende de la extensión y su plan |

Ninguna se implementa sin aprobación y migración pegada por el humano. La
recomendación es la **columna cifrada**: menos superficie y el mismo aislamiento
por RLS (tabla sin políticas, solo `service_role`).

## 10. Estado actual de la WebApp (demo)

Registro de avance por fases: [`ESTADO.md`](ESTADO.md).

- **Despliegue demo**: https://miru-ecommerce-1.vercel.app — solo para revisión de UI. No es
  producción y no se conecta a Supabase.
- **Rutas** (App Router, pre-renderizadas): `/`, `/pedidos`, `/garantias`, `/productos`,
  `/finanzas`, `/conexiones`, `/login`.
- **Datos ficticios**: `apps/web/src/data/demo-data-source.ts` detrás de la interfaz
  `DataSource` (`apps/web/src/data/data-source.ts`), que es el punto de intercambio para P8b.
- **Auth real contra Supabase local (18-nov-2026)**: `/login` hace `signInWithPassword` y
  persiste la sesión en cookies (`@supabase/ssr`); `apps/web/proxy.ts` refresca el token en
  cada navegación y `Header` muestra el operador con opción de salir. Sin
  `NEXT_PUBLIC_SUPABASE_*` la WebApp sigue en modo demo y `/login` muestra «Conexión pendiente».
- **Sin datos reales todavía**: no hay tablas (el esquema es un placeholder pendiente del
  dueño), así que el `DataSource` sigue siendo el de demo. `.env*` se lee desde `apps/web`.
- **Montos**: se formatean con `formatCOP` de `@miru/shared`. `feeMiruCents` y
  `tasaEntregaEfectiva` son `null` en demo y se muestran como «—»: el fee no se calcula en el
  cliente (D-05).
- **Branding**: `apps/web/public/brand/` (SVG, póster y video animado del login).
- **Build**: `apps/web` construye primero `@miru/shared` (`pnpm --filter @miru/shared build`) y
  después `next build --webpack`. El paquete compartido se consume desde `dist/`, por eso el
  orden importa en cualquier entorno limpio.
- **Despliegue Vercel**: el proyecto apunta a `apps/web` como _Root Directory_ y debe tener
  activado «Include source files outside of the Root Directory in the Build Step» (si no,
  `@miru/shared` no existe en el sandbox de build). `apps/web/vercel.json` fija framework,
  comando de instalación y de build. No se despliega `apps/ingest`.
