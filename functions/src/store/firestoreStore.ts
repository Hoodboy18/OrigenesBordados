/**
 * Implementación con Firestore (Firebase Admin SDK).
 * Las fechas se guardan como Timestamp y se devuelven como Date (JSON las convierte a ISO 8601).
 * Los listados se ordenan por id de documento: así los filtros de igualdad no necesitan índices compuestos.
 */
import { DocumentSnapshot, FieldPath, Firestore, Query, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "../lib/http";
import { Doc, ListOptions, ListResult, Store, StoreTransaction } from "./store";

/** Código gRPC de Firestore cuando el documento ya existe. */
const ALREADY_EXISTS = 6;

export class FirestoreStore implements Store {
  constructor(private readonly db: Firestore) {}

  async list(collection: string, options: ListOptions): Promise<ListResult> {
    let query: Query = this.db.collection(collection);
    for (const [field, value] of Object.entries(options.filters ?? {})) {
      query = query.where(field, "==", value);
    }
    query = query.orderBy(FieldPath.documentId()).limit(options.limit + 1);
    if (options.startAfter) query = query.startAfter(options.startAfter);

    const snapshot = await query.get();
    const docs = snapshot.docs.map(toDoc);
    const hasMore = docs.length > options.limit;
    const items = hasMore ? docs.slice(0, options.limit) : docs;
    return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
  }

  async get(collection: string, id: string): Promise<Doc | null> {
    const snapshot = await this.db.collection(collection).doc(id).get();
    return snapshot.exists ? toDoc(snapshot) : null;
  }

  async create(collection: string, data: Record<string, unknown>, id?: string): Promise<Doc> {
    const ref = id ? this.db.collection(collection).doc(id) : this.db.collection(collection).doc();
    try {
      await ref.create(data);
    } catch (error) {
      if ((error as { code?: number }).code === ALREADY_EXISTS) {
        throw new ApiError("CONFLICT", `Ya existe un registro con el id ${ref.id}.`);
      }
      throw error;
    }
    return { id: ref.id, ...convert(data) };
  }

  async update(collection: string, id: string, data: Record<string, unknown>): Promise<Doc | null> {
    const ref = this.db.collection(collection).doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return null;
    await ref.update(data);
    return this.get(collection, id);
  }

  async delete(collection: string, id: string): Promise<boolean> {
    const ref = this.db.collection(collection).doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return false;
    await ref.delete();
    return true;
  }

  runTransaction<T>(work: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (transaction) => {
      const tx: StoreTransaction = {
        get: async (collection, id) => {
          const snapshot = await transaction.get(this.db.collection(collection).doc(id));
          return snapshot.exists ? toDoc(snapshot) : null;
        },
        create: (collection, data) => {
          const ref = this.db.collection(collection).doc();
          transaction.create(ref, data);
          return ref.id;
        },
        update: (collection, id, data) => {
          transaction.update(this.db.collection(collection).doc(id), data);
        },
        delete: (collection, id) => {
          transaction.delete(this.db.collection(collection).doc(id));
        },
      };
      return work(tx);
    });
  }
}

function toDoc(snapshot: DocumentSnapshot): Doc {
  return { id: snapshot.id, ...convert(snapshot.data() ?? {}) };
}

/** Convierte los Timestamp de Firestore en Date, también dentro de objetos y listas. */
function convert(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = convertValue(item);
  return out;
}

function convertValue(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate();
  if (Array.isArray(value)) return value.map(convertValue);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return convert(value as Record<string, unknown>);
  }
  return value;
}
