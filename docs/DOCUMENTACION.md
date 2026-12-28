# Boton Redirect Pago - Documentación

App de Shopify (Checkout Extensibility) + backend serverless para guiar al comprador en el pago de pedidos con métodos de pago manuales: **Tarjeta de crédito/débito** (pago en una pasarela externa) y **Transferencia Bancaria** (vía Talo).

---

## 1. Resumen

La app acompaña al comprador en tres momentos de la compra:

1. **Checkout (paso de pago):** debajo de la lista de métodos de pago muestra un aviso que explica qué va a pasar según el método elegido.
2. **Thank-you page (pedido confirmado):** si el pedido quedó pendiente de pago, muestra:
   - un botón **IR A PAGAR** que lleva a la pasarela externa, si el método fue *Tarjeta de crédito/débito*;
   - los datos de transferencia (alias, titular, banco, monto y vencimiento), si el método fue *Transferencia Bancaria*.
3. **Estado del pedido (cuenta del cliente):** muestra lo mismo que la thank-you page, para que el comprador pueda volver a pagar más tarde desde su cuenta.

Shopify no le informa a las extensiones de checkout el nombre real del método de pago manual, así que un backend propio consulta el pedido en la Admin API de Shopify y decide qué mostrar.

---

## 2. Arquitectura

```
                         CHECKOUT (paso de pago)
  Extensión "info-metodo-pago"  ->  muestra aviso según el método elegido
                                    (no usa backend)

                 THANK-YOU PAGE  /  ESTADO DEL PEDIDO
  Extensión "boton-redirect-pago"
        |
        |  1. POST { orderId } + session token de Shopify
        v
  Backend (DigitalOcean Function "pisol/payment-method-checker")
        |  2. valida el session token
        |  3. consulta el pedido en la Admin API de la tienda
        v
  Shopify Admin API (GraphQL, permiso read_orders)
        |
        |  4. responde { show, mode, payUrl }
        v
  Extensión
        |-- mode "redirect"  -> botón IR A PAGAR (pasarela externa)
        |-- mode "transfer"  -> datos de transferencia (API de Talo)
        '-- otro caso        -> mensaje de estado

  (Opcional) Backend -> Google Sheet de diagnóstico, una fila por consulta
```

| Pieza | Tecnología | Dónde vive |
|---|---|---|
| App Shopify "Boton Redirect Pago" | App extension-only (sin panel en el admin) | Dev Dashboard de Shopify, organización LATECH |
| Extensión `info-metodo-pago` | Checkout UI extension (Preact y Polaris web components), API 2026-10 | Checkout de Shopify |
| Extensión `boton-redirect-pago` | Checkout UI + Customer Account UI extension (Preact y Polaris web components), API 2026-10 | Thank-you page y estado del pedido |
| Backend `payment-method-checker` | Node.js 18, sin dependencias externas | DigitalOcean Functions |
| Pagos por transferencia | API pública de Talo | Talo |
| Registro de diagnóstico (opcional) | Google Apps Script + Google Sheets | Google Drive |

Las tiendas tienen que ser **Shopify Plus**, porque las extensiones en el checkout y la thank-you page requieren Plus.

---

## 3. Extensión `info-metodo-pago` (checkout)

**Ubicación:** debajo de la lista de métodos de pago (`purchase.checkout.payment-method-list.render-after`), antes de la dirección de facturación.

**Qué hace:** según el método seleccionado, muestra un recuadro informativo:

| Método | Mensaje |
|---|---|
| Tarjeta de crédito/débito | "Al continuar, te redirigiremos a una página segura para completar el pago. Si no finalizás el proceso, el pedido se cancelará automáticamente." |
| Transferencia Bancaria | "Al continuar, vas a encontrar el alias y los datos para transferir. Tendrás 1 hora para realizar el pago; después, la orden se cancelará automáticamente." |

Para cualquier otro método no muestra nada.

**Cómo identifica el método:** en el checkout Shopify solo expone un identificador interno (`handle`) de cada método, no su nombre visible, y ese identificador es distinto en cada tienda. La extensión:

1. Busca el `handle` en una tabla configurada con los métodos de la tienda de producción (`sofia-sarkany.myshopify.com`).
2. Si no lo encuentra (por ejemplo, en otra tienda), usa el **orden** de los métodos manuales: el primero se toma como *Tarjeta de crédito/débito* y el segundo como *Transferencia Bancaria*.

Por eso, en tiendas que no están en la tabla, es importante mantener ese orden de los métodos manuales en **Configuración > Pagos**.

Esta extensión no llama al backend ni a ningún servicio externo.

---

## 4. Extensión `boton-redirect-pago` (thank-you y estado del pedido)

Una misma extensión con dos puntos de entrada:

| Página | Target de Shopify | Archivo |
|---|---|---|
| Thank-you page | `purchase.thank-you.block.render` | `src/Checkout.tsx` |
| Estado del pedido (cuenta del cliente) | `customer-account.order-status.block.render` | `src/OrderStatus.tsx` |

Ambos son **bloques**: el comerciante tiene que agregarlos desde el editor del checkout (y de la página de estado del pedido) en el admin de Shopify.

### Flujo

1. Al cargar, muestra "Cargando método de pago…".
2. Pide a Shopify un **session token** (un token firmado que identifica a la tienda y a la app) y lo envía al backend junto con el ID del pedido.
3. Según la respuesta del backend:

| Respuesta | Qué ve el comprador |
|---|---|
| `mode: "redirect"` | Botón **IR A PAGAR**, que abre la pasarela con `?order=<id del pedido>` |
| `mode: "transfer"` | Bloque de transferencia Talo (ver sección 5) |
| Cualquier otro caso (pedido ya pagado, otro método, error) | Texto "No es posible cargar el método de pago." |

La extensión tiene habilitado `network_access` (llamadas a servicios externos) y `api_access`.

---

## 5. Integración con Talo (Transferencia Bancaria)

Cuando el backend indica `mode: "transfer"`, la extensión se comunica directamente con la API pública de Talo (`https://api.talo.com.ar/payments/`):

1. **Crea u obtiene el pago** en Talo con el monto y la moneda del pedido, el ID de la tienda y el ID del pedido. El pago queda asociado al pedido (`external_id`) y Talo recibe una URL de webhook para notificar a Shopify cuando se acredita.
2. **Muestra los datos para transferir:**
   - alias exclusivo para esta compra (con botón Copiar);
   - monto exacto (con botón Copiar);
   - titular y banco;
   - fecha y hora límite de pago, y una cuenta regresiva cuando faltan menos de 24 horas.
3. **Consulta el estado del pago cada 10 segundos** y actualiza la pantalla:

| Estado en Talo | Qué se muestra |
|---|---|
| `PENDING` | Aviso: "Tu orden permanecerá pendiente hasta que recibamos tu pago." |
| `UNDERPAID` | Aviso "Pago incompleto", con lo transferido y lo que falta |
| `SUCCESS` / `OVERPAID` | "Ya recibimos tu pago y estamos preparando tu pedido." |
| `EXPIRED` | "El plazo para el pago expiró. Tu orden será cancelada." |

El comprador no necesita enviar comprobante: la acreditación la informa Talo.

En la thank-you page el monto sale del total del checkout. En el estado del pedido sale del total de la orden.

---

## 6. Backend `payment-method-checker`

Función serverless en **DigitalOcean Functions** (paquete `pisol`, runtime Node.js 18, timeout de 30 segundos). Código en `backend/packages/pisol/payment-method-checker/index.js`.

### Por qué existe

El nombre real del método de pago manual ("Tarjeta de crédito/débito", "Transferencia Bancaria") solo está disponible en la **Admin API** de Shopify, que no se puede usar desde el navegador del comprador. El backend hace esa consulta de forma segura y compara por **nombre**, que es igual en todas las tiendas.

### Flujo de una consulta

1. Recibe `POST` con `{ "orderId": "..." }` y el header `Authorization: Bearer <session token>`.
2. **Valida el session token:** firma (HMAC SHA-256 con el client secret de la app), vencimiento y que el token sea de esta app.
3. Obtiene el dominio de la tienda **desde el token**, no desde datos enviados por el navegador.
4. Busca el Admin API token configurado para esa tienda.
5. Consulta el pedido en la Admin API (GraphQL):
   ```graphql
   query GetOrderGateway($id: ID!) {
     order(id: $id) {
       id
       name
       confirmationNumber
       displayFinancialStatus
       paymentGatewayNames
       transactions { id formattedGateway manualPaymentGateway }
     }
   }
   ```
6. Decide:
   - si el método es `TARGET_GATEWAY` y el pedido está **pendiente** → `mode: "redirect"` y arma la URL de pago;
   - si el método es `TRANSFER_GATEWAY` y el pedido está **pendiente** → `mode: "transfer"`;
   - en otro caso → `show: false`.

### Reintentos (tiendas configuradas)

En la thank-you page, la extensión puede consultar antes de que Shopify termine de registrar el pedido. Para las tiendas listadas en `RETRY_SHOPS`, el backend vuelve a consultar cuando el pedido todavía no existe, aún no tiene transacciones, o Shopify responde con límite de uso o error temporal:

- esperas crecientes entre intentos (0,8 s, 1,2 s, 2 s, 3 s, con una pequeña variación aleatoria);
- cada consulta tiene un máximo de 4 segundos;
- tiempo total máximo de reintentos: 12 segundos.

Los errores de credenciales o permisos no se reintentan.

### Respuestas

| HTTP | Cuándo | Cuerpo |
|---|---|---|
| 200 | Pedido encontrado | `{ show, mode, payUrl, gatewayNames }` (y datos de diagnóstico si la tienda tiene reintentos) |
| 204 | Preflight CORS (`OPTIONS`) | vacío |
| 400 | Falta el token o el `orderId` | `{ error }` |
| 401 | Token inválido, vencido o de otra app | `{ error }` |
| 403 | La tienda no tiene Admin API token configurado | `{ error, shop }` |
| 404 | El pedido no se encontró en la Admin API | `{ error, details }` |
| 502 | Falló la conexión con la Admin API | `{ error }` |

Ejemplo de respuesta exitosa:

```json
{
  "show": true,
  "mode": "redirect",
  "payUrl": "https://pasarela.ejemplo/?order=1234567890",
  "gatewayNames": ["Tarjeta de crédito/débito"]
}
```

### Registro de diagnóstico (opcional)

Si `DIAG_LOG_URL` está configurada, cada consulta agrega una fila a una planilla de Google (script en `backend/diag-log/Code.gs`) con: fecha, tienda, número de pedido, código HTTP, motivo, cantidad de intentos, demora, estado de pago, métodos de pago, resultado, origen y navegador.

No se guardan datos personales del comprador. Si la planilla falla, la respuesta al comprador no se ve afectada.

---

## 7. Seguridad

- El backend **nunca confía solo en el ID del pedido**: valida el session token firmado por Shopify y toma la tienda de ese token. Con un token de una tienda no se pueden consultar pedidos de otra.
- Los Admin API tokens tienen **solo permiso de lectura de pedidos** (`read_orders`) y viven únicamente en las variables de entorno del backend, nunca en el código de las extensiones.
- El client secret de la app también vive solo en el backend.
- Las extensiones de checkout corren en el entorno aislado de Shopify, sin acceso a datos de tarjeta ni al HTML del checkout.
- El registro de diagnóstico está protegido con una clave compartida (`DIAG_LOG_SECRET`).

---

## 8. Configuración del backend

Variables de entorno (archivo `backend/.env`, nunca se sube al repositorio):

| Variable | Descripción |
|---|---|
| `APP_CLIENT_ID` | Client ID de la app de Shopify |
| `APP_CLIENT_SECRET` | Client secret de la app (Dev Dashboard > la app > API credentials) |
| `TARGET_GATEWAY` | Nombre exacto del método que activa el botón de pago. Por defecto: `Tarjeta de crédito/débito` |
| `TRANSFER_GATEWAY` | Nombre exacto del método que activa la transferencia Talo. Por defecto: `Transferencia Bancaria` |
| `PAY_URL_BASE` | URL de la pasarela externa. Se le agrega `?order=<id>` |
| `ADMIN_API_VERSION` | Versión de la Admin API (hoy `2025-07`) |
| `SHOP_TOKENS` | Admin API token por tienda, formato `tienda.myshopify.com=token;otra.myshopify.com=token` |
| `RETRY_SHOPS` | Tiendas con reintentos activos, separadas por coma. Vacío = sin reintentos |
| `DIAG_LOG_URL` | URL del Apps Script de diagnóstico. Vacío = apagado |
| `DIAG_LOG_SECRET` | Clave compartida con el Apps Script |

**Importante:** `TARGET_GATEWAY` y `TRANSFER_GATEWAY` tienen que coincidir **exactamente** (mayúsculas, acentos y barras incluidos) con el nombre del método de pago manual en **Configuración > Pagos** de cada tienda.

---

## 9. Operación

### Publicar cambios en las extensiones

Desde la raíz del proyecto:

```bash
shopify app deploy --config boton-redirect-pago
```

Crea una nueva versión de la app y la publica en todas las tiendas donde está instalada. Para subirla sin publicarla, agregar `--no-release` y publicarla después desde el Dev Dashboard o con `shopify app release`.

Para probar sin afectar producción: `shopify app dev --config boton-redirect-pago`.

### Publicar cambios en el backend

Desde la carpeta `backend/`, con [doctl](https://docs.digitalocean.com/reference/doctl/how-to/install/) instalado y conectado:

```bash
doctl serverless deploy . --env .env
doctl serverless functions get pisol/payment-method-checker --url
```

El segundo comando devuelve la URL pública. Si cambia, hay que actualizar `BACKEND_URL` en `src/backend.ts` y volver a publicar las extensiones.

### Agregar una tienda nueva

1. Instalar la app "Boton Redirect Pago" en la tienda (tiene que ser Shopify Plus).
2. Crear en la tienda los métodos de pago manuales con los nombres exactos de `TARGET_GATEWAY` y `TRANSFER_GATEWAY`, en ese orden.
3. Crear un Admin API token: **Configuración > Apps y canales de ventas > Desarrollar apps > Crear app**, activar `read_orders`, instalar y copiar el token.
4. Agregar `tienda.myshopify.com=token` a `SHOP_TOKENS` y volver a publicar el backend.
5. Opcional: agregar la tienda a `RETRY_SHOPS`.
6. En el editor del checkout, agregar el bloque en la thank-you page y en la página de estado del pedido.
7. Hacer un pedido de prueba con cada método.

### Cambiar los textos del checkout

Los mensajes están en `extensions/info-metodo-pago/src/PaymentInfo.tsx` (`MESSAGE_CARD` y `MESSAGE_TRANSFER`). Después de editarlos, volver a publicar las extensiones.

### Cambiar el nombre de un método de pago

Si se renombra un método en Shopify, actualizar `TARGET_GATEWAY` o `TRANSFER_GATEWAY` y volver a publicar el backend. Si no, el botón o los datos de transferencia dejan de aparecer.

---

## 10. Diagnóstico de problemas

| Síntoma | Causa probable |
|---|---|
| No aparece el aviso en el checkout | El método no está en la tabla de `handle` y no está en las dos primeras posiciones de los métodos manuales |
| "No es posible cargar el método de pago." en la thank-you | El pedido no está pendiente, el método no coincide con los nombres configurados, o el backend respondió con error |
| El backend responde 401 | El client ID o client secret del backend no coinciden con los de la app |
| El backend responde 403 | Falta el token de esa tienda en `SHOP_TOKENS` |
| El backend responde 404 en pedidos recién creados | Shopify todavía no terminó de registrar el pedido; agregar la tienda a `RETRY_SHOPS` |
| No aparecen los datos de transferencia | Error al crear el pago en Talo (revisar la consola del navegador) |

La planilla de diagnóstico (si está activa) muestra para cada consulta la tienda, el pedido, el resultado y el motivo.

---

## 11. Estructura del proyecto

```
boton-redirect-pago/
├── shopify.app.boton-redirect-pago.toml   Configuración de la app
├── extensions/
│   ├── info-metodo-pago/                  Aviso en el checkout
│   │   ├── shopify.extension.toml
│   │   └── src/PaymentInfo.tsx
│   └── boton-redirect-pago/               Thank-you y estado del pedido
│       ├── shopify.extension.toml
│       └── src/
│           ├── Checkout.tsx               Thank-you page
│           ├── OrderStatus.tsx            Estado del pedido
│           ├── backend.ts                 URL del backend y consulta de qué mostrar
│           ├── PayDecisionView.tsx        Vista común: cargando, botón, transferencia o error
│           ├── TaloTransfer.tsx           Datos de la transferencia en la thank-you
│           ├── TaloTransferUI.tsx         UI de transferencia, común a las dos páginas
│           └── taloShared.ts              Lógica compartida de Talo
└── backend/
    ├── project.yml                        Definición de la función en DigitalOcean
    ├── .env.example                       Plantilla de variables de entorno
    ├── packages/pisol/payment-method-checker/index.js
    └── diag-log/Code.gs                   Script de la planilla de diagnóstico
```
