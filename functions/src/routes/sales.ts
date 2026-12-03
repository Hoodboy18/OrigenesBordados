/**
 * Ventas (pedidos).
 * - Crear: valida cliente y piezas, calcula precios y total, y descuenta existencias en una sola transacción.
 * - Cancelar (PUT status=cancelled): devuelve las existencias. Una venta entregada no se puede cancelar.
 * - Borrar: solo ventas pendientes (devuelve existencias) o canceladas.
 */
import { Router } from "express";
import { Access, callerOf } from "../lib/auth";
import { ApiError, Errors, FieldIssue, sendData } from "../lib/http";
import { validateBody } from "../lib/validation";
import { saleCreateSchema, SALE_STATUSES, saleUpdateSchema } from "../schemas";
import { Doc, Store, StoreTransaction } from "../store/store";
import { FilterSpec, idParam, methodNotAllowed, parseListQuery, round2 } from "./common";

export const saleFilters: FilterSpec[] = [
  { name: "userId", type: "string", description: "Ventas de un cliente." },
  { name: "status", type: "string", enum: SALE_STATUSES, description: "Filtra por estado del pedido." },
];

interface SaleItem {
  productId: string;
  name: string;
  artisanId: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export function salesRouter(store: Store, now: () => Date): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const options = parseListQuery(req, saleFilters);
    const ownerId = Access.ownerScope(callerOf(res));
    if (ownerId) {
      if (options.filters?.userId && options.filters.userId !== ownerId) throw Errors.forbidden();
      options.filters = { ...options.filters, userId: ownerId };
    }
    const result = await store.list("sales", options);
    sendData(res, result.items, 200, { count: result.items.length, limit: options.limit, nextCursor: result.nextCursor });
  });

  router.post("/", async (req, res) => {
    const caller = callerOf(res);
    Access.signedIn(caller);
    const data = validateBody(saleCreateSchema, req.body, { partial: false });
    const userId = data.userId as string;
    if (caller.enforce && !caller.isAdmin && caller.uid !== userId) throw Errors.forbidden();
    if (!(await store.get("users", userId))) {
      throw Errors.field("userId", "El cliente no existe. Crea primero su perfil en /users.");
    }

    // Une renglones repetidos de la misma pieza.
    const quantities = new Map<string, number>();
    for (const item of data.items as Array<{ productId: string; quantity: number }>) {
      quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
    }

    const sale = await store.runTransaction(async (tx) => {
      const products = await readProducts(tx, [...quantities.keys()]);
      const issues: FieldIssue[] = [];
      const items: SaleItem[] = [];

      for (const [productId, quantity] of quantities) {
        const product = products.get(productId);
        if (!product) {
          issues.push({ field: "items", message: `La pieza ${productId} no existe.` });
          continue;
        }
        if (product.isActive === false) {
          issues.push({ field: "items", message: `La pieza "${product.name}" no está disponible.` });
          continue;
        }
        const stock = Number(product.stock ?? 0);
        if (stock < quantity) {
          throw new ApiError("OUT_OF_STOCK", `No hay existencias suficientes de "${product.name}".`, [
            { field: "items", message: `Pediste ${quantity} y solo hay ${stock}.` },
          ]);
        }
        const unitPrice = Number(product.price);
        items.push({
          productId,
          name: String(product.name),
          artisanId: String(product.artisanId),
          unitPrice,
          quantity,
          subtotal: round2(unitPrice * quantity),
        });
      }
      if (issues.length > 0) throw Errors.validation(issues);

      const timestamp = now();
      for (const item of items) {
        const product = products.get(item.productId) as Doc;
        tx.update("products", item.productId, { stock: Number(product.stock) - item.quantity, updatedAt: timestamp });
      }
      const record = {
        userId,
        items,
        total: round2(items.reduce((sum, item) => sum + item.subtotal, 0)),
        currency: "MXN",
        status: "pending",
        shippingAddress: data.shippingAddress,
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const id = tx.create("sales", record);
      return { id, ...record };
    });

    sendData(res, sale, 201);
  });

  router.all("/", methodNotAllowed(["GET", "POST"]));

  router.get("/:id", async (req, res) => {
    const sale = await findSale(store, idParam(req));
    Access.ownerOrAdmin(callerOf(res), sale.userId);
    sendData(res, sale);
  });

  router.put("/:id", async (req, res) => {
    Access.admin(callerOf(res));
    const id = idParam(req);
    const data = validateBody(saleUpdateSchema, req.body, { partial: true });

    await store.runTransaction(async (tx) => {
      const sale = await tx.get("sales", id);
      if (!sale) throw Errors.notFound("La venta");
      if (sale.status === "cancelled") {
        throw Errors.conflict("La venta ya está cancelada y no se puede modificar.");
      }
      const cancelling = data.status === "cancelled";
      if (cancelling && sale.status === "delivered") {
        throw Errors.conflict("No se puede cancelar una venta que ya fue entregada.");
      }
      const restock = cancelling ? await prepareRestock(tx, sale) : [];
      const timestamp = now();
      restock.forEach((write) => write(timestamp));
      tx.update("sales", id, { ...data, updatedAt: timestamp });
    });

    sendData(res, await findSale(store, id));
  });

  router.delete("/:id", async (req, res) => {
    Access.admin(callerOf(res));
    const id = idParam(req);

    await store.runTransaction(async (tx) => {
      const sale = await tx.get("sales", id);
      if (!sale) throw Errors.notFound("La venta");
      if (sale.status !== "pending" && sale.status !== "cancelled") {
        throw Errors.conflict("Solo se pueden borrar ventas pendientes o canceladas. Cancélala primero.");
      }
      const restock = sale.status === "pending" ? await prepareRestock(tx, sale) : [];
      const timestamp = now();
      restock.forEach((write) => write(timestamp));
      tx.delete("sales", id);
    });

    sendData(res, { id, deleted: true });
  });

  router.all("/:id", methodNotAllowed(["GET", "PUT", "DELETE"]));

  return router;
}

async function findSale(store: Store, id: string): Promise<Doc> {
  const sale = await store.get("sales", id);
  if (!sale) throw Errors.notFound("La venta");
  return sale;
}

async function readProducts(tx: StoreTransaction, ids: string[]): Promise<Map<string, Doc>> {
  const products = new Map<string, Doc>();
  for (const id of ids) {
    const product = await tx.get("products", id);
    if (product) products.set(id, product);
  }
  return products;
}

/** Lee las piezas de la venta y prepara la devolución de existencias (las lecturas van antes que las escrituras). */
async function prepareRestock(tx: StoreTransaction, sale: Doc): Promise<Array<(timestamp: Date) => void>> {
  const items = (sale.items as SaleItem[] | undefined) ?? [];
  const products = await readProducts(tx, items.map((item) => item.productId));
  return items
    .filter((item) => products.has(item.productId))
    .map((item) => (timestamp: Date) => {
      const product = products.get(item.productId) as Doc;
      tx.update("products", item.productId, { stock: Number(product.stock ?? 0) + item.quantity, updatedAt: timestamp });
    });
}
