#!/bin/sh
# Guarda la API Key de MasterShop en /opt/miru/deploy/.env.prod y la verifica.
#
# Uso:  bash scripts/guardar-ms-api-key.sh
#
# Pide la clave sin mostrarla, la escribe sin pasar por el historial del shell
# y comprueba contra la API de MasterShop que ve el pedido 3244308.
set -eu

DEST=/opt/miru/deploy/.env.prod
COMPOSE="docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v /opt/miru:/opt/miru -w /opt/miru/deploy docker:cli compose -f docker-compose.prod.yml --project-name deploy"

[ -f "$DEST" ] || { echo "ERROR: no existe $DEST"; exit 1; }

printf 'Pega la API Key de MasterShop y pulsa Enter: '
stty -echo
IFS= read -r KEY
stty echo
printf '\n'

[ -n "$KEY" ] || { echo 'ERROR: clave vacía, no se guarda nada.'; exit 1; }
case "$KEY" in
  *" "*) echo 'ERROR: la clave contiene espacios, no se guarda nada.'; exit 1 ;;
esac
[ "${#KEY}" -ge 16 ] || { echo 'ERROR: la clave parece incompleta.'; exit 1; }

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

grep -v '^MS_API_KEY=' "$DEST" > "$TMP" || true
printf 'MS_API_KEY=%s\n' "$KEY" >> "$TMP"

COUNT=$(grep -c '^[A-Z_]*=' "$TMP" || true)
if [ "$COUNT" -ne 9 ]; then
  echo "ERROR: quedarían $COUNT variables (se esperaban 9). No se toca nada."
  exit 1
fi

install -o root -g root -m 600 "$TMP" "$DEST"
echo "OK: MS_API_KEY guardada (${#KEY} caracteres)."

echo 'Recreando ingest y worker...'
$COMPOSE up -d --no-build --force-recreate ingest worker 2>&1 | tail -4
sleep 6

echo 'Probando la clave contra MasterShop (pedido 3244308)...'
set -a
. "$DEST"
set +a

RESP=$(mktemp)
CODE=$(curl -s -o "$RESP" -w '%{http_code}' \
  -H "ms-api-key: $MS_API_KEY" \
  "https://prod.api.mastershop.com/api/orders?idOrder=3244308" || echo 000)
SIZE=$(wc -c < "$RESP")
rm -f "$RESP"

echo "MasterShop respondió HTTP $CODE (${SIZE} bytes)"
case "$CODE" in
  200) echo 'OK: la clave ve el pedido. Lista para el mapeo.' ;;
  401|403) echo 'ERROR: la clave no es válida o no es del negocio dueño del pedido.' ;;
  *) echo "AVISO: respuesta inesperada $CODE; revisar la clave." ;;
esac

echo 'Health:'
curl -s -o /dev/null -w '  api.miruecommerce.pro/health -> %{http_code}\n' https://api.miruecommerce.pro/health
