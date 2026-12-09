import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/layout/AppShell";
import { getAdminClient } from "@/src/server/admin";

import { EditorProducto, type ProductoEditable } from "./EditorProducto";

export const dynamic = "force-dynamic";

export default async function EditarProductoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const admin = getAdminClient();

  if (admin === null) {
    return (
      <AppShell>
        <div className="p-8 text-sm">Supabase no está configurado en este entorno.</div>
      </AppShell>
    );
  }

  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) notFound();

  const { data, error } = await admin
    .schema("catalog")
    .from("products")
    .select(
      "slug,name,short_name,subtitle,category,tagline,description,price_from_cents,cost_cents,active,images,variants(sku,label,price_cents,compare_at_cents,stock,active)",
    )
    .eq("slug", slug)
    .maybeSingle();

  if (error !== null || data === null) notFound();

  const producto = data as unknown as ProductoEditable;

  return (
    <AppShell>
      <div className="space-y-5 p-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link
              href="/catalogo"
              className="text-xs text-[var(--color-neutral-500)] hover:underline"
            >
              ← Volver al catálogo
            </Link>
            <h1 className="mt-1 text-xl font-semibold text-[var(--color-neutral-900)]">
              {producto.name}
            </h1>
            <p className="text-xs text-[var(--color-neutral-500)]">/{producto.slug}</p>
          </div>
        </header>

        <EditorProducto producto={producto} />
      </div>
    </AppShell>
  );
}
