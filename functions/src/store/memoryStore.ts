/**
 * Base de datos en memoria con el mismo comportamiento que FirestoreStore.
 * Solo se usa en las pruebas automáticas (npm test); nunca en producción.
 */
import { randomUUID } from "node:crypto";
import { ApiError } from "../lib/http";
import { Doc, ListOptions, ListResult, Store, StoreTransaction } from "./store";

export class MemoryStore implements Store {
  private readonly collections = new Map<string, Map<string, Record<string, unknown>>>();

  private col(name: string): Map<string, Record<string, unknown>> {
    let collection = this.collections.get(name);
    if (!collection) {
      collection = new Map();
      this.collections.set(name, collection);
    }
    return collection;
  }

  async list(collection: string, options: ListOptions): Promise<ListResult> {
    const filters = Object.entries(options.filters ?? {});
    const docs = [...this.col(collection).entries()]
      .filter(([, data]) => filters.every(([field, value]) => data[field] === value))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .filter(([id]) => !options.startAfter || id > options.startAfter)
      .map(([id, data]) => ({ id, ...structuredClone(data) }) as Doc);
    const items = docs.slice(0, options.limit);
    const hasMore = docs.length > options.limit;
    return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
  }

  async get(collection: string, id: string): Promise<Doc | null> {
    const data = this.col(collection).get(id);
    return data ? ({ id, ...structuredClone(data) } as Doc) : null;
  }

  async create(collection: string, data: Record<string, unknown>, id?: string): Promise<Doc> {
    const docId = id ?? randomUUID().replace(/-/g, "").slice(0, 20);
    if (this.col(collection).has(docId)) {
      throw new ApiError("CONFLICT", `Ya existe un registro con el id ${docId}.`);
    }
    this.col(collection).set(docId, structuredClone(data));
    return { id: docId, ...structuredClone(data) } as Doc;
  }

  async update(collection: string, id: string, data: Record<string, unknown>): Promise<Doc | null> {
    const current = this.col(collection).get(id);
    if (!current) return null;
    this.col(collection).set(id, { ...current, ...structuredClone(data) });
    return this.get(collection, id);
  }

  async delete(collection: string, id: string): Promise<boolean> {
    return this.col(collection).delete(id);
  }

  async runTransaction<T>(work: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    // Igual que Firestore: las escrituras se aplican solo si todo el trabajo termina bien.
    const writes: Array<() => void> = [];
    const tx: StoreTransaction = {
      get: (collection, id) => this.get(collection, id),
      create: (collection, data) => {
        const id = randomUUID().replace(/-/g, "").slice(0, 20);
        writes.push(() => this.col(collection).set(id, structuredClone(data)));
        return id;
      },
      update: (collection, id, data) => {
        writes.push(() => {
          const current = this.col(collection).get(id);
          if (current) this.col(collection).set(id, { ...current, ...structuredClone(data) });
        });
      },
      delete: (collection, id) => {
        writes.push(() => this.col(collection).delete(id));
      },
    };
    const result = await work(tx);
    writes.forEach((write) => write());
    return result;
  }
}
