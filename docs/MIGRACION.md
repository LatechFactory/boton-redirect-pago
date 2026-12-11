# Instructivo de migración y redeploy — Boton Redirect Pago

Guía para pasar todas las piezas del Botón Redirect Pago a cuentas de Sofía Sarkany: repositorio, backend, planilla de diagnóstico y la app de Shopify.

> **Importante:** el botón es el único medio de pago de la tienda. Seguir los pasos **en orden**: cada paso deja todo funcionando antes de pasar al siguiente, y el backend actual se apaga recién al final.

Para el detalle técnico de cada pieza ver [DOCUMENTACION.md](DOCUMENTACION.md).

---

## 0. Resumen y orden

| # | Paso | Quién | ¿Afecta a los compradores? |
|---|---|---|---|
| 1 | Pasar el repositorio | Latech + Sarkany | No |
| 2 | Desplegar el backend en DigitalOcean de Sarkany | Sarkany (o Latech con acceso) | No: convive con el actual |
| 3 | Mover la planilla de diagnóstico (opcional) | Sarkany | No |
| 4 | Migrar las extensiones y apuntarlas al backend nuevo | Quien tenga acceso a la app | **Sí**: es el único paso que cambia lo que ve el comprador |
| 5 | Verificar en producción | Sarkany + Latech | — |
| 6 | Transferir la app de Shopify | Latech pide, el owner de Sarkany acepta | No |
| 7 | Rotar credenciales y apagar lo viejo | Sarkany + Latech | No, si se hace en orden |

**Por qué este orden:** cambiar la URL del backend obliga a publicar una versión nueva de las extensiones (paso 4), y la versión de Shopify con la que están hechas hoy (`2025-07`) ya no se puede publicar: hay que migrarlas. La transferencia de la app (paso 6) va después, porque Latech deja de tener acceso a la app apenas se acepta. Si se prefiere que la migración la haga un equipo de Sarkany, se puede transferir primero: la app sigue funcionando contra el backend actual hasta que se publique la versión migrada.

---

## 1. Inventario: qué existe hoy y dónde

| Pieza | Dónde está hoy | Dónde queda |
|---|---|---|
| Código (extensiones + backend) | GitHub, cuenta de Latech | GitHub de Sarkany |
| App de Shopify "Boton Redirect Pago" | Dev Dashboard, organización de Latech | Organización de Sofía Sarkany |
| Backend `pisol/payment-method-checker` | DigitalOcean Functions, cuenta de Latech (namespace `sarkany-amigo-secreto`, región `nyc1`) | DigitalOcean de Sarkany |
| Planilla de diagnóstico | Google Drive de Latech | Google Drive de Sarkany |
| Admin API tokens (`SHOP_TOKENS`) | Apps creadas en el admin de cada tienda (Configuración > Apps > Desarrollar apps) | Ya están en las tiendas de Sarkany: se regeneran en el paso 7 |
| Talo | Cuenta de Talo de la tienda | Sin cambios (ver sección 9) |
| Pasarela de tarjeta (`PAY_URL_BASE`) | Servidor externo, fuera de DigitalOcean | Sin cambios (ver sección 9) |

En el mismo namespace de DigitalOcean también están las funciones `amigo-secreto/trigger` y `newsletter/unsubscribe`, que **no** son parte de este proyecto. Si también se quieren mover, coordinarlo aparte.

---

## 2. Requisitos previos

**Cuentas (de Sarkany):**
- GitHub (usuario u organización) para el repositorio.
- DigitalOcean, creada con el mail de e-commerce, con un medio de pago cargado.
- Google (Drive) para la planilla de diagnóstico.
- Acceso como **owner** a la organización de Shopify de Sofía Sarkany (solo el owner puede aceptar la transferencia de la app).

**Herramientas (en la computadora de quien haga los pasos técnicos):**
- [Node.js](https://nodejs.org/) 20 o superior.
- [Shopify CLI](https://shopify.dev/docs/api/shopify-cli) (`npm install -g @shopify/cli`).
- [doctl](https://docs.digitalocean.com/reference/doctl/how-to/install/), el CLI de DigitalOcean.
- Git.

---

## 3. Paso 1 — Repositorio

1. Sarkany crea un repositorio **vacío y privado** en su GitHub (sin README ni .gitignore) y suma a Latech como colaborador con permiso de escritura.
2. Latech sube el repositorio completo, con todas las ramas e historial:
   ```bash
   git push --mirror https://github.com/<cuenta-sarkany>/boton-redirect-pago.git
   ```
3. Sarkany verifica que estén la rama `main` y el historial de commits.
4. Cuando termine la migración, Sarkany quita a Latech como colaborador (o lo deja con acceso de solo lectura si va a dar soporte).

La rama `main` tiene el código que corre hoy en producción.

**Qué no está en el repositorio, a propósito:** el archivo `backend/.env` con las credenciales. Nunca se sube a GitHub. La plantilla con todas las variables está en `backend/.env.example`; los valores se cargan en el paso 2.

---

## 4. Paso 2 — Backend en DigitalOcean de Sarkany

El backend nuevo se crea **en paralelo** al actual. Las extensiones siguen usando el actual hasta el paso 4, así que este paso no afecta a los compradores.

### 4.1 Conectar doctl a la cuenta nueva

1. En DigitalOcean: **API > Tokens > Generate New Token**, con permisos de lectura y escritura. Copiarlo.
2. En la terminal (el nombre del contexto es a elección):
   ```bash
   doctl auth init --context sarkany
   doctl auth switch --context sarkany
   doctl account get
   ```
   El último comando tiene que mostrar el mail de e-commerce.
3. Instalar el plugin de Functions y crear un namespace:
   ```bash
   doctl serverless install
   doctl serverless namespaces create --label boton-redirect-pago --region nyc1
   doctl serverless connect boton-redirect-pago
   ```

### 4.2 Crear el archivo de variables

Copiar la plantilla y completarla:

```bash
cd backend
cp .env.example .env
```

| Variable | De dónde sale |
|---|---|
| `APP_CLIENT_ID` | `client_id` de `shopify.app.boton-redirect-pago.toml` (no es secreto) |
| `APP_CLIENT_SECRET` | Dev Dashboard > la app > Settings > Client secret. Antes de la transferencia lo pasa Latech por un canal seguro; después lo ve Sarkany directamente |
| `TARGET_GATEWAY` | `Tarjeta de crédito/débito` (igual al nombre del método en Configuración > Pagos) |
| `TRANSFER_GATEWAY` | `Transferencia Bancaria` (ídem) |
| `PAY_URL_BASE` | URL de la pasarela de tarjeta. La pasa Latech |
| `SHOP_TOKENS` | `sofia-sarkany.myshopify.com=<token>;sarkanymayorista.myshopify.com=<token>`. Por ahora los actuales, que pasa Latech por un canal seguro; en el paso 7 se reemplazan por tokens nuevos |
| `RETRY_SHOPS` | `sarkanymayorista.myshopify.com,sofia-sarkany.myshopify.com` |
| `DIAG_LOG_URL` | Vacío por ahora (se completa en el paso 3) |
| `DIAG_LOG_SECRET` | Vacío por ahora |

**Cuidados con este archivo:**
- Guardarlo en **UTF-8**. `TARGET_GATEWAY` tiene acentos: si se guarda con otra codificación (por ejemplo, editándolo con PowerShell 5), el nombre no coincide y el botón deja de aparecer.
- No subirlo a GitHub ni mandarlo por mail o chat. Los secretos (`APP_CLIENT_SECRET`, `SHOP_TOKENS`) se pasan con un link de un solo uso con vencimiento (1Password, Bitwarden Send o similar).

### 4.3 Desplegar

Desde la carpeta `backend/`:

```bash
doctl serverless deploy . --env .env
doctl serverless functions get pisol/payment-method-checker --url
```

El segundo comando devuelve la **URL nueva** del backend. Anotarla: se usa en el paso 4.

### 4.4 Probar el backend nuevo

```bash
# Preflight CORS: tiene que responder 204
curl -i -X OPTIONS "<URL nueva>"

# Sin session token: tiene que responder 400 {"error": ...}
curl -i -X POST "<URL nueva>" -H "Content-Type: application/json" -d '{"orderId":"gid://shopify/Order/1"}'
```

La prueba completa (con un pedido real) se hace en el paso 4, porque necesita el session token que solo genera la extensión.

### Volver atrás

Nada que revertir: el backend actual sigue funcionando y las extensiones siguen apuntando a él.

---

## 5. Paso 3 — Planilla de diagnóstico (opcional)

La planilla registra una fila por cada consulta al backend, y sirve para rastrear un pedido puntual cuando una clienta reporta el mensaje "No es posible cargar el método de pago". Es opcional: con `DIAG_LOG_URL` vacío el backend funciona igual.

No alcanza con transferir la propiedad de la planilla actual: el script se ejecuta como el usuario que lo publicó. Hay que volver a publicarlo desde la cuenta de Sarkany:

1. Crear una planilla de Google nueva en el Drive de Sarkany.
2. **Extensiones > Apps Script**, borrar el contenido y pegar `backend/diag-log/Code.gs`.
3. Generar una clave nueva:
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```
   Reemplazar `PEGAR_ACA_EL_SECRETO` en el script por esa clave y guardar.
4. **Implementar > Nueva implementación > Tipo: Aplicación web.** Ejecutar como: *Yo*. Quién tiene acceso: *Cualquier persona*. Autorizar los permisos que pida Google.
5. Copiar la URL de la aplicación web (termina en `/exec`).
6. En `backend/.env`: `DIAG_LOG_URL=<esa URL>` y `DIAG_LOG_SECRET=<la clave del punto 3>`.
7. Volver a desplegar: `doctl serverless deploy . --env .env`.

La URL del backend no cambia al volver a desplegar.

---

## 6. Paso 4 — Migrar las extensiones y apuntarlas al backend nuevo

Este es el paso con más trabajo y el único que cambia lo que ven los compradores.

### Por qué hay que migrar

Las extensiones están hechas con la versión `2025-07` de las extensiones de Shopify (React). Shopify CLI ya no permite publicar extensiones con versiones de más de 12 meses, así que cualquier cambio, incluso solo la URL del backend, exige migrarlas a una versión vigente. Desde `2025-10` Shopify usa **Preact y Polaris web components** en lugar de React, así que hay que reescribir la interfaz de ambas extensiones (la lógica se mantiene).

Hay que migrar **las dos extensiones** (`boton-redirect-pago` e `info-metodo-pago`), porque cada publicación incluye la app completa.

Guías oficiales:
- [Migrar extensiones de checkout a Polaris web components](https://shopify.dev/docs/apps/build/checkout/migrate-to-web-components)
- [Guía equivalente para extensiones de cuenta de cliente](https://shopify.dev/changelog/posts/polaris-web-components-migration-guides-now-available-for-checkout-and-customer-account-ui-extensions) (la página de estado del pedido)

### Pasos

1. En una rama nueva:
   ```bash
   git checkout -b migracion-extensiones
   npm install
   ```
2. En `extensions/*/shopify.extension.toml`, subir `api_version` a la última versión estable (la que indique la guía).
3. En `extensions/*/package.json`, reemplazar React por Preact según la guía (`preact`, `@preact/signals` y la versión de `@shopify/ui-extensions` que corresponda) y volver a ejecutar `npm install`.
4. Reescribir los componentes:
   - `extensions/boton-redirect-pago/src/Checkout.tsx`, `OrderStatus.tsx`, `TaloTransfer.tsx`
   - `extensions/info-metodo-pago/src/PaymentInfo.tsx`
   - `taloShared.ts` es lógica sin interfaz y casi no cambia.
5. Cambiar `BACKEND_URL` en `Checkout.tsx` y `OrderStatus.tsx` por la **URL nueva** del paso 2.
6. Mantener en `shopify.extension.toml` las capacidades `api_access = true` y `network_access = true`.
7. Probar en una tienda de desarrollo, sin tocar producción:
   ```bash
   shopify app dev --config boton-redirect-pago
   ```
   Hacer un pedido con cada método de pago y revisar:
   - **Checkout:** el aviso correcto debajo de los métodos de pago.
   - **Thank-you page, tarjeta:** botón **IR A PAGAR** que abre la pasarela con `?order=<id>`.
   - **Thank-you page, transferencia:** datos de Talo (alias, monto, vencimiento).
   - **Estado del pedido** (cuenta del cliente): lo mismo que la thank-you page.
   - Si la planilla está activa: una fila por consulta, con `http` 200.

**Mejoras recomendadas, aprovechando la migración:** en la thank-you page, escuchar los cambios del ID del pedido en lugar de leerlo una sola vez; reintentar desde la extensión si el backend falla; y mostrar un código distinto según el tipo de error, para poder diagnosticar los casos en que aparece "No es posible cargar el método de pago".

### Publicar

Una publicación de la app se aplica a **todas** las tiendas donde está instalada a la vez: no se puede publicar primero en la mayorista y después en la de Argentina. Por eso conviene hacerlo en un horario de poco tráfico y en dos pasos:

```bash
# 1. Sube la versión sin activarla
shopify app deploy --config boton-redirect-pago --no-release

# 2. La activa (también se puede hacer desde Dev Dashboard > Versions)
shopify app release --config boton-redirect-pago --version <nombre de la versión>
```

Si el CLI pide alguna declaración nueva en `shopify.app.boton-redirect-pago.toml` (por ejemplo, de accesos de red), seguir el mensaje que muestra.

Inmediatamente después, hacer un pedido de prueba con cada método en `sofia-sarkany.myshopify.com` (ver paso 5).

### Volver atrás

Desde **Dev Dashboard > la app > Versions**, publicar de nuevo la versión anterior (hoy `boton-redirect-pago-16`), que apunta al backend actual. Por eso el backend actual **no se apaga** hasta el paso 7.

Shopify documenta que se puede volver a publicar una versión anterior, pero no está probado con una versión que usa una API ya fuera de soporte. Antes del día de la publicación, conviene confirmarlo en la tienda de desarrollo o con soporte de Shopify.

---

## 7. Paso 5 — Verificar en producción

Con la versión migrada publicada, en `sofia-sarkany.myshopify.com`:

- [ ] Pedido con **Tarjeta de crédito/débito**: aparece **IR A PAGAR** y lleva a la pasarela.
- [ ] Pedido con **Transferencia Bancaria**: aparecen los datos de Talo; al acreditarse, el pedido figura como pagado.
- [ ] Desde la cuenta del cliente, en el estado del pedido, se ve lo mismo.
- [ ] La planilla nueva registra las consultas (si está activa).
- [ ] Repetir en `sarkanymayorista.myshopify.com`.

Dejar pasar al menos un día de ventas normales y revisar la planilla antes de seguir.

---

## 8. Paso 6 — Transferir la app de Shopify

Al aceptar la transferencia, la app pasa a ser de la organización de Sofía Sarkany **sin reinstalarla**: según Shopify, se mantienen el client ID, el client secret, los tokens, los permisos y la configuración. Latech deja de tener acceso a la app en el Dev Dashboard y en Shopify CLI. [Guía oficial](https://shopify.dev/docs/apps/build/dev-dashboard/transfer-custom-apps).

### Antes de pedirla

- [ ] La app tiene **distribución custom** y un link de instalación (Dev Dashboard > la app > Distribution).
- [ ] La app está instalada **con ese link** en una tienda de la organización de Sofía Sarkany.
- [ ] **Confirmar que `sarkanymayorista` y `sofia-sarkany` están en la misma organización de Shopify.** Al transferir, Shopify desinstala la app de todas las tiendas que no son de la organización de destino: si la mayorista está en otra organización, el botón desaparece ahí.
- [ ] El paso 4 está terminado, o se acordó quién va a hacer la migración después de la transferencia.

### Transferencia

1. **Latech:** Dev Dashboard > la app > **Settings > Transfer app > Transfer**. El diálogo muestra qué tiendas conservan la app y de cuáles se desinstala: revisarlo antes de confirmar.
2. **Owner de Sarkany:** aparece un aviso en el admin (**Configuración > Apps**) y en el Dev Dashboard. Entrar en **Review transfer > Accept transfer**. La solicitud vence a los 7 días.
3. Verificar que la app figura en el Dev Dashboard de Sarkany y hacer un pedido de prueba.

### Después de la transferencia

Shopify recomienda configurar una **lista de IPs permitidas** (Dev Dashboard > la app > IP allowlist) para que un token filtrado no se pueda usar desde cualquier lugar. Para apps de la propia organización no es obligatorio. Como DigitalOcean Functions no tiene IPs fijas, habría que permitir la red de DigitalOcean (ASN 14061). Activarla recién después de probar que el backend sigue respondiendo bien: una configuración incorrecta deja al backend sin acceso a los pedidos (error 403).

---

## 9. Servicios relacionados

**Talo.** El proyecto no guarda credenciales de Talo. La extensión usa la API pública de Talo con la app `talo-cvus-public` y el ID de la tienda. El webhook de acreditación apunta a la propia API de Talo (`https://api.talo.com.ar/payments/shopify/<tienda>/<pedido>?app_id=talo-cvus-public`), y es Talo quien marca el pedido como pagado en Shopify. La cuenta y la app de Talo instalada en la tienda son de la relación entre Sofía Sarkany y Talo: confirmar con Talo a nombre de quién está la cuenta.

**Pasarela de tarjeta.** El botón **IR A PAGAR** lleva a la URL de `PAY_URL_BASE`, que está en un servidor externo (no en DigitalOcean) y no forma parte de este repositorio. Confirmar quién la administra y a nombre de quién está el dominio.

---

## 10. Paso 7 — Rotar credenciales y apagar lo viejo

Hacerlo después de que la versión migrada lleve algunos días funcionando bien.

1. **Admin API tokens nuevos.** Los tokens de `SHOP_TOKENS` vienen de apps creadas en el admin de cada tienda (Configuración > Apps y canales de ventas > Desarrollar apps). Para generar uno nuevo hay que **desinstalar y reinstalar** esa app desde el admin de la tienda: el token viejo deja de funcionar en ese momento, así que hacerlo de a una tienda, en un horario de poco tráfico, y actualizar `SHOP_TOKENS` y volver a desplegar el backend enseguida. ([Guía oficial](https://shopify.dev/docs/apps/build/authentication-authorization/legacy/admin-custom-apps)). **No borrar** esas apps: no se pueden volver a crear.
2. **Client secret (opcional).** Se puede rotar desde el Dev Dashboard siguiendo la [guía de Shopify](https://shopify.dev/docs/apps/build/authentication-authorization/manage-credentials). Actualizar `APP_CLIENT_SECRET` en el backend y volver a desplegar en el mismo momento: si no coincide, el backend rechaza todas las consultas (error 401).
3. **Latech** borra la función `pisol/payment-method-checker` de su cuenta de DigitalOcean, la planilla vieja de diagnóstico y su copia local del archivo `.env`.
4. **Sarkany** quita los accesos de Latech que ya no hagan falta (GitHub, DigitalOcean, colaboradores de la tienda).

---

## 11. Resumen de cómo volver atrás

| Si falla… | Qué hacer |
|---|---|
| El backend nuevo (paso 2) | Nada: las extensiones siguen usando el actual. Corregir y volver a desplegar |
| La planilla (paso 3) | Dejar `DIAG_LOG_URL` vacío y volver a desplegar. El botón no se ve afectado |
| La versión migrada (paso 4) | Publicar la versión anterior desde Dev Dashboard > Versions |
| La transferencia (paso 6) | Mientras está pendiente, Latech puede cancelarla. Una vez aceptada no se puede deshacer |
| Un token nuevo (paso 7) | Revisar `SHOP_TOKENS` y volver a desplegar. El backend responde 403 si falta el token de una tienda, y 401 si el client secret no coincide |

---

## 12. Checklist final

- [ ] Repositorio en el GitHub de Sarkany, con historial completo
- [ ] Backend desplegado en DigitalOcean de Sarkany y probado
- [ ] Planilla de diagnóstico en el Drive de Sarkany (opcional)
- [ ] Extensiones migradas, apuntando al backend nuevo y publicadas
- [ ] Pedidos de prueba con ambos métodos, en ambas tiendas
- [ ] App transferida a la organización de Sofía Sarkany
- [ ] Admin API tokens regenerados
- [ ] Función, planilla y credenciales viejas eliminadas del lado de Latech
- [ ] Accesos de Latech quitados
