/**
 * CRUD genérico: GET (lista), GET /{id}, POST, PUT /{id} (actualiza solo lo enviado) y DELETE /{id}.
 * Cada colección le pasa sus campos, filtros, reglas de acceso y validaciones extra.
 */
import { Router } from "express";
import { Caller, callerOf } from "../lib/auth";
import { Errors, sendData } from "../lib/http";
import { Schema, validateBody } from "../lib/validation";
import { Doc, Store } from "../store/store";
import { FilterSpec, idParam, methodNotAllowed, parseListQuery } from "./common";

export interface ResourceRules {
  collection: string;
  /** Para mensajes, por ejemplo "El artesano". */
  label: string;
  createSchema: Schema;
  updateSchema: Schema;
  filters: FilterSpec[];
  access: {
    list: (caller: Caller) => void;
    get: (caller: Caller, doc: Doc) => void;
    create: (caller: Caller) => void;
    update: (caller: Caller, doc: Doc) => void;
    delete: (caller: Caller, doc: Doc) => void;
  };
  /** Decide el id del nuevo documento (por ejemplo, el UID del usuario). */
  createId?: (data: Record<string, unknown>, caller: Caller) => string | undefined;
  /** Validaciones contra otros datos antes de guardar (por ejemplo, que el artesano exista). */
  beforeSave?: (data: Record<string, unknown>, store: Store) => Promise<void>;
  beforeDelete?: (doc: Doc, store: Store) => Promise<void>;
}

export function resourceRouter(rules: ResourceRules, store: Store, now: () => Date): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    rules.access.list(callerOf(res));
    const options = parseListQuery(req, rules.filters);
    const result = await store.list(rules.collection, options);
    sendData(res, result.items, 200, {
      count: result.items.length,
      limit: options.limit,
      nextCursor: result.nextCursor,
    });
  });

  router.post("/", async (req, res) => {
    const caller = callerOf(res);
    rules.access.create(caller);
    const data = validateBody(rules.createSchema, req.body, { partial: false });
    const id = rules.createId ? rules.createId(data, caller) : undefined;
    delete data.id;
    if (rules.beforeSave) await rules.beforeSave(data, store);
    const timestamp = now();
    const created = await store.create(rules.collection, { ...data, createdAt: timestamp, updatedAt: timestamp }, id);
    sendData(res, created, 201);
  });

  router.all("/", methodNotAllowed(["GET", "POST"]));

  router.get("/:id", async (req, res) => {
    const doc = await findOrFail(store, rules, idParam(req));
    rules.access.get(callerOf(res), doc);
    sendData(res, doc);
  });

  router.put("/:id", async (req, res) => {
    const id = idParam(req);
    const doc = await findOrFail(store, rules, id);
    rules.access.update(callerOf(res), doc);
    const data = validateBody(rules.updateSchema, req.body, { partial: true });
    if (rules.beforeSave) await rules.beforeSave(data, store);
    const updated = await store.update(rules.collection, id, { ...data, updatedAt: now() });
    if (!updated) throw Errors.notFound(rules.label);
    sendData(res, updated);
  });

  router.delete("/:id", async (req, res) => {
    const id = idParam(req);
    const doc = await findOrFail(store, rules, id);
    rules.access.delete(callerOf(res), doc);
    if (rules.beforeDelete) await rules.beforeDelete(doc, store);
    await store.delete(rules.collection, id);
    sendData(res, { id, deleted: true });
  });

  router.all("/:id", methodNotAllowed(["GET", "PUT", "DELETE"]));

  return router;
}

async function findOrFail(store: Store, rules: ResourceRules, id: string): Promise<Doc> {
  const doc = await store.get(rules.collection, id);
  if (!doc) throw Errors.notFound(rules.label);
  return doc;
}
