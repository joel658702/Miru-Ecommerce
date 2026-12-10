import React from "react";
import Link from "next/link";
import QRCode from "qrcode";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

import { NuevoVendedor } from "./NuevoVendedor";
import { FilaVendedor } from "./FilaVendedor";
import type { Asesor, Metricas } from "./tipos";

/**
 * Asesores con enlace propio.
 *
 * Cada asesor tiene un código que viaja en la URL (?a=CODIGO). La landing lo
 * guarda 90 días, el pedido se le atribuye y su 30 % queda registrado en
 * `commission_cents`. Aquí se administran, se comparte su enlace y se ve lo
 * que ha vendido.
 */

export const dynamic = "force-dynamic";

interface PedidoFila {
  seller_id: string | null;
  status: string;
  subtotal_cents: number;
  commission_cents: number | null;
}

/** El canal guarda el dominio sin esquema: se normaliza a URL absoluta. */
function normalizarBase(dominio: string | null | undefined): string {
  const limpio = (dominio ?? "").trim().replace(/\/+$/, "");
  if (limpio === "") return "https://rumi.mirugrow.co";
  return /^https?:\/\//i.test(limpio) ? limpio : `https://${limpio}`;
}

const pesos = (c: number): string =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Math.round(c / 100));

export default async function VendedoresPage() {
  const admin = getAdminClient();

  if (admin === null) {
    return (
      <AppShell>
        <div className="p-8 text-sm">Supabase no está configurado en este entorno.</div>
      </AppShell>
    );
  }

  const [asesoresRes, pedidosRes, canalRes] = await Promise.all([
    admin
      .schema("catalog")
      .from("sellers")
      .select("id,code,full_name,whatsapp_e164,email,commission_rate,is_active")
      .order("code"),
    admin
      .schema("catalog")
      .from("orders")
      .select("seller_id,status,subtotal_cents,commission_cents")
      .not("seller_id", "is", null),
    admin
      .schema("catalog")
      .from("channels")
      .select("domain,slug")
      .limit(1)
      .maybeSingle<{ domain: string | null; slug: string }>(),
  ]);

  const asesores = (asesoresRes.data ?? []) as Asesor[];
  const pedidos = (pedidosRes.data ?? []) as PedidoFila[];

  const base = normalizarBase(canalRes.data?.domain);

  const metricas = new Map<string, Metricas>();
  for (const p of pedidos) {
    if (p.seller_id === null) continue;
    const m = metricas.get(p.seller_id) ?? {
      pedidos: 0,
      confirmados: 0,
      brutoCents: 0,
      comisionCents: 0,
    };
    m.pedidos += 1;
    if (["confirmed", "dispatched", "delivered"].includes(p.status)) {
      m.confirmados += 1;
      m.brutoCents += p.subtotal_cents;
      m.comisionCents += p.commission_cents ?? 0;
    }
    metricas.set(p.seller_id, m);
  }

  // QR del enlace de cada asesor: se genera aquí, sin servicios externos.
  const qr = new Map<string, string>();
  for (const a of asesores) {
    const url = `${base}/?a=${encodeURIComponent(a.code)}`;
    qr.set(a.id, await QRCode.toDataURL(url, { margin: 1, width: 220 }));
  }

  const totalComision = asesores.reduce(
    (acc, a) => acc + (metricas.get(a.id)?.comisionCents ?? 0),
    0,
  );

  return (
    <AppShell>
      <div className="space-y-6 p-6">
        <header>
          <h1 className="text-xl font-semibold text-[var(--color-neutral-900)]">Vendedores</h1>
          <p className="mt-1 text-sm text-[var(--color-neutral-500)]">
            Cada asesor tiene su enlace. La venta que entra por él queda a su nombre con el{" "}
            {asesores[0] !== undefined ? Math.round(asesores[0].commission_rate * 100) : 30} % de comisión.
          </p>
        </header>

        <section className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--color-border-subtle)] p-4">
            <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">Asesores</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{asesores.length}</div>
          </div>
          <div className="rounded-lg border border-[var(--color-border-subtle)] p-4">
            <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">
              Pedidos atribuidos
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {pedidos.length}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--color-border-subtle)] p-4">
            <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">
              Comisión acumulada
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{pesos(totalComision)}</div>
          </div>
        </section>

        <NuevoVendedor />

        <section className="overflow-x-auto rounded-lg border border-[var(--color-border-subtle)]">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-[var(--color-neutral-100)] text-left text-xs uppercase tracking-wide text-[var(--color-neutral-600)]">
              <tr>
                <th className="px-4 py-3">Asesor</th>
                <th className="px-4 py-3">Contacto</th>
                <th className="px-4 py-3">Comisión</th>
                <th className="px-4 py-3">Pedidos</th>
                <th className="px-4 py-3">Comisión generada</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Enlace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border-subtle)]">
              {asesores.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--color-neutral-500)]">
                    Todavía no hay asesores. Agrega el primero arriba.
                  </td>
                </tr>
              )}
              {asesores.map((a) => (
                <FilaVendedor
                  key={a.id}
                  asesor={a}
                  metricas={
                    metricas.get(a.id) ?? { pedidos: 0, confirmados: 0, brutoCents: 0, comisionCents: 0 }
                  }
                  url={`${base}/?a=${encodeURIComponent(a.code)}`}
                  qrDataUrl={qr.get(a.id) ?? ""}
                  pesos={pesos}
                />
              ))}
            </tbody>
          </table>
        </section>

        <p className="text-xs text-[var(--color-neutral-500)]">
          Los enlaces apuntan a <span className="font-medium">{base}</span>. Comparte el enlace o el QR
          con el asesor para sus campañas: la atribución dura 90 días desde el clic.
        </p>

        <Link href="/catalogo/liquidaciones" className="text-sm text-[var(--color-neutral-700)] underline">
          Ver liquidaciones del mes →
        </Link>
      </div>
    </AppShell>
  );
}
