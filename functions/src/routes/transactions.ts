/**
 * Transacciones (pagos de una venta).
 * - El reparto se calcula solo: 80 % para el artesano y 20 % para la plataforma (comercio justo).
 * - El monto no puede ser mayor que el total de la venta.
 * - Al aprobarse un pago, la venta pendiente pasa a `paid`.
 */
import { Router } from "express";
import { Access, callerOf } from "../lib/auth";
import { Errors, sendData } from "../lib/http";
import { validateBody } from "../lib/validation";
import {
  ARTISAN_SHARE, PAYMENT_METHODS, transactionCreateSchema, TRANSACTION_STATUSES, transactionUpdateSchema,
} from "../schemas";
import { Doc, Store, StoreTransaction } from "../store/store";
import { FilterSpec, idParam, methodNotAllowed, parseListQuery, round2 } from "./common";

export const transactionFilters: FilterSpec[] = [
  { name: "saleId", type: "string", description: "Pagos de una venta." },
  { name: "userId", type: "string", description: "Pagos de un cliente." },
  { name: "status", type: "string", enum: TRANSACTION_STATUSES, description: "Filtra por estado del pago." },
  { name: "method", type: "string", enum: PAYMENT_METHODS, description: "Filtra por método de pago." },
];

export function transactionsRouter(store: Store, now: () => Date): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const options = parseListQuery(req, transactionFilters);
    const ownerId = Access.ownerScope(callerOf(res));
    if (ownerId) {
      if (options.filters?.userId && options.filters.userId !== ownerId) throw Errors.forbidden();
      options.filters = { ...options.filters, userId: ownerId };
    }
    const result = await store.list("transactions", options);
    sendData(res, result.items, 200, { count: result.items.length, limit: options.limit, nextCursor: result.nextCursor });
  });

  router.post("/", async (req, res) => {
    Access.admin(callerOf(res));
    const data = validateBody(transactionCreateSchema, req.body, { partial: false });

    const created = await store.runTransaction(async (tx) => {
      const sale = await readPayableSale(tx, data.saleId as string);
      const amount = checkAmount(data.amount as number, sale);
      const timestamp = now();
      markSalePaidIfApproved(tx, sale, data.status, timestamp);
      const record = {
        ...data,
        userId: sale.userId,
        currency: "MXN",
        ...shares(amount),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const id = tx.create("transactions", record);
      return { id, ...record };
    });

    sendData(res, created, 201);
  });

  router.all("/", methodNotAllowed(["GET", "POST"]));

  router.get("/:id", async (req, res) => {
    const transaction = await findTransaction(store, idParam(req));
    Access.ownerOrAdmin(callerOf(res), transaction.userId);
    sendData(res, transaction);
  });

  router.put("/:id", async (req, res) => {
    Access.admin(callerOf(res));
    const id = idParam(req);
    const data = validateBody(transactionUpdateSchema, req.body, { partial: true });

    await store.runTransaction(async (tx) => {
      const current = await tx.get("transactions", id);
      if (!current) throw Errors.notFound("La transacción");
      const sale = await tx.get("sales", String(current.saleId));
      const update: Record<string, unknown> = { ...data };
      if (data.amount !== undefined) {
        if (!sale) throw Errors.conflict("La venta de esta transacción ya no existe; no se puede cambiar el monto.");
        Object.assign(update, shares(checkAmount(data.amount as number, sale)));
      }
      const timestamp = now();
      if (sale) markSalePaidIfApproved(tx, sale, data.status, timestamp);
      tx.update("transactions", id, { ...update, updatedAt: timestamp });
    });

    sendData(res, await findTransaction(store, id));
  });

  router.delete("/:id", async (req, res) => {
    Access.admin(callerOf(res));
    const id = idParam(req);
    if (!(await store.delete("transactions", id))) throw Errors.notFound("La transacción");
    sendData(res, { id, deleted: true });
  });

  router.all("/:id", methodNotAllowed(["GET", "PUT", "DELETE"]));

  return router;
}

async function findTransaction(store: Store, id: string): Promise<Doc> {
  const transaction = await store.get("transactions", id);
  if (!transaction) throw Errors.notFound("La transacción");
  return transaction;
}

async function readPayableSale(tx: StoreTransaction, saleId: string): Promise<Doc> {
  const sale = await tx.get("sales", saleId);
  if (!sale) throw Errors.field("saleId", "La venta no existe.");
  if (sale.status === "cancelled") throw Errors.conflict("La venta está cancelada; no se le pueden registrar pagos.");
  return sale;
}

function checkAmount(amount: number, sale: Doc): number {
  const total = Number(sale.total ?? 0);
  if (amount > total) {
    throw Errors.field("amount", `El monto no puede ser mayor que el total de la venta (${total} MXN).`);
  }
  return amount;
}

function shares(amount: number): { artisanShare: number; platformShare: number } {
  const artisanShare = round2(amount * ARTISAN_SHARE);
  return { artisanShare, platformShare: round2(amount - artisanShare) };
}

function markSalePaidIfApproved(tx: StoreTransaction, sale: Doc, status: unknown, timestamp: Date): void {
  if (status === "approved" && sale.status === "pending") {
    tx.update("sales", sale.id, { status: "paid", updatedAt: timestamp });
  }
}
