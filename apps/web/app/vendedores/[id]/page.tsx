import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

import { EditorVendedor, type AsesorEditable } from "./EditorVendedor";

export const dynamic = "force-dynamic";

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

export default async function VendedorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = getAdminClient();

  if (admin === null) {
    return (
      <AppShell>
        <div className="p-8 text-sm">Supabase no está configurado en este entorno.</div>
      </AppShell>
    );
  }

  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const { data, error } = await admin
    .schema("catalog")
    .from("sellers")
    .select("id,code,full_name,whatsapp_e164,email,commission_rate,is_active")
    .eq("id", id)
    .maybeSingle();

  if (error !== null || data === null) notFound();

  const asesor = data as unknown as AsesorEditable;

  const [{ data: canal }, { data: pedidos }] = await Promise.all([
    admin
      .schema("catalog")
      .from("channels")
      .select("domain,slug")
      .limit(1)
      .maybeSingle<{ domain: string | null; slug: string }>(),
    admin
      .schema("catalog")
      .from("orders")
      .select("status,subtotal_cents,commission_cents,created_at")
      .eq("seller_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const base = normalizarBase(canal?.domain);
  const enlace = `${base}/?a=${encodeURIComponent(asesor.code)}`;
  const qr = await QRCode.toDataURL(enlace, { margin: 1, width: 320 });

  const filas = (pedidos ?? []) as Array<{
    status: string;
    subtotal_cents: number;
    commission_cents: number | null;
    created_at: string;
  }>;
  const confirmados = filas.filter((p) =>
    ["confirmed", "dispatched", "delivered"].includes(p.status),
  );
  const bruto = confirmados.reduce((a, p) => a + p.subtotal_cents, 0);
  const comision = confirmados.reduce((a, p) => a + (p.commission_cents ?? 0), 0);
  const ticket = confirmados.length > 0 ? Math.round(bruto / confirmados.length) : 0;

  return (
    <AppShell>
      <div className="space-y-6 p-6">
        <header>
          <Link href="/vendedores" className="text-xs text-[var(--color-neutral-500)] hover:underline">
            ← Volver a vendedores
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-[var(--color-neutral-900)]">
            {asesor.full_name}
          </h1>
          <p className="text-xs text-[var(--color-neutral-500)]">
            Código <code className="rounded bg-[var(--color-neutral-100)] px-1">{asesor.code}</code>
          </p>
        </header>

        <section className="grid gap-3 sm:grid-cols-4">
          {[
            { t: "Pedidos", v: String(confirmados.length) },
            { t: "Ventas", v: pesos(bruto) },
            { t: "Comisión", v: pesos(comision) },
            { t: "Ticket medio", v: pesos(ticket) },
          ].map((k) => (
            <div key={k.t} className="rounded-lg border border-[var(--color-border-subtle)] p-4">
              <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">{k.t}</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{k.v}</div>
            </div>
          ))}
        </section>

        <section className="flex flex-wrap items-center gap-5 rounded-lg border border-[var(--color-border-subtle)] p-5">
          <img src={qr} alt={`QR de ${asesor.full_name}`} width={140} height={140} />
          <div className="min-w-[260px] flex-1">
            <p className="text-sm font-medium">Enlace del asesor</p>
            <p className="mt-1 break-all rounded bg-[var(--color-neutral-100)] px-2 py-1 text-xs">
              {enlace}
            </p>
            <p className="mt-2 text-xs text-[var(--color-neutral-500)]">
              La atribución dura 90 días. Toda venta que entre por este enlace queda a su nombre.
            </p>
            <a
              href={qr}
              download={`qr-${asesor.code}.png`}
              className="mt-2 inline-block rounded-md border border-[var(--color-border-interactive)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--color-neutral-100)]"
            >
              Descargar QR
            </a>
          </div>
        </section>

        <EditorVendedor asesor={asesor} />

        <section className="rounded-lg border border-[var(--color-border-subtle)]">
          <h2 className="border-b border-[var(--color-border-subtle)] px-4 py-3 text-sm font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">
            Últimos pedidos
          </h2>
          {filas.length === 0 ? (
            <p className="px-4 py-6 text-sm text-[var(--color-neutral-500)]">
              Todavía no hay pedidos con este código.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--color-border-subtle)] text-sm">
              {filas.slice(0, 10).map((p, i) => (
                <li key={`${p.created_at}-${i}`} className="flex items-center justify-between px-4 py-2">
                  <span className="text-[var(--color-neutral-600)]">
                    {new Date(p.created_at).toLocaleDateString("es-CO")} · {p.status}
                  </span>
                  <span className="tabular-nums">{pesos(p.subtotal_cents)}</span>
                  <span className="tabular-nums text-[var(--color-neutral-600)]">
                    comisión {pesos(p.commission_cents ?? 0)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
