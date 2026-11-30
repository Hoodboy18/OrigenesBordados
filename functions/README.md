# API de Orígenes Bordados

API REST sobre **Cloud Functions de Firebase** que hace el CRUD de las colecciones de Firestore:
`users`, `artisans`, `products`, `sales` y `transactions`.

- **URL:** `https://us-central1-origenes-bordados-f3013.cloudfunctions.net/api`
- **Swagger interactivo:** `https://us-central1-origenes-bordados-f3013.cloudfunctions.net/api/docs`
- **Swagger en archivo:** [`docs/openapi.yaml`](docs/openapi.yaml) (también [`docs/openapi.json`](docs/openapi.json))
- **Postman:** [`docs/OrigenesBordados.postman_collection.json`](docs/OrigenesBordados.postman_collection.json)

Funciona igual en **Mac** (app Terminal) y en **Windows** (PowerShell).

---

## 1. Instalar las herramientas (una sola vez)

### En Mac
1. Instala **Node.js 22 LTS** desde <https://nodejs.org> (botón "LTS", descarga el instalador `.pkg` y sigue los pasos).
2. Abre la app **Terminal** (Cmd + Espacio, escribe "Terminal") y comprueba la instalación:
   ```bash
   node -v
   ```
   Debe mostrar `v22...`.
3. Instala la herramienta de Firebase (pedirá la contraseña de tu Mac; al escribirla no se ve nada, es normal):
   ```bash
   sudo npm install -g firebase-tools
   ```
4. Inicia sesión con la cuenta de Google **dueña del proyecto** de Firebase (se abre el navegador):
   ```bash
   firebase login
   ```

### En Windows
1. Instala **Node.js 22 LTS** desde <https://nodejs.org> (instalador de Windows, opciones por defecto).
2. Abre **PowerShell** y comprueba con `node -v` que muestre `v22...`.
3. Instala la herramienta de Firebase: `npm install -g firebase-tools`.
4. Inicia sesión: `firebase login`.

## 2. Preparar el proyecto

Desde la carpeta del repositorio (`OrigenesBordados`):

```bash
cd functions
npm install
npm test
```

`npm test` compila y corre las pruebas automáticas (no tocan Firebase). Todas deben salir en `pass`.

## 3. Crear la clave de administrador (una sola vez)

La API guarda una clave secreta para el equipo en **Secret Manager** de Google; nunca se sube a GitHub.
Desde la carpeta del repositorio:

```bash
firebase functions:secrets:set ADMIN_API_KEY
```

Escribe una clave larga (por ejemplo, 32 letras y números al azar) y guárdala en un lugar seguro.
Solo se usa cuando la API se vuelva privada (ver sección 7), pero Firebase la pide desde la primera publicación.

## 4. Publicar la API

Desde la carpeta del repositorio:

```bash
firebase deploy --only functions
```

- La primera vez pide **activar servicios de Google Cloud** (Cloud Functions, Cloud Build, Artifact Registry, Secret Manager): responde que sí. Puede tardar varios minutos.
- Al terminar muestra la URL de la función `api`.
- Abre `.../api/docs` en el navegador para ver el Swagger.

Si cambias el código, vuelve a correr `firebase deploy --only functions`.

## 5. Probar con Postman

1. En Postman: **Import** y elige `functions/docs/OrigenesBordados.postman_collection.json`.
2. Abre la colección **API de Orígenes Bordados**, pestaña **Variables**: `baseUrl` ya apunta a la API publicada.
3. Clic en **Run collection** (o ejecuta las carpetas en orden, de arriba hacia abajo):
   - **0. Cuenta de prueba:** crea un usuario de prueba en Firebase Auth y guarda su token (opcional mientras la API esté abierta).
   - **1 a 6:** CRUD de cada colección; cada petición guarda los ids que crea.
   - **7. Errores de ejemplo:** muestran el formato homologado de error.
   - **8. Limpieza:** borra todo lo que se creó.
4. Cada petición revisa sola el código HTTP y el formato de la respuesta.

También puedes importar `docs/openapi.yaml` en Postman para generar las peticiones desde el Swagger.

## 6. Formato de respuesta y errores

Todas las rutas responden igual:

```json
{ "success": true,  "data": { "id": "abc", "name": "Huipil de gala" }, "error": null, "meta": null }
{ "success": false, "data": null, "error": { "code": "VALIDATION_ERROR", "message": "Revisa los datos enviados.", "details": [ { "field": "price", "message": "El precio debe ser mayor que 0." } ] }, "meta": null }
```

Los listados traen `meta` con la paginación: `count`, `limit` y `nextCursor`. Para la siguiente página se envía `?cursor=<nextCursor>`.

| HTTP | Código | Cuándo |
|---|---|---|
| 200 / 201 | — | Todo bien / creado |
| 400 | `VALIDATION_ERROR` | Datos inválidos; `details` explica cada campo |
| 400 | `INVALID_JSON` | El cuerpo no es JSON válido |
| 401 | `UNAUTHENTICATED` | Falta el token o la clave, o no son válidos |
| 403 | `FORBIDDEN` | Sin permiso para esa operación |
| 404 | `NOT_FOUND` / `ROUTE_NOT_FOUND` | No existe el registro / la ruta |
| 405 | `METHOD_NOT_ALLOWED` | La ruta no acepta ese método |
| 409 | `CONFLICT` / `OUT_OF_STOCK` | Choca con los datos actuales / no hay existencias |
| 413 | `PAYLOAD_TOO_LARGE` | Cuerpo de más de 100 KB |
| 500 | `INTERNAL_ERROR` | Error del servidor (ver `firebase functions:log`) |

## 7. Volver privada la API

Hoy la API está **abierta** (`REQUIRE_AUTH=false` en `functions/.env`): cualquiera con la URL puede leer y modificar los datos.
Para cerrarla no hay que cambiar código:

1. En `functions/.env` cambia a `REQUIRE_AUTH=true`.
2. Publica de nuevo: `firebase deploy --only functions`.
3. En Postman, en cada petición activa los encabezados `Authorization` (token del cliente) o `x-api-key` (clave del equipo), y llena las variables `idToken` y `adminApiKey`.

Con la API privada:

| Colección | Consultar | Crear | Actualizar / Borrar |
|---|---|---|---|
| `artisans`, `products` | Pública | Equipo (`x-api-key`) | Equipo |
| `users` | Su dueño o el equipo (listar: solo equipo) | Cliente con sesión (su propio UID) o equipo | Su dueño o el equipo |
| `sales` | Su dueño o el equipo | Cliente con sesión (para sí mismo) o equipo | Equipo |
| `transactions` | Su dueño o el equipo | Equipo | Equipo |

## 8. Reglas de negocio

- **Piezas:** el `artisanId` debe existir.
- **Artesanos:** no se puede borrar uno que tenga piezas.
- **Ventas:**
  - Al crearlas se valida que el cliente y las piezas existan y estén activas. El precio y el total los calcula la API y las existencias se descuentan en una sola transacción.
  - Si no alcanzan las existencias, responde `409 OUT_OF_STOCK`.
  - Al cancelar se devuelven las existencias. Una venta cancelada ya no se modifica y una entregada no se puede cancelar.
  - Solo se borran ventas `pending` (devuelve existencias) o `cancelled`.
- **Transacciones:**
  - El reparto se calcula solo: 80 % para el artesano y 20 % para la plataforma.
  - El monto no puede ser mayor que el total de la venta, y no se aceptan pagos de ventas canceladas.
  - Al aprobarse, la venta pendiente pasa a `paid`.

## 9. Probar en tu computadora sin publicar (opcional)

Requiere **Java 11 o superior** para el emulador de Firestore (en Mac se instala desde <https://adoptium.net>).

1. Crea el archivo `functions/.secret.local` con una línea: `ADMIN_API_KEY=clave-local`. No se sube a GitHub.
2. Desde la carpeta `functions`:
   ```bash
   npm run serve
   ```
3. En Postman cambia `baseUrl` a `http://127.0.0.1:5001/origenes-bordados-f3013/us-central1/api`.

Los datos del emulador son de prueba y se borran al cerrarlo.

## 10. Comandos útiles

| Comando (en `functions`) | Qué hace |
|---|---|
| `npm test` | Compila y corre las pruebas automáticas |
| `npm run docs` | Vuelve a generar `docs/openapi.yaml`, `docs/openapi.json` y la colección de Postman |
| `npm run serve` | Levanta la API en el emulador local |
| `npm run deploy` | Publica la API |
| `npm run logs` | Muestra los logs de la API publicada |

## 11. Estructura

```
functions/
├── src/
│   ├── index.ts              Entrada de Cloud Functions (función "api")
│   ├── app.ts                Rutas y manejo homologado de errores
│   ├── schemas.ts            Campos de cada colección (validación y Swagger salen de aquí)
│   ├── lib/                  Respuestas, validación y seguridad
│   ├── routes/               CRUD de cada colección y reglas de negocio
│   ├── store/                Acceso a Firestore (y base en memoria para pruebas)
│   ├── docs/                 Generadores de Swagger y Postman
│   └── scripts/exportDocs.ts Exporta la documentación a docs/
├── test/api.test.ts          Pruebas automáticas
└── docs/                     Swagger (openapi.yaml/json) y colección de Postman
```

## Problemas comunes

- **"Your project must be on the Blaze plan":** el proyecto debe estar en el plan Blaze (pago por uso).
- **Pide el valor de `ADMIN_API_KEY` al publicar:** falta el paso 3; escríbelo ahí mismo.
- **`firebase` no se reconoce como comando (`command not found`):** cierra y vuelve a abrir Terminal o PowerShell después de instalar `firebase-tools`.
- **Mac: `EACCES` o `permission denied` al instalar `firebase-tools`:** usa `sudo npm install -g firebase-tools`.
- **Mac: `npm install` falla con `EACCES` y "Your cache folder contains root-owned files":** pasa después de instalar algo con `sudo`. Corrígelo con `sudo chown -R $(id -u):$(id -g) ~/.npm`, borra `functions/node_modules` y vuelve a correr `npm install` (sin `sudo`).
- **Al publicar sale "Container Healthcheck failed":** la API no pudo arrancar en la nube. Revisa el detalle con `firebase functions:log` y no agregues carpetas como `docs` o `test` a `ignore` en `firebase.json`: Firebase aplica esas reglas en cualquier nivel y quitaría código que la API necesita.
- **Windows: PowerShell no deja ejecutar scripts (`npm` o `firebase`):** ejecuta una vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` y responde `S`.
- **Error 500 en Postman:** revisa el detalle con `firebase functions:log`.
