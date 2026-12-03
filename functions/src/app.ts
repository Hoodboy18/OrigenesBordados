/**
 * Arma la API con Express: rutas por colección, documentación y manejo homologado de errores.
 * No depende de Firebase directamente: recibe la base de datos y la verificación de tokens,
 * así se puede probar con una base en memoria.
 */
import express, { NextFunction, Request, Response } from "express";
import { API_VERSION, buildOpenApi, SWAGGER_HTML } from "./docs/openapi";
import { RESOURCES } from "./docs/resources";
import { AuthDeps, identify } from "./lib/auth";
import { ApiError, sendData, sendError } from "./lib/http";
import { artisansRules, productsRules, usersRules } from "./routes/catalog";
import { methodNotAllowed } from "./routes/common";
import { resourceRouter } from "./routes/resource";
import { salesRouter } from "./routes/sales";
import { transactionsRouter } from "./routes/transactions";
import { Store } from "./store/store";

export interface AppDeps extends AuthDeps {
  store: Store;
  /** Reloj inyectable (las pruebas usan uno fijo). */
  now?: () => Date;
  /** Dónde registrar errores inesperados. */
  logError?: (message: string, error: unknown) => void;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  const now = deps.now ?? (() => new Date());
  const logError = deps.logError ?? ((message, error) => console.error(message, error));
  const openApi = buildOpenApi();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));
  app.use(identify(deps));

  app.get("/", (_req, res) => {
    sendData(res, {
      name: "API de Orígenes Bordados",
      version: API_VERSION,
      requireAuth: deps.requireAuth(),
      docs: "/docs",
      resources: RESOURCES.map((r) => r.path),
    });
  });
  app.all("/", methodNotAllowed(["GET"]));

  app.get("/openapi.json", (_req, res) => {
    res.json(openApi);
  });
  app.get("/docs", (_req, res) => {
    res.type("html").send(SWAGGER_HTML);
  });

  app.use("/users", resourceRouter(usersRules, deps.store, now));
  app.use("/artisans", resourceRouter(artisansRules, deps.store, now));
  app.use("/products", resourceRouter(productsRules, deps.store, now));
  app.use("/sales", salesRouter(deps.store, now));
  app.use("/transactions", transactionsRouter(deps.store, now));

  app.use((req: Request) => {
    throw new ApiError("ROUTE_NOT_FOUND", `La ruta ${req.method} ${req.path} no existe. Consulta /docs.`);
  });

  // Manejo homologado de errores: todo error termina con el mismo formato.
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) {
      sendError(res, error);
      return;
    }
    const type = (error as { type?: string }).type;
    if (type === "entity.parse.failed") {
      sendError(res, new ApiError("INVALID_JSON", "El cuerpo no es un JSON válido. Revisa comas, comillas y llaves."));
      return;
    }
    if (type === "entity.too.large") {
      sendError(res, new ApiError("PAYLOAD_TOO_LARGE", "El cuerpo de la petición supera los 100 KB."));
      return;
    }
    logError(`Error inesperado en ${req.method} ${req.path}`, error);
    sendError(res, new ApiError("INTERNAL_ERROR", "Ocurrió un error inesperado. Inténtalo de nuevo más tarde."));
  });

  return app;
}
