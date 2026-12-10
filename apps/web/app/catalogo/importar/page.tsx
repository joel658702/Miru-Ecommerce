import React from "react";
import Link from "next/link";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

import { Importador } from "./Importador";

/**
 * Importación del catálogo de bodega.
 *
 * El PDF se procesa en el navegador (no se sube a ningún servidor): se extrae
 * cada página, se compara con los productos existentes y se muestra el diff.
 * Nada se aplica hasta que el dueño revisa y confirma.
 */

export const dynamic = "force-dynamic";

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
    .from("products")
    .select("slug,name,active")
    .order("name");

  const productos = (data ?? []) as Array<{ slug: string; name: string; active: boolean }>;

  return (
    <AppShell>
      <div className="space-y-5 p-6">
        <header>
          <Link href="/catalogo" className="text-xs text-[var(--color-neutral-500)] hover:underline">
            ← Volver al catálogo
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-[var(--color-neutral-900)]">
            Importar catálogo de bodega
          </h1>
          <p className="mt-1 text-sm text-[var(--color-neutral-500)]">
            Sube el PDF del proveedor. Se comparará con los {productos.length} productos actuales:
            los nuevos se crean, los que cambian se actualizan y los que ya no aparecen se
            desactivan sin borrarse.
          </p>
        </header>

        <Importador productos={productos} />

        <p className="text-xs text-[var(--color-neutral-500)]">
          Nada se aplica hasta que pulses «Aplicar importación». Las imágenes se conservan
          siempre: el proceso solo toca costo, precio, stock y visibilidad.
        </p>
      </div>
    </AppShell>
  );
}
