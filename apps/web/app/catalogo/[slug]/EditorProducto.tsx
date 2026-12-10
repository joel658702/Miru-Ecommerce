"use client";

import React, { useActionState, useState, useTransition } from "react";

import {
  actualizarStock,
  cambiarActivo,
  eliminarProducto,
  guardarProducto,
  type ResultadoAccion,
} from "../actions";
import { SubidorImagenes } from "./SubidorImagenes";

interface Variante {
  sku: string;
  label: string;
  price_cents: number;
  compare_at_cents: number;
  stock: number;
  active: boolean;
}

export interface ProductoEditable {
  slug: string;
  name: string;
  short_name: string;
  subtitle: string;
  category: string;
  tagline: string;
  description: string;
  price_from_cents: number;
  cost_cents: number | null;
  active: boolean;
  images: Array<{ src: string; alt?: string }>;
  variants: Variante[];
}

const pesos = (c: number): string =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(
    Math.round(c / 100),
  );

function Aviso({ resultado }: { resultado: ResultadoAccion | null }): React.JSX.Element | null {
  if (resultado === null) return null;
  const ok = resultado.ok;
  return (
    <p
      role="status"
      className={`mt-2 rounded border px-3 py-2 text-sm ${
        ok
          ? "border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]"
          : "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]"
      }`}
    >
      {ok ? resultado.mensaje : `Error: ${resultado.error}`}
    </p>
  );
}

const campo =
  "mt-1 w-full rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm";

export function EditorProducto({ producto }: { producto: ProductoEditable }): React.JSX.Element {
  const [estado, accion, guardando] = useActionState(
    async (_prev: ResultadoAccion | null, formData: FormData) => guardarProducto(formData),
    null,
  );
  const [estadoActivo, setEstadoActivo] = useState<ResultadoAccion | null>(null);
  const [estadoStock, setEstadoStock] = useState<Record<string, ResultadoAccion | null>>({});
  const [estadoBorrar, setEstadoBorrar] = useState<ResultadoAccion | null>(null);
  const [pendiente, startTransition] = useTransition();

  const [imagenes, setImagenes] = useState<string>(
    producto.images.map((i) => i.src).join("\n"),
  );

  const agregarImagenes = (urls: string[]): void => {
    setImagenes((prev) => {
      const actuales = prev.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const nuevas = urls.filter((u) => !actuales.includes(u));
      return [...actuales, ...nuevas].join("\n");
    });
  };

  const listaPrevia = imagenes.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const alternarActivo = (): void => {
    startTransition(async () => {
      const r = await cambiarActivo(producto.slug, !producto.active);
      setEstadoActivo(r);
    });
  };

  const borrar = (): void => {
    if (!window.confirm(`¿Eliminar "${producto.name}"? Si tiene pedidos, se desactivará.`)) return;
    startTransition(async () => {
      const r = await eliminarProducto(producto.slug);
      setEstadoBorrar(r);
    });
  };

  const guardarStock = (sku: string) => (formData: FormData): void => {
    startTransition(async () => {
      const r = await actualizarStock(formData);
      setEstadoStock((prev) => ({ ...prev, [sku]: r }));
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`rounded border px-2 py-0.5 text-xs ${
            producto.active
              ? "border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]"
              : "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]"
          }`}
        >
          {producto.active ? "Visible en la landing" : "Oculto en la landing"}
        </span>
        <button
          type="button"
          onClick={alternarActivo}
          disabled={pendiente}
          className="rounded-md border border-[var(--color-border-interactive)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--color-neutral-100)] disabled:opacity-50"
        >
          {producto.active ? "Ocultar de la landing" : "Publicar en la landing"}
        </button>
        <button
          type="button"
          onClick={borrar}
          disabled={pendiente}
          className="rounded-md border border-[var(--color-danger-border)] px-3 py-1.5 text-sm font-medium text-[var(--color-danger-text)] hover:bg-[var(--color-danger-bg)] disabled:opacity-50"
        >
          Eliminar producto
        </button>
      </div>
      <Aviso resultado={estadoActivo} />
      <Aviso resultado={estadoBorrar} />

      <form action={accion} className="space-y-4 rounded-lg border border-[var(--color-border-subtle)] p-5">
        <input type="hidden" name="slug" value={producto.slug} />

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm">
            <span className="font-medium">Nombre</span>
            <input name="name" defaultValue={producto.name} required maxLength={160} className={campo} />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Nombre corto</span>
            <input name="short_name" defaultValue={producto.short_name} maxLength={80} className={campo} />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Categoría</span>
            <input name="category" defaultValue={producto.category} maxLength={40} className={campo} />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Subtítulo / notas</span>
            <input name="subtitle" defaultValue={producto.subtitle} maxLength={200} className={campo} />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Precio de venta (COP)</span>
            <input
              name="price_cents"
              defaultValue={Math.round(producto.price_from_cents / 100)}
              inputMode="numeric"
              className={campo}
            />
            <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
              Actual: {pesos(producto.price_from_cents)}
            </span>
          </label>
          <label className="block text-sm">
            <span className="font-medium">Costo (COP, interno)</span>
            <input
              name="cost_cents"
              defaultValue={producto.cost_cents === null ? "" : Math.round(producto.cost_cents / 100)}
              inputMode="numeric"
              className={campo}
            />
            <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
              Nunca se muestra en la landing.
            </span>
          </label>
        </div>

        <label className="block text-sm">
          <span className="font-medium">Gancho comercial</span>
          <input name="tagline" defaultValue={producto.tagline} maxLength={200} className={campo} />
        </label>

        <label className="block text-sm">
          <span className="font-medium">Descripción</span>
          <textarea name="description" defaultValue={producto.description} rows={4} className={campo} />
        </label>

        <div className="block text-sm">
          <span className="font-medium">Imágenes</span>
          <SubidorImagenes slug={producto.slug} onSubidas={agregarImagenes} />

          {listaPrevia.length > 0 && (
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {listaPrevia.map((src) => (
                <li key={src} className="relative overflow-hidden rounded border border-[var(--color-border-subtle)]">
                  <img src={src} alt="" className="h-24 w-full object-cover" />
                  <button
                    type="button"
                    onClick={() =>
                      setImagenes((prev) =>
                        prev.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "" && l !== src).join("\n"),
                      )
                    }
                    className="absolute right-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white"
                    aria-label={`Quitar ${src}`}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          <label className="mt-3 block">
            <span className="text-xs text-[var(--color-neutral-500)]">
              O pega URLs directamente (una por línea)
            </span>
            <textarea
              name="images"
              value={imagenes}
              onChange={(e) => setImagenes(e.target.value)}
              rows={3}
              className={campo}
              placeholder="https://…/foto.jpg"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={producto.active} className="h-4 w-4" />
          <span>Activo (si se desmarca, desaparece de la landing)</span>
        </label>

        <button
          type="submit"
          disabled={guardando}
          className="rounded-md bg-[var(--color-accent-emerald)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {guardando ? "Guardando…" : "Guardar cambios"}
        </button>
        <Aviso resultado={estado} />
      </form>

      <section className="rounded-lg border border-[var(--color-border-subtle)] p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">
          Inventario por presentación
        </h2>
        <p className="mt-1 text-xs text-[var(--color-neutral-500)]">
          Cada cambio queda auditado en el libro de movimientos.
        </p>
        <div className="mt-3 space-y-3">
          {producto.variants.map((v) => (
            <form
              key={v.sku}
              action={guardarStock(v.sku)}
              className="flex flex-wrap items-end gap-3 rounded border border-[var(--color-border-subtle)] p-3"
            >
              <input type="hidden" name="sku" value={v.sku} />
              <div className="min-w-[160px]">
                <div className="text-sm font-medium">{v.label}</div>
                <div className="text-xs text-[var(--color-neutral-500)]">{v.sku}</div>
              </div>
              <div className="text-xs text-[var(--color-neutral-600)]">
                Precio: <span className="tabular-nums">{pesos(v.price_cents)}</span>
              </div>
              <label className="block text-sm">
                <span className="text-xs font-medium">Stock</span>
                <input
                  name="stock"
                  defaultValue={v.stock}
                  inputMode="numeric"
                  className="mt-1 w-24 rounded-md border border-[var(--color-border-interactive)] px-2 py-1.5 text-sm"
                />
              </label>
              <label className="block flex-1 text-sm">
                <span className="text-xs font-medium">Motivo</span>
                <input
                  name="motivo"
                  defaultValue="ajuste manual"
                  className="mt-1 w-full rounded-md border border-[var(--color-border-interactive)] px-2 py-1.5 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={pendiente}
                className="rounded-md border border-[var(--color-border-interactive)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--color-neutral-100)] disabled:opacity-50"
              >
                Actualizar
              </button>
              <div className="w-full">
                <Aviso resultado={estadoStock[v.sku] ?? null} />
              </div>
            </form>
          ))}
        </div>
      </section>
    </div>
  );
}
