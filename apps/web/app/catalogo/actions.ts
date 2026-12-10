"use server";

import { revalidatePath } from "next/cache";

import { getAdminClient } from "@/src/server/admin";
import { getServerClient } from "@/src/lib/supabase/server";

/**
 * Acciones del catálogo maestro.
 *
 * Todas verifican que haya sesión antes de escribir: el panel no expone
 * escritura anónima aunque el cliente Supabase sea de servicio.
 */

async function exigirSesion(): Promise<void> {
  const cliente = await getServerClient();
  if (cliente === null) throw new Error("supabase_no_configurado");
  const { data } = await cliente.auth.getUser();
  if (data.user === null) throw new Error("no_autorizado");
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;

function texto(formData: FormData, campo: string, max: number): string {
  return String(formData.get(campo) ?? "").trim().slice(0, max);
}

/** Convierte "126.000" o "$126.000" a centavos. */
function centavos(formData: FormData, campo: string): number | null {
  const crudo = String(formData.get(campo) ?? "").replace(/[^\d]/g, "");
  if (crudo === "") return null;
  const valor = Number(crudo);
  return Number.isSafeInteger(valor) && valor >= 0 ? valor * 100 : null;
}

export type ResultadoAccion = { ok: true; mensaje: string } | { ok: false; error: string };

function fallo(error: unknown): ResultadoAccion {
  const mensaje = error instanceof Error ? error.message : "error_desconocido";
  return { ok: false, error: mensaje };
}

/** Normaliza el textarea de imágenes: una URL por línea, sin vacías. */
function parsearImagenes(entrada: string, nombre: string): Array<{ src: string; alt: string }> {
  return entrada
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => l.startsWith("/") || /^https?:\/\//i.test(l))
    .slice(0, 12)
    .map((src) => ({ src, alt: nombre }));
}

export async function guardarProducto(formData: FormData): Promise<ResultadoAccion> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    const slug = texto(formData, "slug", 80);
    if (!SLUG_RE.test(slug)) return { ok: false, error: "slug invalido" };

    const nombre = texto(formData, "name", 160);
    if (nombre === "") return { ok: false, error: "el nombre es obligatorio" };

    const precio = centavos(formData, "price_cents");
    if (precio === null) return { ok: false, error: "precio invalido" };

    const costo = centavos(formData, "cost_cents");
    const activo = formData.get("active") === "on";
    const imagenes = texto(formData, "images", 4000);

    const { error } = await admin
      .schema("catalog")
      .from("products")
      .update({
        name: nombre,
        short_name: texto(formData, "short_name", 80),
        subtitle: texto(formData, "subtitle", 200),
        category: texto(formData, "category", 40) || "General",
        tagline: texto(formData, "tagline", 200),
        description: texto(formData, "description", 4000),
        price_from_cents: precio,
        cost_cents: costo,
        active: activo,
        images: parsearImagenes(imagenes, nombre),
        updated_at: new Date().toISOString(),
      })
      .eq("slug", slug);

    if (error !== null) return { ok: false, error: error.message };

    revalidatePath("/catalogo");
    revalidatePath(`/catalogo/${slug}`);
    return { ok: true, mensaje: "Producto guardado" };
  } catch (error) {
    return fallo(error);
  }
}

export async function cambiarActivo(slug: string, activo: boolean): Promise<ResultadoAccion> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    if (!SLUG_RE.test(slug)) return { ok: false, error: "slug_invalido" };

    const { error } = await admin
      .schema("catalog")
      .from("products")
      .update({ active: activo, updated_at: new Date().toISOString() })
      .eq("slug", slug);

    if (error !== null) return { ok: false, error: error.message };

    revalidatePath("/catalogo");
    revalidatePath(`/catalogo/${slug}`);
    return {
      ok: true,
      mensaje: activo
        ? "Producto activo: ya aparece en la landing"
        : "Producto inactivo: oculto en la landing",
    };
  } catch (error) {
    return fallo(error);
  }
}

export async function actualizarStock(formData: FormData): Promise<ResultadoAccion> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    const sku = String(formData.get("sku") ?? "").trim();
    const cantidad = Number(String(formData.get("stock") ?? "").replace(/[^\d]/g, ""));
    const motivo = String(formData.get("motivo") ?? "ajuste manual").trim() || "ajuste manual";

    if (!/^[A-Za-z0-9._-]{3,60}$/.test(sku)) return { ok: false, error: "sku_invalido" };
    if (!Number.isInteger(cantidad) || cantidad < 0) return { ok: false, error: "stock_invalido" };

    const { data: actual, error: errLectura } = await admin
      .schema("catalog")
      .from("variants")
      .select("id,stock")
      .eq("sku", sku)
      .maybeSingle<{ id: string; stock: number }>();

    if (errLectura !== null) return { ok: false, error: errLectura.message };
    if (actual === null) return { ok: false, error: "sku_inexistente" };

    const delta = cantidad - actual.stock;
    if (delta === 0) return { ok: true, mensaje: "Sin cambios" };

    const { error } = await admin
      .schema("catalog")
      .from("variants")
      .update({ stock: cantidad, updated_at: new Date().toISOString() })
      .eq("sku", sku);

    if (error !== null) return { ok: false, error: error.message };

    // Todo movimiento de inventario queda auditado.
    await admin.schema("catalog").from("movements").insert({
      variant_id: actual.id,
      delta,
      reason: delta > 0 ? "restock" : "adjustment",
      note: motivo,
    });

    revalidatePath("/catalogo");
    return { ok: true, mensaje: `Stock de ${sku}: ${actual.stock} → ${cantidad}` };
  } catch (error) {
    return fallo(error);
  }
}

export async function eliminarProducto(slug: string): Promise<ResultadoAccion> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    if (!SLUG_RE.test(slug)) return { ok: false, error: "slug_invalido" };

    // Si tiene pedidos, no se borra: se desactiva para no romper el histórico.
    const { data: pedidos } = await admin
      .schema("catalog")
      .from("order_items")
      .select("sku, variants!inner(product_id, products!inner(slug))")
      .eq("variants.products.slug", slug)
      .limit(1);

    if ((pedidos ?? []).length > 0) {
      await admin
        .schema("catalog")
        .from("products")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("slug", slug);
      revalidatePath("/catalogo");
      return {
        ok: true,
        mensaje: "El producto tiene pedidos: se desactivó en lugar de borrarse (el histórico se conserva)",
      };
    }

    const { error } = await admin.schema("catalog").from("products").delete().eq("slug", slug);
    if (error !== null) return { ok: false, error: error.message };

    revalidatePath("/catalogo");
    return { ok: true, mensaje: "Producto eliminado" };
  } catch (error) {
    return fallo(error);
  }
}

// ---------------------------------------------------------------------------
// Imágenes
// ---------------------------------------------------------------------------

const BUCKET = "product-images";
const TIPOS = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const MAX_BYTES = 5 * 1024 * 1024;

export type ResultadoSubida =
  | { ok: true; urls: string[] }
  | { ok: false; error: string };

/**
 * Sube una o varias imágenes al Storage del proyecto y devuelve sus URLs
 * públicas, listas para pegarse en el campo de imágenes del producto.
 *
 * Se sube con la clave de servicio desde el servidor: el navegador nunca ve
 * credenciales y el tamaño/tipo se valida aquí, no en el cliente.
 */
export async function subirImagenes(formData: FormData): Promise<ResultadoSubida> {
  try {
    await exigirSesion();
    const admin = getAdminClient();
    if (admin === null) return { ok: false, error: "supabase_no_configurado" };

    const slug = String(formData.get("slug") ?? "").trim();
    if (!SLUG_RE.test(slug)) return { ok: false, error: "slug invalido" };

    const archivos = formData.getAll("archivos").filter((f): f is File => f instanceof File);
    if (archivos.length === 0) return { ok: false, error: "no se recibio ninguna imagen" };
    if (archivos.length > 6) return { ok: false, error: "maximo 6 imagenes por vez" };

    const urls: string[] = [];

    for (const archivo of archivos) {
      if (!TIPOS.has(archivo.type)) {
        return { ok: false, error: `${archivo.name}: formato no permitido (usa JPG, PNG, WEBP o AVIF)` };
      }
      if (archivo.size > MAX_BYTES) {
        return { ok: false, error: `${archivo.name}: supera los 5 MB` };
      }

      const extension = archivo.type === "image/jpeg" ? "jpg" : archivo.type.split("/")[1];
      const nombre = `${slug}/${crypto.randomUUID()}.${extension}`;
      const bytes = new Uint8Array(await archivo.arrayBuffer());

      const { error } = await admin.storage
        .from(BUCKET)
        .upload(nombre, bytes, { contentType: archivo.type, upsert: false, cacheControl: "31536000" });

      if (error !== null) return { ok: false, error: error.message };

      const { data } = admin.storage.from(BUCKET).getPublicUrl(nombre);
      urls.push(data.publicUrl);
    }

    revalidatePath(`/catalogo/${slug}`);
    return { ok: true, urls };
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : "error_desconocido";
    return { ok: false, error: mensaje };
  }
}
