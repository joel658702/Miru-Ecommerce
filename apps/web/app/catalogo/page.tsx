import React from "react";
import Link from "next/link";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

/**
 * Catálogo maestro e inventario unificado.
 *
 * Lee del esquema `catalog`: los 102 productos (94 perfumes reales) con sus
 * variantes y stock, y en qué landings está publicado cada uno.
 *
 * Es un server component: la consulta se hace en el servidor con la clave de
 * servicio y nunca se expone al navegador.
 */

export const dynamic = "force-dynamic";

interface Variante {
  sku: string;
  label: string;
  price_cents: number;
  stock: number;
  active: boolean;
}

interface Producto {
  id: string;
  slug: string;
  name: string;
  category: string;
  price_from_cents: number;
  cost_cents: number | null;
  active: boolean;
  variants: Variante[];
}

interface Canal {
  id: string;
  slug: string;
  name: string;
  whatsapp_e164: string;
  commission_rate: number;
  is_active: boolean;
}

const formatoCOP = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

const pesos = (centavos: number): string => formatoCOP.format(Math.round(centavos / 100));

export default async function CatalogoPage() {
  const admin = getAdminClient();

  if (admin === null) {
    return (
      <AppShell>
        <div className="p-8">
          <h1 className="text-xl font-semibold">Catálogo</h1>
          <p className="mt-2 text-sm text-[var(--color-neutral-600)]">
            Supabase no está configurado en este entorno.
          </p>
        </div>
      </AppShell>
    );
  }

  const [productosRes, canalesRes, asignRes] = await Promise.all([
    admin
      .schema("catalog")
      .from("products")
      .select("id,slug,name,category,price_from_cents,cost_cents,active,variants(sku,label,price_cents,stock,active)")
      .order("sort_order", { ascending: true }),
    admin
      .schema("catalog")
      .from("channels")
      .select("id,slug,name,whatsapp_e164,commission_rate,is_active")
      .order("slug"),
    admin.schema("catalog").from("assignments").select("channel_id,product_id,is_published"),
  ]);

  const productos = (productosRes.data ?? []) as unknown as Producto[];
  const canales = (canalesRes.data ?? []) as unknown as Canal[];
  const asignaciones = (asignRes.data ?? []) as Array<{
    channel_id: string;
    product_id: string;
    is_published: boolean;
  }>;

  const publicadosPorCanal = new Map<string, Set<string>>();
  for (const a of asignaciones) {
    if (!a.is_published) continue;
    const set = publicadosPorCanal.get(a.channel_id) ?? new Set<string>();
    set.add(a.product_id);
    publicadosPorCanal.set(a.channel_id, set);
  }

  const totalUnidades = productos.reduce(
    (acc, p) => acc + (p.variants ?? []).reduce((s, v) => s + (v.stock ?? 0), 0),
    0,
  );
  const agotados = productos.filter((p) =>
    (p.variants ?? []).every((v) => (v.stock ?? 0) <= 0),
  ).length;

  return (
    <AppShell>
      <div className="space-y-6 p-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-[var(--color-neutral-900)]">
              Catálogo maestro
            </h1>
            <p className="mt-1 text-sm text-[var(--color-neutral-600)]">
              Un solo inventario para todas las landings. El stock que se descuenta aquí es el
              que ve Rumi y las próximas tiendas.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/catalogo/importar"
              className="rounded-md bg-[var(--color-accent-emerald)] px-3 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              Cargar inventario (CSV)
            </Link>
            <Link
            href="/catalogo/liquidaciones"
            className="rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm font-medium hover:bg-[var(--color-neutral-100)]"
          >
            Ver liquidaciones
          </Link>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { etiqueta: "Productos", valor: productos.length },
            { etiqueta: "Variantes", valor: productos.reduce((a, p) => a + (p.variants?.length ?? 0), 0) },
            { etiqueta: "Unidades en bodega", valor: totalUnidades.toLocaleString("es-CO") },
            { etiqueta: "Sin stock", valor: agotados },
          ].map((kpi) => (
            <div
              key={kpi.etiqueta}
              className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface,#fff)] p-4"
            >
              <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">
                {kpi.etiqueta}
              </div>
              <div className="mt-1 text-2xl font-semibold text-[var(--color-neutral-900)]">
                {kpi.valor}
              </div>
            </div>
          ))}
        </section>

        <section className="rounded-lg border border-[var(--color-border-subtle)]">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--color-neutral-100)] text-left text-xs uppercase tracking-wide text-[var(--color-neutral-600)]">
                <tr>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3">Variantes y stock</th>
                  <th className="px-4 py-3 text-right">Precio</th>
                  <th className="px-4 py-3">Publicado en</th>
                </tr>
              </thead>
              <tbody>
                {productos.map((p) => {
                  const stockTotal = (p.variants ?? []).reduce((s, v) => s + (v.stock ?? 0), 0);
                  const landings = canales.filter((c) =>
                    publicadosPorCanal.get(c.id)?.has(p.id),
                  );
                  return (
                    <tr key={p.id} className="border-t border-[var(--color-border-subtle)]">
                      <td className="px-4 py-3">
                        <Link
                          href={`/catalogo/${p.slug}`}
                          className="font-medium text-[var(--color-neutral-900)] hover:underline"
                        >
                          {p.name}
                        </Link>
                        <div className="flex items-center gap-2 text-xs text-[var(--color-neutral-500)]">
                          <span>{p.slug}</span>
                          {!p.active && (
                            <span className="rounded border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-1.5 py-0.5 text-[var(--color-danger-text)]">
                              oculto
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--color-neutral-700)]">{p.category}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {(p.variants ?? []).map((v) => (
                            <span
                              key={v.sku}
                              className={`rounded border px-2 py-0.5 text-xs ${
                                v.stock > 0
                                  ? "border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]"
                                  : "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]"
                              }`}
                              title={v.sku}
                            >
                              {v.label}: {v.stock}
                            </span>
                          ))}
                        </div>
                        <div className="mt-1 text-xs text-[var(--color-neutral-500)]">
                          {stockTotal} unidades en total
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[var(--color-neutral-900)]">
                        {pesos(p.price_from_cents)}
                      </td>
                      <td className="px-4 py-3">
                        {landings.length === 0 ? (
                          <span className="text-xs text-[var(--color-neutral-500)]">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {landings.map((c) => (
                              <span
                                key={c.id}
                                className="rounded bg-[var(--color-neutral-100)] px-2 py-0.5 text-xs text-[var(--color-neutral-700)]"
                                title={`${c.name} · WhatsApp ${c.whatsapp_e164}`}
                              >
                                {c.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">
            Landings activas
          </h2>
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            {canales.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-[var(--color-border-subtle)] p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--color-neutral-900)]">{c.name}</span>
                  <span className="rounded bg-[var(--color-neutral-100)] px-2 py-0.5 text-xs">
                    /{c.slug}
                  </span>
                </div>
                <dl className="mt-2 space-y-1 text-xs text-[var(--color-neutral-600)]">
                  <div className="flex justify-between">
                    <dt>WhatsApp</dt>
                    <dd className="tabular-nums">{c.whatsapp_e164}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Comisión del dueño</dt>
                    <dd>{Math.round(Number(c.commission_rate) * 100)} %</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Productos publicados</dt>
                    <dd>{publicadosPorCanal.get(c.id)?.size ?? 0}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
