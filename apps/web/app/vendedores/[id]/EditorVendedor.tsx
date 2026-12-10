"use client";

import React, { useActionState } from "react";

import { actualizarVendedor, type ResultadoVendedor } from "../actions";

const campo =
  "mt-1 w-full rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm";

export interface AsesorEditable {
  id: string;
  code: string;
  full_name: string;
  whatsapp_e164: string;
  email: string;
  commission_rate: number;
  is_active: boolean;
}

export function EditorVendedor({ asesor }: { asesor: AsesorEditable }): React.JSX.Element {
  const [estado, accion, guardando] = useActionState(
    async (_prev: ResultadoVendedor | null, formData: FormData) => actualizarVendedor(formData),
    null,
  );

  return (
    <form action={accion} className="space-y-4 rounded-lg border border-[var(--color-border-subtle)] p-5">
      <input type="hidden" name="id" value={asesor.id} />

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium">Nombre completo</span>
          <input name="full_name" defaultValue={asesor.full_name} required minLength={3} className={campo} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Código</span>
          <input value={asesor.code} readOnly disabled className={`${campo} bg-[var(--color-neutral-100)]`} />
          <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
            El código no se cambia: sus enlaces y su historial dependen de él.
          </span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">WhatsApp</span>
          <input
            name="whatsapp"
            defaultValue={asesor.whatsapp_e164.replace(/^\+57/, "")}
            inputMode="tel"
            required
            className={campo}
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Correo</span>
          <input name="email" type="email" defaultValue={asesor.email} className={campo} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Comisión (%)</span>
          <input
            name="commission"
            defaultValue={Math.round(asesor.commission_rate * 100)}
            inputMode="decimal"
            min={0}
            max={100}
            className={campo}
          />
        </label>
        <label className="flex items-center gap-2 text-sm md:mt-6">
          <input type="checkbox" name="is_active" defaultChecked={asesor.is_active} className="h-4 w-4" />
          <span>Activo</span>
        </label>
      </div>

      <button
        type="submit"
        disabled={guardando}
        className="rounded-md bg-[var(--color-accent-emerald)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {guardando ? "Guardando…" : "Guardar cambios"}
      </button>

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
