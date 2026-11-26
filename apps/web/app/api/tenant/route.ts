import { NextResponse } from "next/server";

import { getServerClient } from "@/src/lib/supabase/server";
import { currentTenant } from "@/src/server/tenant";

export const dynamic = "force-dynamic";

/** GET: tenant actual, o `null` si el usuario todavía no dio de alta su negocio. */
export async function GET(): Promise<NextResponse> {
  const client = await getServerClient();
  if (client === null) {
    return NextResponse.json({ error: "supabase_not_configured" }, { status: 503 });
  }

  const {
    data: { user },
  } = await client.auth.getUser();

  if (user === null) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json({ tenant: await currentTenant(client) });
  } catch {
    return NextResponse.json({ error: "query_failed" }, { status: 500 });
  }
}

/**
 * POST: crea el tenant del usuario y lo deja como `owner`.
 *
 * Va con la sesión del operador: la política `tenants_insert` permite crear a
 * cualquier autenticado y el trigger `trg_owner` inserta la pertenencia. No se
 * usa `service_role`.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const client = await getServerClient();
  if (client === null) {
    return NextResponse.json({ error: "supabase_not_configured" }, { status: 503 });
  }

  const {
    data: { user },
  } = await client.auth.getUser();

  if (user === null) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const raw =
    typeof body === "object" && body !== null ? (body as { nombre?: unknown }).nombre : undefined;

  if (typeof raw !== "string" || raw.trim().length < 2 || raw.trim().length > 80) {
    return NextResponse.json({ error: "invalid_nombre" }, { status: 422 });
  }

  try {
    const existing = await currentTenant(client);
    if (existing !== null) {
      return NextResponse.json({ error: "tenant_exists", tenant: existing }, { status: 409 });
    }
  } catch {
    return NextResponse.json({ error: "query_failed" }, { status: 500 });
  }

  const { data, error } = await client
    .from("tenants")
    .insert({ nombre: raw.trim() })
    .select("id, nombre")
    .single<{ id: string; nombre: string }>();

  if (error !== null) {
    return NextResponse.json({ error: "insert_failed" }, { status: 500 });
  }

  return NextResponse.json({ tenant: data }, { status: 201 });
}
