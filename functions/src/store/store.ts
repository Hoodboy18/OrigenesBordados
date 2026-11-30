/**
 * Acceso a datos. La API solo conoce esta interfaz; en producción la implementa
 * Firestore y en las pruebas automáticas una base en memoria.
 */
export type Doc = { id: string } & Record<string, unknown>;

export type FilterValue = string | number | boolean;

export interface ListOptions {
  /** Filtros de igualdad: campo == valor. */
  filters?: Record<string, FilterValue>;
  limit: number;
  /** Id del último documento de la página anterior. */
  startAfter?: string;
}

export interface ListResult {
  items: Doc[];
  nextCursor: string | null;
}

/** Operaciones dentro de una transacción: primero todas las lecturas, luego las escrituras. */
export interface StoreTransaction {
  get(collection: string, id: string): Promise<Doc | null>;
  create(collection: string, data: Record<string, unknown>): string;
  update(collection: string, id: string, data: Record<string, unknown>): void;
  delete(collection: string, id: string): void;
}

export interface Store {
  list(collection: string, options: ListOptions): Promise<ListResult>;
  get(collection: string, id: string): Promise<Doc | null>;
  /** Con `id` falla con CONFLICT si ya existe. */
  create(collection: string, data: Record<string, unknown>, id?: string): Promise<Doc>;
  /** Devuelve null si el documento no existe. */
  update(collection: string, id: string, data: Record<string, unknown>): Promise<Doc | null>;
  /** Devuelve false si el documento no existe. */
  delete(collection: string, id: string): Promise<boolean>;
  runTransaction<T>(work: (tx: StoreTransaction) => Promise<T>): Promise<T>;
}
