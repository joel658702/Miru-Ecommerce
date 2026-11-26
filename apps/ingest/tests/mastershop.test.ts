import { describe, expect, it } from "vitest";
import { connectionToken } from "@miru/shared/hmac";

import { buildServer, redactToken, type PersistedEvent, type WebhookDeps } from "../src/app.js";

const SECRET = "test-secret";
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const CONNECTION_ID = "22222222-2222-2222-2222-222222222222";
const OTHER_CONNECTION_ID = "44444444-4444-4444-4444-444444444444";
const ROW_ID = "33333333-3333-3333-3333-333333333333";
const NOW = new Date("2026-11-26T12:00:00.000Z");

const validPayload = {
  eventName: "Cambio de Estado del Pedido",
  body: {
    id_order: 1001,
    id_status: 6,
    date_update_order: "2026-11-26 08:30:00",
    external_order_id: "PED-0001",
    order_Items: [{ sku: "SKU-1", quantity: 2, price: 19990 }],
  },
};

interface Harness {
  app: ReturnType<typeof buildServer>;
  persisted: PersistedEvent[];
  enqueued: string[];
}

function harness(overrides: Partial<WebhookDeps> = {}): Harness {
  const persisted: PersistedEvent[] = [];
  const enqueued: string[] = [];

  const app = buildServer({
    secret: SECRET,
    now: () => Math.floor(NOW.getTime() / 1000),
    findConnection: async () => null,
    findMasterShopConnection: async (id) =>
      id === CONNECTION_ID ? { id: CONNECTION_ID, tenantId: TENANT_ID } : null,
    storeEvent: async (event) => {
      persisted.push(event);
      return { status: "stored", id: ROW_ID };
    },
    enqueue: async (rowId) => {
      enqueued.push(rowId);
    },
    ...overrides,
  });

  return { app, persisted, enqueued };
}

function tokenFor(id: string, secret = SECRET): string {
  return connectionToken(id, secret);
}

function request(payload: unknown, options: { connectionId?: string; token?: string | null } = {}) {
  const id = options.connectionId ?? CONNECTION_ID;
  const token = options.token === undefined ? tokenFor(id) : options.token;
  const query = token === null ? "" : `?token=${encodeURIComponent(token)}`;

  return {
    method: "POST" as const,
    url: `/webhooks/mastershop/${id}${query}`,
    headers: { "content-type": "application/json" },
    payload: typeof payload === "string" ? payload : JSON.stringify(payload),
  };
}

describe("POST /webhooks/mastershop/:connectionId", () => {
  it("acepta el evento con token válido, lo guarda crudo y no lo encola", async () => {
    const { app, persisted, enqueued } = harness();

    const response = await app.inject(request(validPayload));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "accepted" });
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      connectionId: CONNECTION_ID,
      tenantId: TENANT_ID,
      eventId: "1001:6:2026-11-26T13:30:00.000Z",
      eventType: "mastershop.Cambio de Estado del Pedido",
      occurredAt: "2026-11-26T13:30:00.000Z",
      externalUpdatedAt: "2026-11-26T13:30:00.000Z",
      payload: validPayload,
    });
    // El mapeo a pedidos se implementará con el payload real: nada se encola.
    expect(enqueued).toHaveLength(0);
  });

  it("rechaza un token ausente o inválido sin tocar la base", async () => {
    const { app, persisted } = harness();

    const missing = await app.inject(request(validPayload, { token: null }));
    const wrong = await app.inject(request(validPayload, { token: "0".repeat(32) }));
    const upper = await app.inject(
      request(validPayload, { token: tokenFor(CONNECTION_ID).toUpperCase() }),
    );

    expect(missing.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(upper.statusCode).toBe(401);
    expect(persisted).toHaveLength(0);
  });

  it("acepta el token pero rechaza una conexión que no existe o no es MasterShop", async () => {
    const { app, persisted } = harness();

    const response = await app.inject(request(validPayload, { connectionId: OTHER_CONNECTION_ID }));

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "unknown_connection" });
    expect(persisted).toHaveLength(0);
  });

  it("responde 404 si el connectionId no es un UUID", async () => {
    const { app } = harness();

    const response = await app.inject(request(validPayload, { connectionId: "no-es-uuid" }));

    expect(response.statusCode).toBe(404);
  });

  it("responde 422 si falta el sobre mínimo y 400 si no es JSON", async () => {
    const { app, persisted } = harness();

    const noBody = await app.inject(request({ eventName: "Pedido Creado" }));
    const noStatus = await app.inject(
      request({ eventName: "Pedido Creado", body: { id_order: 1 } }),
    );
    const broken = await app.inject(request("{no-json"));

    expect(noBody.statusCode).toBe(422);
    expect(noBody.json()).toEqual({ error: "invalid_payload", reason: "missing_body" });
    expect(noStatus.statusCode).toBe(422);
    expect(noStatus.json()).toMatchObject({ reason: "missing_id_status" });
    expect(broken.statusCode).toBe(400);
    expect(persisted).toHaveLength(0);
  });

  it("usa el hash del cuerpo como id de evento cuando la fecha no es legible", async () => {
    const { app, persisted } = harness();
    const payload = {
      eventName: "Pedido con Novedad",
      body: { id_order: 2002, id_status: 6, date_update_order: "26/11/2026 08:30" },
    };

    const first = await app.inject(request(payload));
    const second = await app.inject(request(payload));

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(persisted[0]?.eventId).toMatch(/^2002:6:[0-9a-f]{16}$/);
    expect(persisted[0]?.externalUpdatedAt).toBe(NOW.toISOString());
    // Mismo cuerpo y misma fecha ilegible: el id estable permite deduplicar.
    expect(persisted[1]?.eventId).toBe(persisted[0]?.eventId);
  });

  it("devuelve duplicate cuando la base ya tenía el evento", async () => {
    const { app } = harness({
      storeEvent: async () => ({ status: "duplicate", id: ROW_ID }),
    });

    const response = await app.inject(request(validPayload));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "duplicate" });
  });

  it("nunca escribe el token en los logs", () => {
    const token = tokenFor(CONNECTION_ID);

    expect(redactToken(`/webhooks/mastershop/${CONNECTION_ID}?token=${token}`)).toBe(
      `/webhooks/mastershop/${CONNECTION_ID}?token=***`,
    );
    expect(redactToken(`/x?a=1&token=${token}&b=2`)).toBe("/x?a=1&token=***&b=2");
    expect(redactToken("/sin-token")).toBe("/sin-token");
  });
});
