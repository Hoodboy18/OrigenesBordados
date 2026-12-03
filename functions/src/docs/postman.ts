/**
 * Genera la colección de Postman (formato v2.1) con todas las peticiones en orden de prueba:
 * cuenta de prueba → catálogo → cliente → venta → pago → errores de ejemplo → limpieza.
 * Cada petición guarda los ids que crea y revisa el código HTTP y el formato homologado.
 */
import { exampleFor, Schema } from "../lib/validation";
import { PRODUCTION_URL } from "./openapi";
import { RESOURCES, ResourceDoc } from "./resources";

type Json = Record<string, unknown>;

const PLACEHOLDERS: Record<string, string> = {
  ARTISAN_ID: "{{artisanId}}",
  PRODUCT_ID: "{{productId}}",
  SALE_ID: "{{saleId}}",
  USER_ID: "{{userId}}",
  TRANSACTION_ID: "{{transactionId}}",
};

function body(value: unknown): Json {
  let raw = JSON.stringify(value, null, 2);
  for (const [token, variable] of Object.entries(PLACEHOLDERS)) raw = raw.split(`"${token}"`).join(`"${variable}"`);
  return { mode: "raw", raw, options: { raw: { language: "json" } } };
}

function apiUrl(path: string, query: Array<[string, string]> = []): Json {
  const segments = path.split("/").filter(Boolean);
  return {
    raw: `{{baseUrl}}${path}${query.length ? "?" + query.map(([k, v]) => `${k}=${v}`).join("&") : ""}`,
    host: ["{{baseUrl}}"],
    path: segments,
    ...(query.length ? { query: query.map(([key, value]) => ({ key, value })) } : {}),
  };
}

/** Encabezados de seguridad, desactivados mientras REQUIRE_AUTH sea false (actívalos cuando se vuelva privada). */
const securityHeaders = [
  { key: "Authorization", value: "Bearer {{idToken}}", disabled: true, description: "Token del cliente (actívalo con REQUIRE_AUTH=true)." },
  { key: "x-api-key", value: "{{adminApiKey}}", disabled: true, description: "Clave del equipo (actívala con REQUIRE_AUTH=true)." },
];

function apiRequest(options: {
  name: string;
  method: string;
  path: string;
  query?: Array<[string, string]>;
  json?: unknown;
  expect: number;
  saveId?: string;
  description?: string;
  extraTests?: string[];
}): Json {
  const tests = [
    `pm.test("Responde ${options.expect}", function () { pm.response.to.have.status(${options.expect}); });`,
    ...(options.saveId
      ? [`if (pm.response.code === ${options.expect}) { pm.collectionVariables.set("${options.saveId}", pm.response.json().data.id); }`]
      : []),
    ...(options.extraTests ?? []),
  ];
  return {
    name: options.name,
    event: [{ listen: "test", script: { type: "text/javascript", exec: tests } }],
    request: {
      method: options.method,
      header: [
        ...(options.json !== undefined ? [{ key: "Content-Type", value: "application/json" }] : []),
        ...securityHeaders,
      ],
      ...(options.json !== undefined ? { body: body(options.json) } : {}),
      url: apiUrl(options.path, options.query),
      ...(options.description ? { description: options.description } : {}),
    },
  };
}

function firstFields(schema: Schema, count: number): Json {
  return Object.fromEntries(Object.entries(exampleFor(schema)).slice(0, count));
}

function crudFolder(resource: ResourceDoc, overrides: { create?: unknown; update?: unknown; listQuery?: Array<[string, string]> } = {}): Json {
  const idVar = `{{${resource.idVariable}}}`;
  const createBody = overrides.create ?? exampleFor(resource.createSchema);
  return {
    name: resource.tag,
    description: resource.description,
    item: [
      apiRequest({
        name: `Crear ${resource.singular}`, method: "POST", path: resource.path, json: createBody, expect: 201,
        saveId: resource.idVariable, description: resource.notes.create,
      }),
      apiRequest({ name: `Listar ${resource.plural}`, method: "GET", path: resource.path, query: overrides.listQuery, expect: 200,
        extraTests: ["pm.test(\"Trae paginación\", function () { pm.expect(pm.response.json().meta).to.have.property(\"nextCursor\"); });"] }),
      apiRequest({ name: `Consultar ${resource.singular}`, method: "GET", path: `${resource.path}/${idVar}`, expect: 200 }),
      apiRequest({
        name: `Actualizar ${resource.singular}`, method: "PUT", path: `${resource.path}/${idVar}`,
        json: overrides.update ?? firstFields(resource.updateSchema, 2), expect: 200, description: resource.notes.update,
      }),
    ],
  };
}

export function buildPostmanCollection(firebaseApiKey: string): Json {
  const byPath = Object.fromEntries(RESOURCES.map((r) => [r.path, r]));
  const identityUrl = (action: string): Json => ({
    raw: `https://identitytoolkit.googleapis.com/v1/accounts:${action}?key={{firebaseApiKey}}`,
    protocol: "https",
    host: ["identitytoolkit", "googleapis", "com"],
    path: ["v1", `accounts:${action}`],
    query: [{ key: "key", value: "{{firebaseApiKey}}" }],
  });
  const saveToken = [
    "const data = pm.response.json();",
    "pm.test(\"Firebase devolvió un token\", function () { pm.expect(data.idToken).to.be.a(\"string\"); });",
    "pm.collectionVariables.set(\"idToken\", data.idToken);",
    "pm.collectionVariables.set(\"userId\", data.localId);",
  ];
  const authBody = { mode: "raw", raw: JSON.stringify({ email: "{{testEmail}}", password: "{{testPassword}}", returnSecureToken: true }, null, 2), options: { raw: { language: "json" } } };

  return {
    info: {
      name: "API de Orígenes Bordados",
      description: [
        "Pruebas de la API de Orígenes Bordados (Cloud Functions + Firestore).",
        "",
        "Orden recomendado: ejecuta las carpetas de arriba hacia abajo (o usa Run collection).",
        "Cada petición guarda los ids que crea en las variables de la colección.",
        "",
        "Variables:",
        "- baseUrl: URL de la API (producción o emulador).",
        "- userId: UID del cliente de prueba. La carpeta 0 lo llena con el usuario de Firebase Auth.",
        "- idToken y adminApiKey: solo hacen falta cuando REQUIRE_AUTH=true (activa los encabezados en cada petición).",
      ].join("\n"),
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    event: [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: [
            "// Todas las respuestas de la API deben tener el mismo formato.",
            "if (pm.request.url.toString().indexOf(\"identitytoolkit\") === -1 && (pm.response.headers.get(\"Content-Type\") || \"\").indexOf(\"json\") !== -1 && !pm.request.url.toString().endsWith(\"openapi.json\")) {",
            "  pm.test(\"Formato homologado: success, data, error, meta\", function () {",
            "    pm.expect(pm.response.json()).to.have.all.keys(\"success\", \"data\", \"error\", \"meta\");",
            "  });",
            "}",
          ],
        },
      },
    ],
    variable: [
      { key: "baseUrl", value: PRODUCTION_URL },
      { key: "firebaseApiKey", value: firebaseApiKey },
      { key: "testEmail", value: "prueba.postman@origenesbordados.mx" },
      { key: "testPassword", value: "Prueba12345" },
      { key: "idToken", value: "" },
      { key: "adminApiKey", value: "" },
      { key: "userId", value: "cliente-postman-1" },
      { key: "artisanId", value: "" },
      { key: "productId", value: "" },
      { key: "saleId", value: "" },
      { key: "transactionId", value: "" },
    ],
    item: [
      {
        name: "0. Cuenta de prueba (Firebase Auth)",
        description: "Opcional mientras la API esté abierta. Crea o inicia sesión con un usuario de prueba y guarda su token (idToken) y su UID (userId).",
        item: [
          {
            name: "Crear cuenta de prueba",
            event: [{ listen: "test", script: { type: "text/javascript", exec: saveToken } }],
            request: { method: "POST", header: [{ key: "Content-Type", value: "application/json" }], body: authBody, url: identityUrl("signUp"),
              description: "Si responde EMAIL_EXISTS, usa \"Iniciar sesión\"." },
          },
          {
            name: "Iniciar sesión",
            event: [{ listen: "test", script: { type: "text/javascript", exec: saveToken } }],
            request: { method: "POST", header: [{ key: "Content-Type", value: "application/json" }], body: authBody, url: identityUrl("signInWithPassword") },
          },
        ],
      },
      {
        name: "1. General",
        item: [
          apiRequest({ name: "Estado de la API", method: "GET", path: "/", expect: 200 }),
          {
            name: "Documento OpenAPI",
            event: [{ listen: "test", script: { type: "text/javascript", exec: ["pm.test(\"Responde 200\", function () { pm.response.to.have.status(200); });"] } }],
            request: { method: "GET", header: [], url: apiUrl("/openapi.json") },
          },
        ],
      },
      crudFolder(byPath["/artisans"], { listQuery: [["state", "Chiapas"]] }),
      crudFolder(byPath["/products"], { listQuery: [["category", "huipiles-blusas"], ["isActive", "true"]] }),
      crudFolder(byPath["/users"], {
        create: { ...exampleFor(byPath["/users"].createSchema), id: "USER_ID", email: "{{testEmail}}" },
        update: { phone: "5587654321" },
      }),
      crudFolder(byPath["/sales"], { listQuery: [["userId", "{{userId}}"]], update: { notes: "Entregar por la tarde" } }),
      crudFolder(byPath["/transactions"], {
        create: { ...exampleFor(byPath["/transactions"].createSchema), status: "approved" },
        listQuery: [["saleId", "{{saleId}}"]],
        update: { reference: "AUT-112233" },
      }),
      {
        name: "7. Errores de ejemplo",
        description: "Muestran el formato homologado de error.",
        item: [
          apiRequest({
            name: "400 VALIDATION_ERROR (precio negativo)", method: "POST", path: "/products",
            json: { name: "Rebozo", category: "zapatos", price: -5, stock: 1, artisanId: "{{artisanId}}" }, expect: 400,
            extraTests: ["pm.test(\"Explica cada campo\", function () { pm.expect(pm.response.json().error.details).to.be.an(\"array\").that.is.not.empty; });"],
          }),
          apiRequest({ name: "404 NOT_FOUND", method: "GET", path: "/artisans/no-existe", expect: 404 }),
          apiRequest({ name: "404 ROUTE_NOT_FOUND", method: "GET", path: "/clientes", expect: 404 }),
          apiRequest({ name: "405 METHOD_NOT_ALLOWED", method: "PATCH", path: "/products", json: {}, expect: 405 }),
          apiRequest({
            name: "409 OUT_OF_STOCK (pide 100 piezas)", method: "POST", path: "/sales",
            json: { ...exampleFor(byPath["/sales"].createSchema), items: [{ productId: "PRODUCT_ID", quantity: 100 }] }, expect: 409,
          }),
          apiRequest({ name: "409 CONFLICT (borrar artesano con piezas)", method: "DELETE", path: "/artisans/{{artisanId}}", expect: 409 }),
        ],
      },
      {
        name: "8. Limpieza (borra lo creado)",
        description: "Ejecútala al final para dejar la base como estaba.",
        item: [
          apiRequest({ name: "Borrar transacción", method: "DELETE", path: "/transactions/{{transactionId}}", expect: 200 }),
          apiRequest({ name: "Cancelar venta (devuelve existencias)", method: "PUT", path: "/sales/{{saleId}}", json: { status: "cancelled" }, expect: 200 }),
          apiRequest({ name: "Borrar venta", method: "DELETE", path: "/sales/{{saleId}}", expect: 200 }),
          apiRequest({ name: "Borrar pieza", method: "DELETE", path: "/products/{{productId}}", expect: 200 }),
          apiRequest({ name: "Borrar artesano", method: "DELETE", path: "/artisans/{{artisanId}}", expect: 200 }),
          apiRequest({ name: "Borrar perfil", method: "DELETE", path: "/users/{{userId}}", expect: 200 }),
        ],
      },
    ],
  };
}
