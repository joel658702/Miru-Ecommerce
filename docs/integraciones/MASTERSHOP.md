# Integración MasterShop

Fuente: **Mastershop Public API** (Postman), commit `228af8e` del `public.json`.
Verificado el **26-nov-2026**. Base: `https://prod.api.mastershop.com` · Auth:
cabecera **`ms-api-key`**.

> Lo que sigue separa dos cosas: lo que la **API garantiza** (rutas, cuerpos,
> errores) y lo que la plataforma **envía hoy** en las notificaciones, que su
> propio catálogo declara **no contractual** y puede cambiar sin aviso.

## 1. Estado real de la conexión

| Comprobación                        | Resultado                                                  |
| ----------------------------------- | ---------------------------------------------------------- |
| API de MasterShop alcanzable        | **No desde este VPS**: todas las rutas dan `403` (WAF)     |
| `ms-api-key` del negocio en el VPS  | **Configurada** (50 caracteres), inservible por el bloqueo |
| Receptor `/webhooks/mastershop/...` | **Implementado y desplegado** el 26-nov-2026               |
| Muestra de pedido real              | **Pendiente**: llegará por webhook, no por la API          |

El receptor guarda el crudo de cada notificación real; la primera que llegue da
la forma del pedido que la API no puede entregar desde aquí.

La llave está guardada, pero desde este servidor no sirve: el edge rechaza
cualquier petición (§2). Las suscripciones se crean desde el panel de MasterShop
pegando la URL.

## 2. Autenticación

- Toda operación lleva `ms-api-key`. El **edge** valida la llave, resuelve
  usuario y negocio, e inyecta el contexto; el servicio nunca ve la petición si
  la llave falta, está inactiva o no tiene permiso.
- El alcance sale siempre de la llave: un id de otro negocio se ignora o se
  rechaza. El cuerpo nunca lleva `idBussiness` ni `idUser`.
- Errores: `401` API Key requerida/no válida, `403` sin permiso, `429`
  `{ "error": "Demasiadas solicitudes, intenta de nuevo más tarde" }`.
- El cupo y la ventana del límite son configurables: se leen de las cabeceras
  de cada respuesta, no se asumen.

### El edge bloquea a este VPS (verificado 26-nov-2026)

Desde `86.48.30.152` **todas** las rutas de `prod.api.mastershop.com`
responden `403 {"message":"Forbidden"}` con `x-amzn-errortype:
ForbiddenException`, incluida la raíz y rutas que no existen. Ocurre con y sin
`ms-api-key`, y con User-Agent de navegador. No es un problema de la llave: es
un bloqueo de AWS API Gateway/WAF contra la IP del servidor (VPS en EE. UU.).

Consecuencias:

- El **pull** (`GET/POST /api/orders*`), la creación de pedidos y la
  suscripción por API **no son viables desde este VPS**.
- Los **webhooks entrantes siguen funcionando**: es MasterShop quien llama a
  Miru, no al revés. Por eso el webhook es el camino principal, no el respaldo.
- Si más adelante hace falta el pull: pedir a MasterShop que permita la IP o
  salir por un proxy con IP colombiana. No se implementa nada de eso ahora.

## 3. Suscripciones de webhook

`POST /api/webhooks` crea **una suscripción por evento y URL**; cubre todos los
productos del negocio:

```json
{
  "idProduct": null,
  "idWebhook": 15,
  "name": "Miru",
  "url": "https://api.miruecommerce.pro/webhooks/mastershop/<connection_id>?token=<token>",
  "webhookName": "Miru"
}
```

- `idProduct` es obligatorio por compatibilidad (admite `null`) y se ignora.
- `name` y `webhookName`: **solo letras y espacios**.
- Es idempotente: la misma URL + misma llave + mismo evento devuelve la misma
  suscripción, activada.
- Responde `productWebhook.idProductWebhook`. **No existe ningún endpoint para
  listar suscripciones**: ese id no se recupera. Se guarda en
  `var/mastershop-webhooks.json` (gitignored, modo 600) con
  `scripts/mastershop-subscribe.mjs`.
- `PUT /api/webhooks` solo cambia `isEnable` (`0|1|true|false`) y recibe
  `idProductWebhook` + `idProduct` (ignorado). Si el id no existe o es de otro
  negocio responde `200` con lista vacía, no `404`.

### Eventos (`idWebhook`) aceptados

| id    | Evento                                     | Familia                   |
| ----- | ------------------------------------------ | ------------------------- |
| 15    | Pedido creado                              | General                   |
| 16    | Cambio de estado del pedido                | General                   |
| 17    | Cambio de estado de la transportadora      | General                   |
| 18    | Pedido entregado                           | General                   |
| 19    | Pedido por alistar                         | General                   |
| 20    | Pedido pendiente                           | —                         |
| 21    | Pedido por recolectar                      | Específico transportadora |
| 22    | Pedido recolectado                         | Específico transportadora |
| 23    | Pedido en tránsito                         | Específico transportadora |
| 25    | Pedido en reparto                          | Específico transportadora |
| 26    | Pedido en oficina                          | Específico transportadora |
| 27    | Pedido con novedad                         | Específico transportadora |
| 28–37 | Variantes contra entrega / pago anticipado | —                         |

Un `idWebhook` fuera de la lista se rechaza con `400`. Los **generales**
entregan todos los cambios posteriores al estado `2` (llegan transiciones que
quizá no interesen); los **específicos** solo el estado que nombran. Miru se
suscribe a `15, 16, 17, 18, 27`.

## 4. Contenido de la notificación

Sobre observado el 2026-10-02: `{ "eventName": string, "body": { ...pedido } }`.

```
eventName (string)
body
├─ id_status (number)
├─ carrier_status_info (object — eventos de transportadora)
│  ├─ id_carrier_status_update (number)   ← varía por transportadora
│  ├─ carrier_status (string)             ← campo por el que se ramifica
│  └─ carrier_status_code (string)
├─ carrier_novelty (object — «Pedido con Novedad»)
│  ├─ noveltyCode (string) · description (string) · note (string | null)
└─ order_logistics (object — «Pedido Por Alistar», estado 3)
   ├─ carrier_name · shipping_rate · shipping_label · url_tracking
   └─ carrier_tracking_code
```

`body` trae además `id_order`, `id_Bussiness` (escrito así), `customer`,
`shipping_address`, `billing_address`, `order_transaction`, `order_Items`,
`external_order_id`, `date_created_order` y `date_update_order`, entre otros.
**La forma completa no está documentada**: hay que verla en un pedido real.

### Trampa: los eventos de transportadora llegan siempre con `id_status = 6`

| Evento             | `body.id_status` | `carrier_status_info.carrier_status`     |
| ------------------ | ---------------- | ---------------------------------------- |
| Pedido En Reparto  | 6                | `Pedido en reparto`                      |
| Pedido En Oficina  | 6                | `Pedido en oficina de la transportadora` |
| Pedido con Novedad | 6                | `Pedido con Novedad`                     |

Filtrar solo por `id_status` deja los tres indistinguibles.

## 5. Estados MasterShop → Miru

| `id_status` | MasterShop     | Estado Miru   |
| ----------- | -------------- | ------------- |
| 1           | Por Confirmar  | `pendiente`   |
| 2           | Pendiente      | `confirmado`  |
| 3           | Por Alistar    | `confirmado`  |
| 4           | Por Recolectar | `confirmado`  |
| 5           | Recolectada    | `en_transito` |
| 6           | En tránsito    | `en_transito` |
| 8           | Entregada      | `entregado`   |
| 9           | Cancelada      | `cancelado`   |
| 10          | Devuelta       | `devuelto`    |
| 11          | Reclamaciones  | `novedad`     |

No existe el identificador `7`. El estado `3` es el que indica guía generada.

## 6. Endpoints de pedidos: lo que no es obvio

- **Detalle**: no hay `GET /api/orders/{id}`. Se consulta `GET /api/orders` con
  uno de `idOrder`, `externalOrderId` o `carrierTrackingCode`; sin ninguno,
  `400`. Responde también `404` cuando el pedido no es visible para el negocio.
- **Listado**: `POST /api/orders/list?page=&limit=`. Sin **ningún** filtro la
  respuesta se limita a los **últimos 7 días**, sin aviso ni campo que lo
  indique. Basta un filtro cualquiera (p. ej. `startDate`) para recorrer todo el
  histórico; se pagina hasta recibir una página vacía.
- `limit > 50` **se recorta a 50 en silencio**: no se puede usar «menos
  resultados que el limit» como fin de paginación.
- **Identificador externo**: al crear (`id_order`) admite letras, números, `-` y
  `_`; `GET /api/orders` rechaza `_` con `400`; el filtro del listado lo admite.
  Usar solo letras, números y guiones.
- **Crear** (`POST /api/orders`): tres invariantes que el esquema no expresa y
  que responden `400`:
  1. `order_transaction.total` = Σ(`price × quantity`) + Σ(`additional_charge.value`),
     con igualdad exacta y aritmética decimal.
  2. `currency` debe ser legal en el país de la dirección.
  3. `documentNumber` y `documentType` van los dos o ninguno.
- **Actualizar** (`PUT /api/orders/{idOrder}`): solo estados `1` y `2` (si no,
  `409`); transiciones `1→2`, `1→9`, `2→9`; cancelar es exactamente
  `{ "idStatus": 9 }`; una dirección se reemplaza entera o no viaja.

## 7. Receptor del lado de Miru

```
https://api.miruecommerce.pro/webhooks/mastershop/<connection_id>?token=<token>
```

Diseño acordado:

- `token` = HMAC-SHA256 truncado a 128 bits de `miru.connection.v1:<connection_id>`
  con el secreto del servidor, comparado en tiempo constante. La notificación
  **no trae firma**: la URL es el único secreto, no se publica ni se registra en
  logs.
- La ruta solo resuelve conexiones con `plataforma = 'MasterShop'` y
  `estado = 'activa'`; una conexión de Dropi o Effi no sirve por aquí.
- Guarda el evento **crudo** antes de responder; ACK medido en producción:
  250–390 ms con conexión caliente (el primer hit paga TLS).
- Idempotencia por `id_order:id_status:date_update_order`; si la fecha no es
  legible se usa el hash del cuerpo, para no colapsar notificaciones distintas.
- Tolerar duplicados, desorden y campos nuevos: el emisor no documenta
  reintentos, timeout ni orden.

**Estado:** el receptor persiste y responde, pero **no encola**. El mapeo a
`order.upserted` sigue pendiente: el worker exige `unit_cost_cents` y
`gateway_fee_cents`, que **no** aparecen en la documentación, e inventarlos
alteraría el fee del 5 % y el margen. Los eventos quedan con `processed_at` en
null, listos para reprocesar contra un payload real.

## 8. Modelo de integración: proveedor con muchos dropshippers

Naty Okis es **proveedor**; sus pedidos los generan cientos de dropshippers, cada
uno con su propia cuenta. Suscribir un webhook por dropshipper **no es viable**:
no se conocen de antemano, cambian a diario y crecería sin control.

Lo que sostiene el diseño:

- Un **único webhook en el negocio del proveedor** (dueño de la API Key) debe
  recibir todos los pedidos que entran a ese negocio. Su documentación lo dice:
  la suscripción cubre todos los productos del negocio, no un dropshipper.
- Si esa emisión no ocurre, el problema es de su plataforma y se resuelve con
  soporte, no multiplicando suscripciones.

### Vías, con trade-offs

| Vía                                                      | Latencia      | Depende de dropshippers | Bloqueo actual                          |
| -------------------------------------------------------- | ------------- | ----------------------- | --------------------------------------- |
| Webhook del proveedor                                    | Segundos      | No                      | No llega ningún evento (a diagnosticar) |
| Pull `POST /api/orders/list` con `startDate` incremental | 1–5 min       | No                      | **403 del edge a esta IP**              |
| Integración oficial / partner con MasterShop             | Según acuerdo | No                      | Requiere gestión comercial              |

**Decisión:** el _pull_ incremental es la columna vertebral (una sola llave, sin
importar cuántos dropshippers haya) y el webhook es el acelerador en tiempo
real. Para el _pull_ hace falta que MasterShop habilite la IP del VPS o salir
por un proxy con IP colombiana. No se implementa nada hasta resolver el `403`.

## 9. Plan de conexión y bloqueadores

1. **Suscripciones desde el panel de MasterShop** (Configuraciones →
   Herramientas → Webhooks): una por evento, con la URL del receptor. No
   requiere API Key. **Hecho el 26-nov-2026**: webhook "Miru" activo con 12
   eventos sobre la conexión de producción.
2. **API Key** del negocio (MasterShop → Configuraciones → Herramientas → Api
   Key) en `MS_API_KEY`. **Hecho, pero inservible desde el VPS por el `403`
   del edge.** Solo servirá si se habilita la IP o se sale por un proxy
   colombiano.
3. Conseguir el primer webhook real: crear un pedido nuevo o mover el estado de
   uno existente **después** de la suscripción. Los eventos no son retroactivos.
4. Implementar el mapeo `mastershop → order.upserted` con ese payload y encolar
   desde el receptor.
5. Prueba punta a punta con un pedido de prueba y verificación en el panel.
