"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";

import { cambiarEstadoVendedor, type ResultadoVendedor } from "./actions";
import type { Asesor, Metricas } from "./tipos";

/**
 * Formateo de pesos en el cliente.
 *
 * Una función no se puede pasar de un server component a un client component:
 * Next no puede serializarla y el render falla con "Functions cannot be passed
 * directly to Client Components". Se define aquí y se usa aquí.
 */
const pesos = (c: number): string =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Math.round(c / 100));

/** Una fila de la tabla: datos, métricas, estado y enlace compartible. */
export function FilaVendedor({
  asesor,
  metricas,
  url,
  qrDataUrl,
}: {
  asesor: Asesor;
  metricas: Metricas;
  url: string;
  qrDataUrl: string;
}): React.JSX.Element {
  const [pendiente, startTransition] = useTransition();
  const [resultado, setResultado] = useState<ResultadoVendedor | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [verQr, setVerQr] = useState(false);

  const alternar = (): void => {
    startTransition(async () => {
      const r = await cambiarEstadoVendedor(asesor.id, !asesor.is_active);
      setResultado(r);
    });
  };

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1800);
    } catch {
      setCopiado(false);
    }
  };

  const sinTelefono = asesor.whatsapp_e164.trim() === "";
  const telefonoVisible = sinTelefono
    ? "sin registrar"
    : asesor.whatsapp_e164.replace(/^\+57/, "");

  return (
    <>
      <tr className="align-top">
        <td className="px-4 py-3">
          <Link href={`/vendedores/${asesor.id}`} className="font-medium hover:underline">
            {asesor.full_name}
          </Link>
          <div className="text-xs text-[var(--color-neutral-500)]">
            <code className="rounded bg-[var(--color-neutral-100)] px-1">{asesor.code}</code>
          </div>
        </td>
        <td className="px-4 py-3 text-xs">
          <div className={sinTelefono ? "text-[var(--color-danger-text)]" : "tabular-nums"}>
            {telefonoVisible}
          </div>
          {sinTelefono && (
            <div className="text-[11px] text-[var(--color-danger-text)]">
              Sin teléfono: su enlace no abrirá WhatsApp
            </div>
          )}
          {asesor.email !== "" && (
            <div className="text-[var(--color-neutral-500)]">{asesor.email}</div>
          )}
        </td>
        <td className="px-4 py-3 tabular-nums">
          {Math.round(asesor.commission_rate * 100)} %
        </td>
        <td className="px-4 py-3 tabular-nums">
          {metricas.pedidos}
          {metricas.confirmados > 0 && (
            <span className="ml-1 text-xs text-[var(--color-neutral-500)]">
              ({metricas.confirmados} conf.)
            </span>
          )}
        </td>
        <td className="px-4 py-3 tabular-nums font-medium">{pesos(metricas.comisionCents)}</td>
        <td className="px-4 py-3">
          <button
            type="button"
            onClick={alternar}
            disabled={pendiente}
            className={`rounded border px-2 py-1 text-xs font-medium disabled:opacity-50 ${
              asesor.is_active
                ? "border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]"
                : "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]"
            }`}
          >
            {asesor.is_active ? "Activo" : "Inactivo"}
          </button>
        </td>
        <td className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copiar()}
              className="rounded-md border border-[var(--color-border-interactive)] px-2 py-1 text-xs hover:bg-[var(--color-neutral-100)]"
            >
              {copiado ? "Copiado ✓" : "Copiar enlace"}
            </button>
            <button
              type="button"
              onClick={() => setVerQr((v) => !v)}
              className="rounded-md border border-[var(--color-border-interactive)] px-2 py-1 text-xs hover:bg-[var(--color-neutral-100)]"
              aria-expanded={verQr}
            >
              QR
            </button>
          </div>
          <div className="mt-1 max-w-[220px] truncate text-[11px] text-[var(--color-neutral-500)]">
            {url}
          </div>
        </td>
      </tr>

      {verQr && qrDataUrl !== "" && (
        <tr>
          <td colSpan={7} className="bg-[var(--color-neutral-100)] px-4 py-4">
            <div className="flex flex-wrap items-center gap-4">
              <img src={qrDataUrl} alt={`QR de ${asesor.full_name}`} width={160} height={160} />
              <div className="text-sm">
                <p className="font-medium">QR del enlace de {asesor.full_name}</p>
                <p className="mt-1 text-xs text-[var(--color-neutral-500)]">
                  Para pauta impresa o pantalla. Apunta a la landing con su código.
                </p>
                <a
                  href={qrDataUrl}
                  download={`qr-${asesor.code}.png`}
                  className="mt-2 inline-block rounded-md border border-[var(--color-border-interactive)] px-3 py-1.5 text-xs font-medium hover:bg-white"
                >
                  Descargar PNG
                </a>
              </div>
            </div>
          </td>
        </tr>
      )}

      {resultado !== null && !resultado.ok && (
        <tr>
          <td colSpan={7} className="px-4 py-2 text-sm text-[var(--color-danger-text)]">
            Error: {resultado.error}
          </td>
        </tr>
      )}
    </>
  );
}
