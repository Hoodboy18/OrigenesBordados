/**
 * Utilidades compartidas por todas las rutas: paginación, filtros, ids y métodos no permitidos.
 */
import type { Request, Response } from "express";
import { ApiError, Errors, FieldIssue } from "../lib/http";
import { FilterValue, ListOptions } from "../store/store";

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export interface FilterSpec {
  name: string;
  type: "string" | "boolean";
  enum?: readonly string[];
  description: string;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** Lee `limit`, `cursor` y los filtros permitidos de la URL. Rechaza parámetros desconocidos. */
export function parseListQuery(req: Request, filters: FilterSpec[]): ListOptions {
  const issues: FieldIssue[] = [];
  const query = req.query as Record<string, unknown>;
  const options: ListOptions = { limit: DEFAULT_LIMIT, filters: {} };
  const allowed = new Set(["limit", "cursor", ...filters.map((f) => f.name)]);

  for (const [key, raw] of Object.entries(query)) {
    if (!allowed.has(key)) {
      issues.push({ field: `query.${key}`, message: `El parámetro no existe. Usa: ${[...allowed].join(", ")}.` });
      continue;
    }
    if (typeof raw !== "string") {
      issues.push({ field: `query.${key}`, message: "Envía el parámetro una sola vez." });
      continue;
    }
    if (key === "limit") {
      const limit = Number(raw);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
        issues.push({ field: "query.limit", message: `limit debe ser un entero entre 1 y ${MAX_LIMIT}.` });
      } else {
        options.limit = limit;
      }
      continue;
    }
    if (key === "cursor") {
      if (!ID_PATTERN.test(raw)) issues.push({ field: "query.cursor", message: "cursor no es válido." });
      else options.startAfter = raw;
      continue;
    }
    const spec = filters.find((f) => f.name === key) as FilterSpec;
    const value = parseFilter(spec, raw);
    if (value === undefined) {
      const expected = spec.type === "boolean" ? "true o false" : `uno de: ${spec.enum?.join(", ")}`;
      issues.push({ field: `query.${key}`, message: `${key} debe ser ${expected}.` });
    } else {
      (options.filters as Record<string, FilterValue>)[key] = value;
    }
  }

  if (issues.length > 0) throw Errors.validation(issues);
  return options;
}

function parseFilter(spec: FilterSpec, raw: string): FilterValue | undefined {
  if (spec.type === "boolean") {
    if (raw === "true") return true;
    if (raw === "false") return false;
    return undefined;
  }
  if (spec.enum && !spec.enum.includes(raw)) return undefined;
  return raw;
}

/** Valida el `{id}` de la URL. */
export function idParam(req: Request): string {
  const id = String(req.params.id ?? "");
  if (!ID_PATTERN.test(id)) {
    throw Errors.field("id", "El id solo puede tener letras, números, guiones y guiones bajos (máximo 128).");
  }
  return id;
}

export function methodNotAllowed(allowed: string[]) {
  return (req: Request, res: Response): void => {
    res.setHeader("Allow", allowed.join(", "));
    throw new ApiError("METHOD_NOT_ALLOWED", `${req.method} no está permitido en esta ruta. Usa: ${allowed.join(", ")}.`);
  };
}

export const round2 = (value: number): number => Math.round(value * 100) / 100;
