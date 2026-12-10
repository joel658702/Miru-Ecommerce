"use client";

import React, { useActionState, useState } from "react";

import { crearVendedor, type ResultadoVendedor } from "./actions";

const campo =
  "mt-1 w-full rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm";

export function NuevoVendedor(): React.JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const [estado, accion, guardando] = useActionState(
    async (_prev: ResultadoVendedor | null, formData: FormData) => crearVendedor(formData),
    null,
  );

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="rounded-md bg-[var(--color-accent-emerald)] px-4 py-2 text-sm font-semibold text-white"
      >
        + Agregar asesor
      </button>
    );
  }

  return (
    <form
      action={accion}
      className="space-y-4 rounded-lg border border-[var(--color-border-subtle)] p-5"
    >
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-neutral-600)]">
        Nuevo asesor
      </h2>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium">Nombre completo</span>
          <input name="full_name" required minLength={3} maxLength={120} className={campo} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Código del enlace</span>
          <input
            name="code"
            required
            minLength={4}
            maxLength={16}
            pattern="[A-Za-z0-9-]{4,16}"
            placeholder="ANA01"
            className={`${campo} uppercase`}
          />
          <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
            Queda en la URL: <code>?a=CODIGO</code>. Mayúsculas, números y guion.
          </span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">WhatsApp (celular)</span>
          <input
            name="whatsapp"
            required
            inputMode="tel"
            placeholder="3001234567"
            className={campo}
          />
          <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
            A este número irá el botón de la landing cuando la venta venga de su enlace.
          </span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Correo (opcional)</span>
          <input name="email" type="email" maxLength={160} className={campo} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Comisión (%)</span>
          <input
            name="commission"
            defaultValue={30}
            inputMode="decimal"
            min={0}
            max={100}
            className={campo}
          />
        </label>
        <label className="flex items-center gap-2 text-sm md:mt-6">
          <input type="checkbox" name="is_active" defaultChecked className="h-4 w-4" />
          <span>Activo desde ya</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={guardando}
          className="rounded-md bg-[var(--color-accent-emerald)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {guardando ? "Guardando…" : "Crear asesor"}
        </button>
        <button
          type="button"
          onClick={() => setAbierto(false)}
          className="rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm"
        >
          Cancelar
        </button>
      </div>

      {estado !== null && (
        <p
          role="status"
          className={`rounded border px-3 py-2 text-sm ${
            estado.ok
              ? "border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]"
              : "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]"
          }`}
        >
          {estado.ok ? estado.mensaje : `Error: ${estado.error}`}
        </p>
      )}
    </form>
  );
}
