import { NextResponse } from "next/server";

import { getServerClient } from "@/src/lib/supabase/server";
import { currentTenant } from "@/src/server/tenant";
import { buildWebhookUrl, isPlataforma } from "@/src/server/webhook-url";

export const dynamic = "force-dynamic";

interface ConnectionRow {
  id: string;
  plataforma: "MasterShop" | "Dropi" | "Effi";
  estado: "activa" | "pausada" | "error";
  version_contrato: string;
}

/**
 * Crea una conexión de la plataforma indicada para el tenant del usuario.
 *
 * Va con la sesión del operador: la política `connections_member_all` solo deja
 * insertar en un tenant del que el usuario es miembro, y el `unique
 * (tenant_id, plataforma)` impide duplicados. El estado nace `activa` porque
 * una conexión recién creada ya puede recibir eventos.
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

  const plataforma =
    typeof body === "object" && body !== null
      ? (body as { plataforma?: unknown }).plataforma
      : undefined;

  if (!isPlataforma(plataforma)) {
    return NextResponse.json({ error: "invalid_plataforma" }, { status: 422 });
  }

  let tenant;
  try {
    tenant = await currentTenant(client);
  } catch {
    return NextResponse.json({ error: "query_failed" }, { status: 500 });
  }

  if (tenant === null) {
    return NextResponse.json({ error: "no_tenant" }, { status: 409 });
  }

  const { data, error } = await client
    .from("connections")
    .insert({ tenant_id: tenant.id, plataforma, estado: "activa" })
    .select("id, plataforma, estado, version_contrato")
    .single<ConnectionRow>();

  if (error !== null) {
    // 23505 = unique_violation de (tenant_id, plataforma).
    if (error.code === "23505") {
      return NextResponse.json({ error: "already_connected" }, { status: 409 });
    }

    return NextResponse.json({ error: "insert_failed" }, { status: 500 });
  }

  const endpoint = buildWebhookUrl(data.plataforma, data.id, {
    baseUrl: process.env.NEXT_PUBLIC_INGEST_URL ?? "",
    secret: process.env.MIRU_WEBHOOK_HMAC_SECRET ?? "",
  });

  return NextResponse.json(
    {
      connection: {
        id: data.id,
        plataforma: data.plataforma,
        estado: data.estado,
        versionContrato: data.version_contrato,
        webhookUrl: endpoint.url,
        hasToken: endpoint.hasToken,
      },
    },
    { status: 201 },
  );
}
