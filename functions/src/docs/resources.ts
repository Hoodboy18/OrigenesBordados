/**
 * Descripción de cada recurso para la documentación (Swagger y Postman).
 * Usa los mismos campos y filtros que las rutas, así la documentación no se desfasa del código.
 */
import { ErrorCode } from "../lib/http";
import { Schema } from "../lib/validation";
import { artisansRules, productsRules, usersRules } from "../routes/catalog";
import { FilterSpec } from "../routes/common";
import { saleFilters } from "../routes/sales";
import { transactionFilters } from "../routes/transactions";
import {
  artisanSchema, productSchema, responseExtras, saleCreateSchema, saleItemResponseSpec, saleUpdateSchema,
  transactionCreateSchema, transactionUpdateSchema, userUpdateSchema, userCreateSchema,
} from "../schemas";

export type Operation = "list" | "get" | "create" | "update" | "delete";

export interface ResourceDoc {
  path: string;
  tag: string;
  /** Nombre del esquema en Swagger, por ejemplo "Artisan". */
  schemaName: string;
  /** Nombre en singular para los textos, por ejemplo "artesano". */
  singular: string;
  plural: string;
  /** Variable de Postman que guarda el id creado, por ejemplo "artisanId". */
  idVariable: string;
  description: string;
  createSchema: Schema;
  updateSchema: Schema;
  responseSchema: Schema;
  filters: FilterSpec[];
  /** Quién puede usar cada operación cuando la seguridad está activa. */
  access: Record<Operation, string>;
  notes: Partial<Record<Operation, string>>;
  extraErrors: Partial<Record<Operation, ErrorCode[]>>;
}

const PUBLIC = "Pública: cualquiera puede consultarla.";
const ADMIN = "Solo el equipo (encabezado `x-api-key`).";
const OWNER = "El cliente dueño del registro (token de Firebase) o el equipo (`x-api-key`).";

export const RESOURCES: ResourceDoc[] = [
  {
    path: "/users",
    tag: "Usuarios",
    schemaName: "User",
    singular: "usuario",
    plural: "usuarios",
    idVariable: "userId",
    description: "Perfil del cliente. El id del documento es el UID de Firebase Auth.",
    createSchema: userCreateSchema,
    updateSchema: userUpdateSchema,
    responseSchema: { id: responseExtras.users.id, ...userUpdateSchema, createdAt: responseExtras.users.createdAt, updatedAt: responseExtras.users.updatedAt },
    filters: usersRules.filters,
    access: {
      list: ADMIN,
      get: OWNER,
      create: "Cualquier cliente con sesión (token de Firebase); su perfil se guarda con su propio UID. El equipo puede crear cualquiera.",
      update: OWNER,
      delete: OWNER,
    },
    notes: {
      create: "Si ya existe un perfil con ese id responde 409 CONFLICT.",
      update: "Solo actualiza el perfil en Firestore; el correo de inicio de sesión de Firebase Auth no cambia.",
    },
    extraErrors: { create: ["CONFLICT"] },
  },
  {
    path: "/artisans",
    tag: "Artesanos",
    schemaName: "Artisan",
    singular: "artesano",
    plural: "artesanos",
    idVariable: "artisanId",
    description: "Artesanas y artesanos que crean las piezas.",
    createSchema: artisanSchema,
    updateSchema: artisanSchema,
    responseSchema: { id: responseExtras.artisans.id, ...artisanSchema, createdAt: responseExtras.artisans.createdAt, updatedAt: responseExtras.artisans.updatedAt },
    filters: artisansRules.filters,
    access: { list: PUBLIC, get: PUBLIC, create: ADMIN, update: ADMIN, delete: ADMIN },
    notes: { delete: "No se puede borrar un artesano que tenga piezas registradas (409 CONFLICT)." },
    extraErrors: { delete: ["CONFLICT"] },
  },
  {
    path: "/products",
    tag: "Piezas",
    schemaName: "Product",
    singular: "pieza",
    plural: "piezas",
    idVariable: "productId",
    description: "Piezas textiles del catálogo.",
    createSchema: productSchema,
    updateSchema: productSchema,
    responseSchema: { id: responseExtras.products.id, ...productSchema, createdAt: responseExtras.products.createdAt, updatedAt: responseExtras.products.updatedAt },
    filters: productsRules.filters,
    access: { list: PUBLIC, get: PUBLIC, create: ADMIN, update: ADMIN, delete: ADMIN },
    notes: { create: "`artisanId` debe existir en /artisans.", update: "Si se envía `artisanId`, debe existir en /artisans." },
    extraErrors: {},
  },
  {
    path: "/sales",
    tag: "Ventas",
    schemaName: "Sale",
    singular: "venta",
    plural: "ventas",
    idVariable: "saleId",
    description: "Pedidos de los clientes. El precio y el total los calcula la API.",
    createSchema: saleCreateSchema,
    updateSchema: saleUpdateSchema,
    responseSchema: {
      id: responseExtras.sales.id,
      userId: saleCreateSchema.userId,
      items: { type: "array", label: "Piezas", description: "Piezas vendidas.", items: saleItemResponseSpec },
      shippingAddress: saleCreateSchema.shippingAddress,
      notes: saleCreateSchema.notes,
      total: responseExtras.sales.total,
      currency: responseExtras.sales.currency,
      status: responseExtras.sales.status,
      createdAt: responseExtras.sales.createdAt,
      updatedAt: responseExtras.sales.updatedAt,
    },
    filters: saleFilters,
    access: {
      list: "El cliente ve solo sus ventas (token de Firebase); el equipo ve todas (`x-api-key`).",
      get: OWNER,
      create: "Cualquier cliente con sesión para sí mismo, o el equipo.",
      update: ADMIN,
      delete: ADMIN,
    },
    notes: {
      create: "Valida que el cliente y las piezas existan y estén activas, calcula el total y descuenta las existencias en una sola operación. Si no alcanzan las existencias responde 409 OUT_OF_STOCK.",
      update: "Cambia `status`, `shippingAddress` o `notes`. Al cambiar a `cancelled` se devuelven las existencias. Una venta cancelada ya no se modifica y una entregada no se puede cancelar.",
      delete: "Solo ventas `pending` (se devuelven las existencias) o `cancelled`.",
    },
    extraErrors: { create: ["OUT_OF_STOCK"], update: ["CONFLICT"], delete: ["CONFLICT"] },
  },
  {
    path: "/transactions",
    tag: "Transacciones",
    schemaName: "Transaction",
    singular: "transacción",
    plural: "transacciones",
    idVariable: "transactionId",
    description: "Pagos de las ventas. Reparto de comercio justo: 80 % al artesano y 20 % a la plataforma.",
    createSchema: transactionCreateSchema,
    updateSchema: transactionUpdateSchema,
    responseSchema: {
      id: responseExtras.transactions.id,
      ...transactionCreateSchema,
      userId: responseExtras.transactions.userId,
      currency: responseExtras.transactions.currency,
      artisanShare: responseExtras.transactions.artisanShare,
      platformShare: responseExtras.transactions.platformShare,
      createdAt: responseExtras.transactions.createdAt,
      updatedAt: responseExtras.transactions.updatedAt,
    },
    filters: transactionFilters,
    access: {
      list: "El cliente ve solo sus pagos (token de Firebase); el equipo ve todos (`x-api-key`).",
      get: OWNER,
      create: ADMIN,
      update: ADMIN,
      delete: ADMIN,
    },
    notes: {
      create: "El monto no puede ser mayor que el total de la venta. Si `status` es `approved`, la venta pendiente pasa a `paid`. No se aceptan pagos de ventas canceladas (409).",
      update: "Si cambia el monto se recalcula el reparto. Si pasa a `approved`, la venta pendiente pasa a `paid`.",
    },
    extraErrors: { create: ["CONFLICT"], update: ["CONFLICT"] },
  },
];
