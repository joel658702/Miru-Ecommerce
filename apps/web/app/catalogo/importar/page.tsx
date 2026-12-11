import React from "react";
import Link from "next/link";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

import { CargadorCsv } from "./CargadorCsv";

/**
 * Carga masiva del inventario.
 *
 * El archivo CSV es la FOTO COMPLETA: lo que aparece se crea o actualiza, y lo
 * que no aparece se desactiva (sin borrarse, conservando sus imágenes).
 */

export const dynamic = "force-dynamic";

interface FilaVariante {
  sku: string;
  label: string;
  active: boolean;
  products: { name: string; active: boolean } | null;
}

export default async function ImportarPage() {
  const admin = getAdminClient();

  if (admin === null) {
    return (
      <AppShell>
        <div className="p-8 text-sm">Supabase no está configurado en este entorno.</div>
      </AppShell>
    );
  }

  const { data } = await admin
    .schema("catalog")
    .from("variants")
    .select("sku,label,active,products(name,active)")
    .order("sku");

  const filas = (data ?? []) as unknown as FilaVariante[];

  const existentes = filas.map((f) => ({
    sku: f.sku,
    nombre: `${f.products?.name ?? f.sku} · ${f.label}`,
    activo: f.active && (f.products?.active ?? false),
  }));

  return (
    <AppShell>
      <div className="space-y-5 p-6">
        <header>
          <Link href="/catalogo" className="text-xs text-[var(--color-neutral-500)] hover:underline">
            ← Volver al catálogo
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-[var(--color-neutral-900)]">
            Cargar inventario
          </h1>
          <p className="mt-1 text-sm text-[var(--color-neutral-500)]">
            Sube el CSV con la foto completa de tu inventario. Se comparará con los{" "}
            {existentes.length} productos actuales: los códigos nuevos se crean, los que cambian
            se actualizan y los que no aparecen se desactivan sin borrarse.
          </p>
        </header>

        <CargadorCsv existentes={existentes} />

        <section className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-neutral-100)] p-4 text-xs text-[var(--color-neutral-600)]">
          <p className="font-semibold text-[var(--color-neutral-800)]">Formato del archivo</p>
          <p className="mt-1">
            CSV con cabecera. El orden de las columnas no importa; los nombres sí:
          </p>
          <pre className="mt-2 overflow-x-auto rounded bg-white p-3 text-[11px] leading-relaxed">
{`codigo,marca,nombre,presentacion,costo,cantidad,activo
RM-P003-ODYSSEY,Armaf,Odyssey Aoud,100 ml,42000,5,si`}
          </pre>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li><strong>codigo</strong> es la clave: no cambia aunque renombres el producto.</li>
            <li><strong>costo</strong> en pesos, sin puntos: <code>42000</code>. El precio de venta se calcula con el multiplicador.</li>
            <li><strong>activo</strong> acepta <code>si</code> / <code>no</code>. Si se omite, se toma como activo.</li>
            <li>Lo que <strong>no</strong> esté en el archivo queda desactivado (no se borra).</li>
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
