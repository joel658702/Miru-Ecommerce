import { describe, expect, it } from "vitest";
import { connectionToken } from "@miru/shared/hmac";

import { buildWebhookUrl, isPlataforma } from "../src/server/webhook-url";

const CONNECTION_ID = "22222222-2222-2222-2222-222222222222";
const SECRET = "test-secret";

describe("buildWebhookUrl", () => {
  it("firma la URL de MasterShop con un token derivado del connection_id", () => {
    const endpoint = buildWebhookUrl("MasterShop", CONNECTION_ID, {
      baseUrl: "https://api.miruecommerce.pro",
      secret: SECRET,
    });

    expect(endpoint.hasToken).toBe(true);
    expect(endpoint.url).toBe(
      `https://api.miruecommerce.pro/webhooks/mastershop/${CONNECTION_ID}?token=${connectionToken(CONNECTION_ID, SECRET)}`,
    );
  });

  it("usa un token distinto por conexión", () => {
    const a = buildWebhookUrl("MasterShop", CONNECTION_ID, { baseUrl: "", secret: SECRET });
    const b = buildWebhookUrl("MasterShop", "33333333-3333-3333-3333-333333333333", {
      baseUrl: "",
      secret: SECRET,
    });

    expect(a.url).not.toBe(b.url);
  });

  it("no inventa token si falta el secreto en el servidor", () => {
    const endpoint = buildWebhookUrl("MasterShop", CONNECTION_ID, {
      baseUrl: "https://api.miruecommerce.pro",
      secret: "",
    });

    expect(endpoint.hasToken).toBe(false);
    expect(endpoint.url).toBe(`https://api.miruecommerce.pro/webhooks/mastershop/${CONNECTION_ID}`);
  });

  it("mantiene el contrato Miru v1 para Dropi y Effi", () => {
    for (const plataforma of ["Dropi", "Effi"] as const) {
      const endpoint = buildWebhookUrl(plataforma, CONNECTION_ID, {
        baseUrl: "https://api.miruecommerce.pro/",
        secret: SECRET,
      });

      expect(endpoint.url).toBe(`https://api.miruecommerce.pro/webhooks/miru/v1/${CONNECTION_ID}`);
    }
  });
});

describe("isPlataforma", () => {
  it("acepta solo las plataformas del esquema", () => {
    expect(isPlataforma("MasterShop")).toBe(true);
    expect(isPlataforma("Dropi")).toBe(true);
    expect(isPlataforma("Effi")).toBe(true);
    expect(isPlataforma("Shopify")).toBe(false);
    expect(isPlataforma(null)).toBe(false);
  });
});
