"use server";

import { revalidatePath } from "next/cache";

import { getAdminClient } from "@/src/server/admin";
import { getServerClient } from "@/src/lib/supabase/server";

/**
 * Gestión de asesores (vendedores).
 *
 * Regla de negocio: el asesor se lleva el 30 % del valor del artículo de las
 * ventas que trae con su enlace (`?a=CODIGO`). El código es su identidad
 * pública: viaja en la URL, así que se normaliza a mayúsculas y se valida.
 */

const CODIGO_RE = /^[A-Z0-9-]{4,16}$/;

export type ResultadoVendedor =
  | { ok: true; mensaje: string }
  | { ok: false; error: string };

async function exigirSesion(): Promise<void> {
  const cliente = await getServerClient();
  if (cliente === null) throw new Error("supabase_no_configurado");
  const { data } = await cliente.auth.getUser();
  if (data.user === null) throw new Error("no_autorizado");
}

/** Tenant activo: hoy el del canal Rumi, que es el que existe. */
async function tenantActual(): Promise<string | null> {
  const admin = getAdminClient();
  if (admin === null) return null;
  const { data } = await admin
    .schema("catalog")
    .from("channels")
    .select("tenant_id")
    .limit(1)
    .maybeSingle<{ tenant_id: string }>();
  return data?.tenant_id ?? null;
}

function texto(formData: FormData, campo: string, max: number): string {
  return String(formData.get(campo) ?? "").trim().slice(0, max);
}

/** Acepta "+57 300 123 4567", "3001234567" y deja "+573001234567". */
function normalizarTelefono(crudo: string): string | null {
  const digitos = crudo.replace(/\D/g, "");
  if (digitos.length === 10 && digitos.startsWith("3")) return `+57${digitos}`;
  if (digitos.length === 12 && digitos.startsWith("57")) return `+${digitos}`;
  return null;
}

function fallo(error: unknown): ResultadoVendedor {
  return { ok: false, error: error instanceof Error ? error.message : "error_desconocido" };
}

export async function crearVendedor(formData: FormData): Promise<ResultadoVendedor> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    const tenant = await tenantActual();
    if (tenant === null) return { ok: false, error: "sin_tenant" };

    const codigo = texto(formData, "code", 16).toUpperCase();
    if (!CODIGO_RE.test(codigo)) {
      return { ok: false, error: "El código debe tener 4-16 caracteres: mayúsculas, números o guion" };
    }

    const nombre = texto(formData, "full_name", 120);
    if (nombre.length < 3) return { ok: false, error: "Escribe el nombre completo del asesor" };

    const telefono = normalizarTelefono(texto(formData, "whatsapp", 25));
    if (telefono === null) {
      return { ok: false, error: "Celular inválido: 10 dígitos empezando por 3 (ej. 3001234567)" };
    }

    const email = texto(formData, "email", 160).toLowerCase();
    if (email !== "" && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) {
      return { ok: false, error: "Correo inválido" };
    }

    const porcentaje = Number(String(formData.get("commission") ?? "30").replace(",", "."));
    if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100) {
      return { ok: false, error: "La comisión debe estar entre 0 y 100" };
    }

    const { error } = await admin.schema("catalog").from("sellers").insert({
      tenant_id: tenant,
      code: codigo,
      full_name: nombre,
      whatsapp_e164: telefono,
      email,
      commission_rate: Number((porcentaje / 100).toFixed(4)),
      is_active: formData.get("is_active") !== null,
    });

    if (error !== null) {
      if (error.code === "23505") return { ok: false, error: `El código ${codigo} ya está en uso` };
      return { ok: false, error: error.message };
    }

    revalidatePath("/vendedores");
    return { ok: true, mensaje: `${nombre} agregado con el código ${codigo}` };
  } catch (error) {
    return fallo(error);
  }
}

export async function actualizarVendedor(formData: FormData): Promise<ResultadoVendedor> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    const id = texto(formData, "id", 40);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "id_invalido" };

    const nombre = texto(formData, "full_name", 120);
    if (nombre.length < 3) return { ok: false, error: "Escribe el nombre completo del asesor" };

    const telefono = normalizarTelefono(texto(formData, "whatsapp", 25));
    if (telefono === null) {
      return { ok: false, error: "Celular inválido: 10 dígitos empezando por 3" };
    }

    const email = texto(formData, "email", 160).toLowerCase();
    const porcentaje = Number(String(formData.get("commission") ?? "30").replace(",", "."));
    if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100) {
      return { ok: false, error: "La comisión debe estar entre 0 y 100" };
    }

    const { error } = await admin
      .schema("catalog")
      .from("sellers")
      .update({
        full_name: nombre,
        whatsapp_e164: telefono,
        email,
        commission_rate: Number((porcentaje / 100).toFixed(4)),
        is_active: formData.get("is_active") !== null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (error !== null) return { ok: false, error: error.message };

    revalidatePath("/vendedores");
    revalidatePath(`/vendedores/${id}`);
    return { ok: true, mensaje: "Asesor actualizado" };
  } catch (error) {
    return fallo(error);
  }
}

export async function cambiarEstadoVendedor(id: string, activo: boolean): Promise<ResultadoVendedor> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "id_invalido" };

    const { error } = await admin
      .schema("catalog")
      .from("sellers")
      .update({ is_active: activo, updated_at: new Date().toISOString() })
      .eq("id", id);

    if (error !== null) return { ok: false, error: error.message };

    revalidatePath("/vendedores");
    return {
      ok: true,
      mensaje: activo
        ? "Asesor activo: sus enlaces vuelven a atribuir ventas"
        : "Asesor desactivado: sus enlaces dejan de atribuir",
    };
  } catch (error) {
    return fallo(error);
  }
}
