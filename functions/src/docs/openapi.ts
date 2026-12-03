/**
 * Genera la documentación OpenAPI 3.0 (Swagger) a partir de los mismos campos que valida la API.
 */
import { ERROR_CATALOG, ErrorCode } from "../lib/http";
import { exampleFor, FieldSpec, Schema } from "../lib/validation";
import { DEFAULT_LIMIT, MAX_LIMIT } from "../routes/common";
import { Operation, RESOURCES, ResourceDoc } from "./resources";

export const API_VERSION = "1.0.0";
export const PROJECT_ID = "origenes-bordados-f3013";
export const REGION = "us-central1";
export const PRODUCTION_URL = `https://${REGION}-${PROJECT_ID}.cloudfunctions.net/api`;
export const EMULATOR_URL = `http://127.0.0.1:5001/${PROJECT_ID}/${REGION}/api`;

type Json = Record<string, unknown>;

export function fieldToOpenApi(spec: FieldSpec): Json {
  const out: Json = { description: spec.description };
  switch (spec.type) {
  case "string":
    out.type = "string";
    if (spec.minLength !== undefined) out.minLength = spec.minLength;
    if (spec.maxLength !== undefined) out.maxLength = spec.maxLength;
    if (spec.pattern) out.pattern = spec.pattern.source;
    if (spec.format === "email") out.format = "email";
    if (spec.format === "uri") out.format = "uri";
    if (spec.enum) out.enum = [...spec.enum];
    break;
  case "number":
  case "integer":
    out.type = spec.type;
    if (spec.exclusiveMinimum !== undefined) {
      out.minimum = spec.exclusiveMinimum;
      out.exclusiveMinimum = true;
    } else if (spec.minimum !== undefined) {
      out.minimum = spec.minimum;
    }
    if (spec.maximum !== undefined) out.maximum = spec.maximum;
    break;
  case "boolean":
    out.type = "boolean";
    break;
  case "array":
    out.type = "array";
    if (spec.items) out.items = fieldToOpenApi(spec.items);
    if (spec.minItems !== undefined) out.minItems = spec.minItems;
    if (spec.maxItems !== undefined) out.maxItems = spec.maxItems;
    break;
  case "object":
    Object.assign(out, schemaToOpenApi(spec.properties ?? {}));
    break;
  }
  if (spec.nullable) out.nullable = true;
  if (spec.default !== undefined) out.default = spec.default;
  if (spec.example !== undefined) out.example = spec.example;
  return out;
}

export function schemaToOpenApi(schema: Schema, options: { requireAll?: boolean } = {}): Json {
  const properties: Json = {};
  const required: string[] = [];
  for (const [key, spec] of Object.entries(schema)) {
    properties[key] = fieldToOpenApi(spec);
    if (spec.required || options.requireAll) required.push(key);
  }
  return { type: "object", properties, ...(required.length > 0 ? { required } : {}), additionalProperties: false };
}

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });

function successEnvelope(data: Json, withMeta: boolean): Json {
  return {
    type: "object",
    required: ["success", "data", "error", "meta"],
    properties: {
      success: { type: "boolean", example: true },
      data,
      error: { type: "object", nullable: true, example: null },
      meta: withMeta ? ref("Meta") : { type: "object", nullable: true, example: null },
    },
  };
}

function errorResponse(code: ErrorCode, example?: Json): Json {
  return {
    description: `${code}: ${ERROR_CATALOG[code].description}`,
    content: {
      "application/json": {
        schema: ref("ErrorResponse"),
        example: example ?? {
          success: false,
          data: null,
          error: { code, message: ERROR_CATALOG[code].description },
          meta: null,
        },
      },
    },
  };
}

function errorsFor(codes: ErrorCode[]): Json {
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of codes) {
    const status = ERROR_CATALOG[code].status;
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  const out: Json = {};
  for (const [status, list] of byStatus) {
    const response = errorResponse(list[0]);
    response.description = list.map((c) => `${c}: ${ERROR_CATALOG[c].description}`).join(" | ");
    out[String(status)] = response;
  }
  return out;
}

const COMMON_ERRORS: ErrorCode[] = ["UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR"];

function operation(resource: ResourceDoc, op: Operation): Json {
  const s = resource.schemaName;
  const id = { name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[A-Za-z0-9_-]{1,128}$" }, description: `Id del ${resource.singular}.` };
  const descriptionParts = [`**Acceso (con seguridad activa):** ${resource.access[op]}`];
  if (resource.notes[op]) descriptionParts.push(resource.notes[op] as string);
  const description = descriptionParts.join("\n\n");
  const extra = resource.extraErrors[op] ?? [];
  const security = [{}, { bearerAuth: [] }, { apiKeyAuth: [] }];

  switch (op) {
  case "list":
    return {
      tags: [resource.tag],
      summary: `Lista ${resource.plural}`,
      description,
      operationId: `list${s}s`,
      security,
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT }, description: "Resultados por página." },
        { name: "cursor", in: "query", schema: { type: "string" }, description: "Valor de `meta.nextCursor` de la página anterior." },
        ...resource.filters.map((f) => ({
          name: f.name, in: "query", description: f.description,
          schema: f.type === "boolean" ? { type: "boolean" } : { type: "string", ...(f.enum ? { enum: [...f.enum] } : {}) },
        })),
      ],
      responses: {
        200: { description: "Lista paginada.", content: { "application/json": { schema: successEnvelope({ type: "array", items: ref(s) }, true) } } },
        ...errorsFor(["VALIDATION_ERROR", ...COMMON_ERRORS, ...extra]),
      },
    };
  case "get":
    return {
      tags: [resource.tag],
      summary: `Consulta un ${resource.singular}`,
      description,
      operationId: `get${s}`,
      security,
      parameters: [id],
      responses: {
        200: { description: "Encontrado.", content: { "application/json": { schema: successEnvelope(ref(s), false) } } },
        ...errorsFor(["VALIDATION_ERROR", "NOT_FOUND", ...COMMON_ERRORS, ...extra]),
      },
    };
  case "create":
    return {
      tags: [resource.tag],
      summary: `Crea un ${resource.singular}`,
      description,
      operationId: `create${s}`,
      security,
      requestBody: {
        required: true,
        content: { "application/json": { schema: ref(`${s}Create`), example: exampleFor(resource.createSchema) } },
      },
      responses: {
        201: { description: "Creado.", content: { "application/json": { schema: successEnvelope(ref(s), false) } } },
        ...errorsFor(["VALIDATION_ERROR", "INVALID_JSON", ...COMMON_ERRORS, ...extra]),
      },
    };
  case "update":
    return {
      tags: [resource.tag],
      summary: `Actualiza un ${resource.singular}`,
      description: description + "\n\nSolo se modifican los campos enviados.",
      operationId: `update${s}`,
      security,
      parameters: [id],
      requestBody: {
        required: true,
        content: { "application/json": { schema: ref(`${s}Update`), example: exampleFor(pickFirst(resource.updateSchema)) } },
      },
      responses: {
        200: { description: "Actualizado.", content: { "application/json": { schema: successEnvelope(ref(s), false) } } },
        ...errorsFor(["VALIDATION_ERROR", "INVALID_JSON", "NOT_FOUND", ...COMMON_ERRORS, ...extra]),
      },
    };
  case "delete":
    return {
      tags: [resource.tag],
      summary: `Borra un ${resource.singular}`,
      description,
      operationId: `delete${s}`,
      security,
      parameters: [id],
      responses: {
        200: {
          description: "Borrado.",
          content: {
            "application/json": {
              schema: successEnvelope({
                type: "object",
                properties: { id: { type: "string" }, deleted: { type: "boolean", example: true } },
              }, false),
            },
          },
        },
        ...errorsFor(["VALIDATION_ERROR", "NOT_FOUND", ...COMMON_ERRORS, ...extra]),
      },
    };
  }
}

/** Ejemplo de actualización con solo los dos primeros campos. */
function pickFirst(schema: Schema): Schema {
  return Object.fromEntries(Object.entries(schema).slice(0, 2));
}

export function buildOpenApi(): Json {
  const paths: Json = {
    "/": {
      get: {
        tags: ["General"],
        summary: "Estado de la API",
        description: "Confirma que la API responde y muestra la lista de recursos.",
        operationId: "health",
        responses: {
          200: {
            description: "La API está funcionando.",
            content: {
              "application/json": {
                schema: successEnvelope({ type: "object" }, false),
                example: { success: true, data: { name: "API de Orígenes Bordados", version: API_VERSION }, error: null, meta: null },
              },
            },
          },
        },
      },
    },
  };
  const schemas: Json = {
    Meta: {
      type: "object",
      description: "Paginación de los listados.",
      properties: {
        count: { type: "integer", description: "Resultados en esta página.", example: 20 },
        limit: { type: "integer", description: "Límite usado.", example: 20 },
        nextCursor: { type: "string", nullable: true, description: "Envíalo como `cursor` para la siguiente página; `null` si ya no hay más.", example: null },
      },
    },
    ErrorResponse: {
      type: "object",
      required: ["success", "data", "error", "meta"],
      properties: {
        success: { type: "boolean", example: false },
        data: { type: "object", nullable: true, example: null },
        error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { type: "string", enum: Object.keys(ERROR_CATALOG), example: "VALIDATION_ERROR" },
            message: { type: "string", example: "Revisa los datos enviados." },
            details: {
              type: "array",
              description: "Solo en errores de validación: un renglón por campo.",
              items: {
                type: "object",
                properties: {
                  field: { type: "string", example: "price" },
                  message: { type: "string", example: "El precio debe ser mayor que 0." },
                },
              },
            },
          },
        },
        meta: { type: "object", nullable: true, example: null },
      },
    },
  };

  for (const resource of RESOURCES) {
    const s = resource.schemaName;
    schemas[s] = { ...schemaToOpenApi(resource.responseSchema), additionalProperties: true, required: undefined };
    schemas[`${s}Create`] = schemaToOpenApi(resource.createSchema);
    schemas[`${s}Update`] = { ...schemaToOpenApi(resource.updateSchema), required: undefined, minProperties: 1 };
    paths[resource.path] = { get: operation(resource, "list"), post: operation(resource, "create") };
    paths[`${resource.path}/{id}`] = {
      get: operation(resource, "get"),
      put: operation(resource, "update"),
      delete: operation(resource, "delete"),
    };
  }

  const errorTable = Object.entries(ERROR_CATALOG)
    .map(([code, info]) => `| ${info.status} | \`${code}\` | ${info.description} |`)
    .join("\n");

  return JSON.parse(JSON.stringify({
    openapi: "3.0.3",
    info: {
      title: "API de Orígenes Bordados",
      version: API_VERSION,
      description: [
        "API REST sobre Cloud Functions de Firebase para administrar las colecciones de Firestore:",
        "usuarios, artesanos, piezas, ventas y transacciones.",
        "",
        "## Formato de respuesta (igual en todas las rutas)",
        "```json",
        "{ \"success\": true,  \"data\": { }, \"error\": null, \"meta\": null }",
        "{ \"success\": false, \"data\": null, \"error\": { \"code\": \"VALIDATION_ERROR\", \"message\": \"...\", \"details\": [ ] }, \"meta\": null }",
        "```",
        "",
        "## Códigos de error",
        "| HTTP | Código | Significado |",
        "|---|---|---|",
        errorTable,
        "",
        "## Seguridad",
        "Mientras `REQUIRE_AUTH` sea `false` la API está abierta y no se piden credenciales.",
        "Con `REQUIRE_AUTH=true` se aplica el acceso descrito en cada ruta:",
        "- **Clientes:** `Authorization: Bearer <ID token de Firebase Auth>`.",
        "- **Equipo:** `x-api-key: <clave de administrador>`.",
      ].join("\n"),
    },
    servers: [
      { url: PRODUCTION_URL, description: "Producción (Cloud Functions)" },
      { url: EMULATOR_URL, description: "Emulador local de Firebase" },
    ],
    tags: [
      { name: "General", description: "Estado de la API." },
      ...RESOURCES.map((r) => ({ name: r.tag, description: r.description })),
    ],
    paths,
    components: {
      schemas,
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "ID token de Firebase Auth del cliente." },
        apiKeyAuth: { type: "apiKey", in: "header", name: "x-api-key", description: "Clave de administrador del equipo." },
      },
    },
  }));
}

/** Página de Swagger UI (se carga desde un CDN y lee /openapi.json de esta misma API). */
export const SWAGGER_HTML = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>API de Orígenes Bordados</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.35.0/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.35.0/swagger-ui-bundle.js"></script>
  <script>
    var base = window.location.href.split("?")[0].replace(/\\/docs\\/?$/, "/");
    window.ui = SwaggerUIBundle({ url: base + "openapi.json", dom_id: "#swagger-ui" });
  </script>
</body>
</html>`;
