import React from "react";
import Link from "next/link";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

/**
 * Liquidaciones por landing y por dueño.
 *
 * Cada landing tiene un usuario dueño que gana el 30 % del valor del artículo
 * vendido (tasa configurable por canal). Aquí se ve, mes a mes:
 *   bruto facturado · lo que se le paga al dueño · lo que queda para Miru.
 *
 * Solo cuentan pedidos confirmados, despachados o entregados: lo que está
 * pendiente de confirmación todavía puede caerse.
 */

export const dynamic = "force-dynamic";

interface Liquidacion {
  channel_id: string;
  landing: string;
  owner_id: string | null;
  owner_email: string | null;
  periodo: string;
  pedidos: number;
  bruto_cents: number;
  comision_dueno_cents: number;
  ingreso_miru_cents: number;
}

const formatoCOP = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});
const pesos = (c: number): string => formatoCOP.format(Math.round(Number(c) / 100));

const mes = (iso: string): string =>
  new Date(iso).toLocaleDateString("es-CO", { month: "long", year: "numeric" });

export default async function LiquidacionesPage() {
  const admin = getAdminClient();

  if (admin === null) {
    return (
      <AppShell>
        <div className="p-8 text-sm">Supabase no está configurado en este entorno.</div>
      </AppShell>
    );
  }

  const { data, error } = await admin
    .schema("catalog")
    .from("liquidations")
    .select("*")
    .order("periodo", { ascending: false });

  const filas = (data ?? []) as Liquidacion[];

  const totales = filas.reduce(
    (acc, f) => ({
      pedidos: acc.pedidos + Number(f.pedidos),
      bruto: acc.bruto + Number(f.bruto_cents),
      dueno: acc.dueno + Number(f.comision_dueno_cents),
      miru: acc.miru + Number(f.ingreso_miru_cents),
    }),
    { pedidos: 0, bruto: 0, dueno: 0, miru: 0 },
  );

  return (
    <AppShell>
      <div className="space-y-6 p-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-[var(--color-neutral-900)]">
              Liquidaciones
            </h1>
            <p className="mt-1 text-sm text-[var(--color-neutral-600)]">
              Cuánto se le paga a cada dueño de landing y cuánto queda para Miru. Se calcula
              sobre pedidos confirmados, despachados o entregados.
            </p>
          </div>
          <Link
            href="/catalogo"
            className="rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm font-medium hover:bg-[var(--color-neutral-100)]"
          >
            Volver al catálogo
          </Link>
        </header>

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { etiqueta: "Pedidos liquidados", valor: totales.pedidos.toLocaleString("es-CO") },
            { etiqueta: "Facturado bruto", valor: pesos(totales.bruto) },
            { etiqueta: "A pagar a dueños", valor: pesos(totales.dueno) },
            { etiqueta: "Ingreso Miru", valor: pesos(totales.miru) },
          ].map((k) => (
            <div
              key={k.etiqueta}
              className="rounded-lg border border-[var(--color-border-subtle)] p-4"
            >
              <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">
                {k.etiqueta}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--color-neutral-900)]">
                {k.valor}
              </div>
            </div>
          ))}
        </section>

        {error !== null ? (
          <p className="text-sm text-[var(--color-danger-text)]">
            No se pudo leer la liquidación: {error.message}
          </p>
        ) : filas.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--color-border-subtle)] p-8 text-center">
            <p className="text-sm font-medium text-[var(--color-neutral-900)]">
              Todavía no hay nada que liquidar
            </p>
            <p className="mt-1 text-sm text-[var(--color-neutral-600)]">
              Aparecerá aquí el primer pedido que pase a <em>confirmado</em>, <em>despachado</em> o{" "}
              <em>entregado</em>.
            </p>
          </div>
        ) : (
          <section className="overflow-x-auto rounded-lg border border-[var(--color-border-subtle)]">
            <table className="w-full text-sm">
              <thead className="bg-[var(--color-neutral-100)] text-left text-xs uppercase tracking-wide text-[var(--color-neutral-600)]">
                <tr>
                  <th className="px-4 py-3">Landing</th>
                  <th className="px-4 py-3">Dueño</th>
                  <th className="px-4 py-3">Periodo</th>
                  <th className="px-4 py-3 text-right">Pedidos</th>
                  <th className="px-4 py-3 text-right">Bruto</th>
                  <th className="px-4 py-3 text-right">Al dueño (30 %)</th>
                  <th className="px-4 py-3 text-right">Miru</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr
                    key={`${f.channel_id}-${f.periodo}`}
                    className="border-t border-[var(--color-border-subtle)]"
                  >
                    <td className="px-4 py-3 font-medium">{f.landing}</td>
                    <td className="px-4 py-3 text-[var(--color-neutral-700)]">
                      {f.owner_email ?? "sin dueño asignado"}
                    </td>
                    <td className="px-4 py-3 capitalize">{mes(f.periodo)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{f.pedidos}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{pesos(f.bruto_cents)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium">
                      {pesos(f.comision_dueno_cents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {pesos(f.ingreso_miru_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </AppShell>
  );
}
