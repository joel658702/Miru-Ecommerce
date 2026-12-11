"use server";

import { revalidatePath } from "next/cache";

import { getAdminClient } from "@/src/server/admin";
import { getServerClient } from "@/src/lib/supabase/server";

export type ResultadoCarga =
  | { ok: true; resumen: string; detalle: Record<string, number> }
  | { ok: false; error: string };

export interface FilaCarga {
  codigo: string;
  marca: string;
  nombre: string;
  presentacion: string;
  costoCentavos: number | null;
  cantidad: number;
  activo: boolean;
}

async function exigirSesion(): Promise<void> {
  const cliente = await getServerClient();
  if (cliente === null) throw new Error("supabase_no_configurado");
  const { data } = await cliente.auth.getUser();
  if (data.user === null) throw new Error("no_autorizado");
}

/**
 * Aplica el inventario del CSV.
 *
 * La función de la base corre en una sola transacción: crea los códigos nuevos,
 * actualiza los existentes y desactiva (sin borrar) los que no vinieron.
 */
export async function aplicarCarga(
  filas: FilaCarga[],
  multiplicador: number,
  desactivarAusentes: boolean,
  archivo: string,
): Promise<ResultadoCarga> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    if (!Array.isArray(filas) || filas.length === 0) {
      return { ok: false, error: "El archivo no tiene filas con código" };
    }

    const mult = Number(multiplicador);
    if (!Number.isFinite(mult) || mult <= 0 || mult > 20) {
      return { ok: false, error: "Multiplicador inválido (1 a 20)" };
    }

    const limpias = filas
      .filter((f) => typeof f.codigo === "string" && f.codigo.trim().length >= 3)
      .map((f) => ({
        codigo: f.codigo.trim().slice(0, 60),
        marca: (f.marca ?? "").trim().slice(0, 80),
        nombre: (f.nombre ?? "").trim().slice(0, 160),
        presentacion: (f.presentacion ?? "").trim().slice(0, 40) || "100 ml",
        costo_cents:
          typeof f.costoCentavos === "number" &&
          Number.isFinite(f.costoCentavos) &&
          f.costoCentavos >= 0
            ? Math.round(f.costoCentavos)
            : null,
        cantidad: Number.isInteger(f.cantidad) && f.cantidad >= 0 ? Math.min(f.cantidad, 100000) : 0,
        activo: f.activo !== false,
      }));

    if (limpias.length === 0) {
      return { ok: false, error: "Ninguna fila tiene un código válido" };
    }

    const { data, error } = await admin.schema("catalog").rpc("aplicar_inventario", {
      p_payload: {
        channel_slug: "rumi",
        archivo: (archivo ?? "").slice(0, 200),
        multiplicador: mult,
        desactivar_ausentes: desactivarAusentes,
        filas: limpias,
      },
    });

    if (error !== null) return { ok: false, error: error.message };

    const r = data as {
      nuevas?: number;
      actualizadas?: number;
      reactivadas?: number;
      desactivadas?: number;
      ignoradas?: number;
    };

    revalidatePath("/catalogo");
    revalidatePath("/catalogo/liquidaciones");

    return {
      ok: true,
      resumen: `${r.nuevas ?? 0} nuevos · ${r.actualizadas ?? 0} actualizados · ${r.reactivadas ?? 0} reactivados · ${r.desactivadas ?? 0} desactivados`,
      detalle: {
        nuevas: r.nuevas ?? 0,
        actualizadas: r.actualizadas ?? 0,
        reactivadas: r.reactivadas ?? 0,
        desactivadas: r.desactivadas ?? 0,
        ignoradas: r.ignoradas ?? 0,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "error_desconocido" };
  }
}
