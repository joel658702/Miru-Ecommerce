import { connectionToken } from "@miru/shared/hmac";

import type { Plataforma } from "@/src/data/data-source";

/**
 * URL de webhook de una conexión.
 *
 * - MasterShop no firma sus notificaciones: la URL lleva un token derivado del
 *   `connection_id` y del secreto del servidor. Sin ese secreto en el entorno
 *   del servidor web la URL se devuelve sin token y `hasToken: false`, para que
 *   la interfaz avise en vez de mostrar una URL que no autentica.
 * - Dropi y Effi usan el contrato Miru v1, que se autentica con HMAC del cuerpo:
 *   la URL no lleva secreto.
 *
 * Solo servidor: usa `node:crypto`.
 */
export interface WebhookEndpoint {
  url: string;
  hasToken: boolean;
}

export function buildWebhookUrl(
  plataforma: Plataforma,
  connectionId: string,
  options: { baseUrl: string; secret: string },
): WebhookEndpoint {
  const base = options.baseUrl.replace(/\/+$/, "");

  if (plataforma === "MasterShop") {
    const path = `${base}/webhooks/mastershop/${connectionId}`;
    if (options.secret.length === 0) {
      return { url: path, hasToken: false };
    }
    return {
      url: `${path}?token=${connectionToken(connectionId, options.secret)}`,
      hasToken: true,
    };
  }

  return { url: `${base}/webhooks/miru/v1/${connectionId}`, hasToken: true };
}

/** Plataformas admitidas por el esquema (`connections.plataforma`). */
export const PLATAFORMAS = ["MasterShop", "Dropi", "Effi"] as const;

export type PlataformaConexion = (typeof PLATAFORMAS)[number];

export function isPlataforma(value: unknown): value is PlataformaConexion {
  return typeof value === "string" && (PLATAFORMAS as readonly string[]).includes(value);
}
