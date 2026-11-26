#!/bin/sh
# Reconstruye /opt/miru/deploy/.env.prod desde las variables que siguen vivas
# en los contenedores y recrea los servicios para validarlo.
#
# Uso:  bash scripts/restaurar-env-prod.sh
#
# No imprime ningún valor: solo nombres y longitudes.
set -eu

DEST=/opt/miru/deploy/.env.prod
COMPOSE="docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v /opt/miru:/opt/miru -w /opt/miru/deploy docker:cli compose -f docker-compose.prod.yml --project-name deploy"

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

{
  printf '# Miru-Ecommerce · variables de los servicios del VPS (reconstruido)\n'
  printf '\n# --- Supabase Cloud (produccion) ---\n'
  docker exec miru-ingest sh -c 'printf "SUPABASE_URL=%s\n" "$SUPABASE_URL"; printf "SUPABASE_SERVICE_ROLE_KEY=%s\n" "$SUPABASE_SERVICE_ROLE_KEY"'
  printf '\n# --- Webhooks ---\n'
  docker exec miru-ingest sh -c 'printf "MIRU_WEBHOOK_HMAC_SECRET=%s\n" "$MIRU_WEBHOOK_HMAC_SECRET"; printf "MIRU_WEBHOOK_QUEUE=%s\n" "$MIRU_WEBHOOK_QUEUE"'
  printf '\n# --- Ingesta ---\nPORT=3001\nHOST=0.0.0.0\n'
  printf '\n# --- Servidor MCP (solo lectura) ---\n'
  docker exec miru-mcp sh -c 'printf "MCP_API_TOKEN=%s\n" "$MCP_API_TOKEN"; printf "MCP_TENANT_ID=%s\n" "$MCP_TENANT_ID"'
  printf '\n# REDIS_URL lo fija docker-compose.\n'
} > "$TMP"

echo "Variables escritas:"
awk -F= '/^[A-Z_]+=/{printf "  %-32s %d chars\n", $1, length($2)}' "$TMP"

COUNT=$(grep -c '^[A-Z_]*=' "$TMP" || true)
SERVICE_ROLE=$(awk -F= '/^SUPABASE_SERVICE_ROLE_KEY=/{print length($2)}' "$TMP")
MCP_TOKEN=$(awk -F= '/^MCP_API_TOKEN=/{print length($2)}' "$TMP")

if [ "$COUNT" -ne 8 ]; then
  echo "ERROR: se esperaban 8 variables y hay $COUNT. No se toca nada."
  exit 1
fi
if [ "$SERVICE_ROLE" -lt 100 ] || [ "$MCP_TOKEN" -lt 32 ]; then
  echo "ERROR: alguna clave quedó truncada. No se toca nada."
  exit 1
fi

install -o root -g root -m 600 "$TMP" "$DEST"
echo "OK: $DEST restaurado (600 root)."

echo "Recreando servicios..."
$COMPOSE up -d --no-build --force-recreate ingest worker mcp 2>&1 | tail -6

echo "Esperando..."
sleep 8
for i in 1 2 3 4 5; do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' https://api.miruecommerce.pro/health || true)
  if [ "$CODE" = "200" ]; then echo "health: $CODE"; break; fi
  echo "health: $CODE (reintentando)"; sleep 5
done

echo "Estado de contenedores:"
docker ps --filter name=miru- --format '{{.Names}}  {{.Status}}'
