import { createHash } from "node:crypto";

import type { PersistedEvent } from "./app.js";

/**
 * Traducción del sobre de MasterShop al evento que se persiste.
 *
 * MasterShop NO usa el contrato Miru v1 y su propio catálogo advierte que el
 * cuerpo de la notificación "puede cambiar sin que el contrato cambie". Por
 * eso aquí solo se valida lo mínimo imprescindible (`eventName`, `body`,
 * `body.id_order`, `body.id_status`) y se guarda el sobre COMPLETO tal cual
 * llega: el mapeo a pedidos se hace después, con el crudo a la vista.
 */

export interface MasterShopEnvelope {
  eventName: string;
  body: Record<string, unknown>;
}

export type EnvelopeResult =
  { ok: true; envelope: MasterShopEnvelope } | { ok: false; reason: string };

const BOGOTA_OFFSET = "-05:00";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `date_update_order` no está documentado en su formato. Se aceptan ISO 8601
 * con zona o la forma local `YYYY-MM-DD HH:mm[:ss]`, que en Colombia es
 * UTC-5. Cualquier otra cosa devuelve `null` y se usa el instante de recepción.
 */
export function parseMasterShopDate(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const text = value.trim();
  if (text.length === 0) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(text)) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }

  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(text);
  if (local !== null) {
    const parsed = Date.parse(`${local[1]}T${local[2]}${BOGOTA_OFFSET}`);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }

  return null;
}

/** Valida el sobre mínimo y devuelve sus dos campos garantizados. */
export function parseEnvelope(payload: unknown): EnvelopeResult {
  if (!isRecord(payload)) {
    return { ok: false, reason: "body_not_object" };
  }

  const eventName = payload.eventName;
  if (typeof eventName !== "string" || eventName.trim().length === 0) {
    return { ok: false, reason: "missing_eventName" };
  }

  const body = payload.body;
  if (!isRecord(body)) {
    return { ok: false, reason: "missing_body" };
  }

  const idOrder = body.id_order;
  if (typeof idOrder !== "number" && typeof idOrder !== "string") {
    return { ok: false, reason: "missing_id_order" };
  }

  if (typeof body.id_status !== "number") {
    return { ok: false, reason: "missing_id_status" };
  }

  return { ok: true, envelope: { eventName: eventName.trim(), body } };
}

/**
 * Construye el evento a persistir.
 *
 * `external_event_id` es `id_order:id_status:date_update_order`; si la fecha
 * falta o no se puede leer se usa el hash del cuerpo crudo, para que dos
 * notificaciones distintas no colapsen en una sola por coincidir en los dos
 * primeros campos.
 *
 * `occurred_at` y `external_updated_at` caen al instante de recepción cuando
 * la fecha no es interpretable: se prefiere guardar el crudo con una fecha
 * aproximada antes que rechazar la notificación y perderla.
 */
export function buildMasterShopEvent(
  envelope: MasterShopEnvelope,
  raw: Buffer,
  context: { connectionId: string; tenantId: string; now?: Date },
): PersistedEvent {
  const now = context.now ?? new Date();
  const updatedAt = parseMasterShopDate(envelope.body.date_update_order);
  const fallback = now.toISOString();
  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 16);

  const idOrder = String(envelope.body.id_order);
  const idStatus = String(envelope.body.id_status);
  const eventId =
    updatedAt === null ? `${idOrder}:${idStatus}:${hash}` : `${idOrder}:${idStatus}:${updatedAt}`;

  return {
    connectionId: context.connectionId,
    tenantId: context.tenantId,
    eventId,
    eventType: `mastershop.${envelope.eventName}`,
    occurredAt: updatedAt ?? fallback,
    externalUpdatedAt: updatedAt ?? fallback,
    payload: { eventName: envelope.eventName, body: envelope.body },
  };
}
