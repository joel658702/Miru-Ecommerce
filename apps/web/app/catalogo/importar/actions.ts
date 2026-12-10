"use server";

import { revalidatePath } from "next/cache";

import { getAdminClient } from "@/src/server/admin";
import { getServerClient } from "@/src/lib/supabase/server";

export type ResultadoImportacion =
  | { ok: true; resumen: string; detalle: Record<string, number> }
  | { ok: false; error: string };

interface FilaPayload {
  accion: "actualizar" | "crear" | "reactivar" | "ignorar";
  slug?: string;
  nombre?: string;
  marca?: string;
  presentacion?: string;
  costo_cents?: number | null;
}

interface PayloadImportacion {
  archivo: string;
  multiplicador: number;
  stockDefecto: number;
  desactivarAusentes: boolean;
  filas: FilaPayload[];
}

async function exigirSesion(): Promise<void> {
  const cliente = await getServerClient();
  if (cliente === null) throw new Error("supabase_no_configurado");
  const { data } = await cliente.auth.getUser();
  if (data.user === null) throw new Error("no_autorizado");
}

/**
 * Aplica la importación ya revisada por el dueño.
 *
 * El navegador hace el parseo y el emparejamiento; aquí solo se valida y se
 * envía a la función `catalog.aplicar_importacion`, que corre en una sola
 * transacción: si algo falla, no queda nada a medias.
 */
export async function aplicarImportacion(payload: PayloadImportacion): Promise<ResultadoImportacion> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    if (!Array.isArray(payload.filas) || payload.filas.length === 0) {
      return { ok: false, error: "No hay filas para aplicar" };
    }

    const multiplicador = Number(payload.multiplicador);
    if (!Number.isFinite(multiplicador) || multiplicador <= 0 || multiplicador > 20) {
      return { ok: false, error: "Multiplicador inválido (1 a 20)" };
    }

    const stock = Number(payload.stockDefecto);
    if (!Number.isInteger(stock) || stock < 0 || stock > 10000) {
      return { ok: false, error: "Stock por defecto inválido" };
    }

    const filas = payload.filas
      .filter((f) => ["actualizar", "crear", "reactivar", "ignorar"].includes(f.accion))
      .map((f) => ({
        accion: f.accion,
        slug: typeof f.slug === "string" ? f.slug.slice(0, 120) : undefined,
        nombre: typeof f.nombre === "string" ? f.nombre.slice(0, 160) : undefined,
        marca: typeof f.marca === "string" ? f.marca.slice(0, 80) : undefined,
        presentacion: typeof f.presentacion === "string" ? f.presentacion.slice(0, 40) : undefined,
        costo_cents:
          typeof f.costo_cents === "number" && Number.isFinite(f.costo_cents) && f.costo_cents >= 0
            ? Math.round(f.costo_cents)
            : null,
      }));

    const { data, error } = await admin.schema("catalog").rpc("aplicar_importacion", {
      p_payload: {
        channel_slug: "rumi",
        archivo: payload.archivo.slice(0, 200),
        multiplicador,
        stock_defecto: stock,
        desactivar_ausentes: payload.desactivarAusentes,
        filas,
      },
    });

    if (error !== null) return { ok: false, error: error.message };

    const r = data as {
      nuevas?: number;
      actualizadas?: number;
      reactivadas?: number;
      desactivadas?: number;
    };

    revalidatePath("/catalogo");
    revalidatePath("/catalogo/liquidaciones");
    revalidatePath("/");

    return {
      ok: true,
      resumen: `${r.nuevas ?? 0} nuevos · ${r.actualizadas ?? 0} actualizados · ${r.reactivadas ?? 0} reactivados · ${r.desactivadas ?? 0} desactivados`,
      detalle: {
        nuevas: r.nuevas ?? 0,
        actualizadas: r.actualizadas ?? 0,
        reactivadas: r.reactivadas ?? 0,
        desactivadas: r.desactivadas ?? 0,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "error_desconocido" };
  }
}
