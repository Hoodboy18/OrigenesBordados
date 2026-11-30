/**
 * Reglas de users, artisans y products sobre el CRUD genérico.
 */
import { Access } from "../lib/auth";
import { Errors } from "../lib/http";
import {
  artisanSchema, BADGES, CATEGORIES, MEXICAN_STATES, productSchema, userCreateSchema, userUpdateSchema,
} from "../schemas";
import { ResourceRules } from "./resource";

export const usersRules: ResourceRules = {
  collection: "users",
  label: "El usuario",
  createSchema: userCreateSchema,
  updateSchema: userUpdateSchema,
  filters: [{ name: "email", type: "string", description: "Busca por correo exacto." }],
  access: {
    list: Access.admin,
    get: (caller, doc) => Access.ownerOrAdmin(caller, doc.id),
    create: Access.signedIn,
    update: (caller, doc) => Access.ownerOrAdmin(caller, doc.id),
    delete: (caller, doc) => Access.ownerOrAdmin(caller, doc.id),
  },
  createId: (data, caller) => {
    // Con seguridad activa, un cliente solo puede crear su propio perfil (id = su UID).
    if (caller.enforce && !caller.isAdmin && caller.uid) {
      if (data.id !== undefined && data.id !== caller.uid) throw Errors.forbidden();
      return caller.uid;
    }
    return data.id as string | undefined;
  },
};

export const artisansRules: ResourceRules = {
  collection: "artisans",
  label: "El artesano",
  createSchema: artisanSchema,
  updateSchema: artisanSchema,
  filters: [{ name: "state", type: "string", enum: MEXICAN_STATES, description: "Filtra por estado." }],
  access: {
    list: () => undefined,
    get: () => undefined,
    create: Access.admin,
    update: (caller) => Access.admin(caller),
    delete: (caller) => Access.admin(caller),
  },
  beforeDelete: async (doc, store) => {
    const products = await store.list("products", { filters: { artisanId: doc.id }, limit: 1 });
    if (products.items.length > 0) {
      throw Errors.conflict("No se puede borrar: el artesano tiene piezas registradas. Bórralas o cámbialas de artesano primero.");
    }
  },
};

export const productsRules: ResourceRules = {
  collection: "products",
  label: "La pieza",
  createSchema: productSchema,
  updateSchema: productSchema,
  filters: [
    { name: "category", type: "string", enum: Object.keys(CATEGORIES), description: "Filtra por categoría." },
    { name: "artisanId", type: "string", description: "Piezas de un artesano." },
    { name: "state", type: "string", enum: MEXICAN_STATES, description: "Filtra por estado de origen." },
    { name: "badge", type: "string", enum: BADGES, description: "Filtra por insignia." },
    { name: "isActive", type: "boolean", description: "`true` solo las activas, `false` solo las inactivas." },
  ],
  access: {
    list: () => undefined,
    get: () => undefined,
    create: Access.admin,
    update: (caller) => Access.admin(caller),
    delete: (caller) => Access.admin(caller),
  },
  beforeSave: async (data, store) => {
    if (typeof data.artisanId === "string" && !(await store.get("artisans", data.artisanId))) {
      throw Errors.field("artisanId", "El artesano no existe. Crea primero el artesano en /artisans.");
    }
  },
};
