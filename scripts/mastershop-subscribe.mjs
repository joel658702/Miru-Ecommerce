#!/usr/bin/env node
/**
 * Suscribe los webhooks de MasterShop a la URL de Miru.
 *
 * Uso:
 *   MS_API_KEY=... MS_WEBHOOK_URL=https://api.miruecommerce.pro/webhooks/mastershop/<id>?token=... \
 *     node scripts/mastershop-subscribe.mjs [--dry-run] [--events=15,16,17,18,27] [--out=var/mastershop-webhooks.json]
 *
 * La API key y el token de la URL son secretos: se pasan por variable de
 * entorno, nunca en el repo, y la URL se muestra con el token enmascarado.
 *
 * MasterShop no tiene endpoint para listar suscripciones: el
 * `idProductWebhook` que devuelve POST /api/webhooks no se puede recuperar
 * después. Por eso cada suscripción creada se guarda en un JSON local
 * (gitignored) que sirve para deshabilitarla luego con PUT /api/webhooks.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { URL } from "node:url";

const API = "https://prod.api.mastershop.com";
const DEFAULT_EVENTS = [15, 16, 17, 18, 27];
const NAME = "Miru";

/** idWebhook aceptados por POST /api/webhooks (catálogo de la API). */
const ALLOWED_EVENTS = new Set([
  15, 16, 17, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37,
]);

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const eventsArg = args.find((arg) => arg.startsWith("--events="));
const outArg = args.find((arg) => arg.startsWith("--out="));
const outPath = resolve(outArg ? outArg.slice("--out=".length) : "var/mastershop-webhooks.json");

const events = eventsArg
  ? eventsArg
      .slice("--events=".length)
      .split(",")
      .map((value) => Number.parseInt(value.trim(), 10))
      .filter((value) => Number.isInteger(value))
  : DEFAULT_EVENTS;

if (events.length === 0) {
  console.error("No hay eventos válidos en --events.");
  process.exit(1);
}

const unknown = events.filter((id) => !ALLOWED_EVENTS.has(id));
if (unknown.length > 0) {
  console.error(`idWebhook no aceptados por la API: ${unknown.join(", ")}`);
  process.exit(1);
}

const apiKey = process.env.MS_API_KEY ?? "";
const url = process.env.MS_WEBHOOK_URL ?? "";

if (apiKey === "" || url === "") {
  console.error("Faltan MS_API_KEY o MS_WEBHOOK_URL.");
  console.error("Ejemplo:");
  console.error(
    "  MS_API_KEY=xxx MS_WEBHOOK_URL=https://api.miruecommerce.pro/webhooks/mastershop/<id>?token=yyy node scripts/mastershop-subscribe.mjs",
  );
  process.exit(1);
}

let parsedUrl;
try {
  parsedUrl = new URL(url);
} catch {
  console.error("MS_WEBHOOK_URL no es una URL válida.");
  process.exit(1);
}

if (parsedUrl.protocol !== "https:") {
  console.error("La URL debe ser HTTPS.");
  process.exit(1);
}

/** La URL lleva el token de la conexión: no se imprime completo. */
function maskedUrl(value) {
  const copy = new URL(value);
  if (copy.searchParams.has("token")) {
    copy.searchParams.set("token", "***");
  }
  return copy.toString();
}

function loadRegistry(path) {
  if (!existsSync(path)) {
    return { url: maskedUrl(url), subscriptions: {} };
  }

  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return {
      url: typeof parsed.url === "string" ? parsed.url : maskedUrl(url),
      subscriptions:
        parsed.subscriptions !== null && typeof parsed.subscriptions === "object"
          ? parsed.subscriptions
          : {},
    };
  } catch {
    console.error(`No se pudo leer ${path}; se reescribe desde cero.`);
    return { url: maskedUrl(url), subscriptions: {} };
  }
}

function saveRegistry(path, registry) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    `${JSON.stringify({ ...registry, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
}

console.log(`eventos: ${events.join(", ")}`);
console.log(`url:     ${maskedUrl(url)}`);
console.log(`registro: ${outPath}`);
console.log(dryRun ? "modo:    dry-run (no llama a la API)\n" : "modo:    real\n");

let failed = 0;

for (const idWebhook of events) {
  const body = {
    idProduct: null,
    idWebhook,
    name: NAME,
    url,
    webhookName: NAME,
  };

  if (dryRun) {
    console.log(`[dry-run] POST /api/webhooks ${JSON.stringify({ ...body, url: maskedUrl(url) })}`);
    continue;
  }

  const response = await fetch(`${API}/api/webhooks`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "ms-api-key": apiKey,
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();

  if (!response.ok) {
    failed += 1;
    console.log(`idWebhook=${idWebhook} ERROR ${response.status} ${text.slice(0, 300)}`);
    continue;
  }

  let parsed = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    // Respuesta no JSON: se muestra el texto.
  }

  const idProductWebhook = parsed?.productWebhook?.idProductWebhook;
  if (typeof idProductWebhook !== "number") {
    failed += 1;
    console.log(
      `idWebhook=${idWebhook} SIN idProductWebhook en la respuesta: ${text.slice(0, 300)}`,
    );
    continue;
  }

  const registry = loadRegistry(outPath);
  registry.subscriptions[String(idWebhook)] = {
    idProductWebhook,
    idWebhook,
    webhookName: NAME,
    url: maskedUrl(url),
  };
  saveRegistry(outPath, registry);

  console.log(`idWebhook=${idWebhook} OK idProductWebhook=${idProductWebhook}`);
}

if (failed > 0) {
  console.error(`\n${failed} suscripción(es) fallaron.`);
  process.exit(1);
}

if (!dryRun) {
  console.log(
    `\nSuscripciones guardadas en ${outPath}. Sin ese archivo no se pueden desactivar (no hay GET).`,
  );
}
