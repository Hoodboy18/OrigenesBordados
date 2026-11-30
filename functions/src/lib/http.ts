/**
 * Formato homologado de respuestas y errores de toda la API.
 *
 * Éxito:  { success: true,  data: <objeto o lista>, error: null,   meta: <paginación o null> }
 * Error:  { success: false, data: null,             error: {...},  meta: null }
 */
import type { Response } from "express";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_JSON"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "ROUTE_NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "CONFLICT"
  | "OUT_OF_STOCK"
  | "PAYLOAD_TOO_LARGE"
  | "INTERNAL_ERROR";

/** Código HTTP y explicación de cada código de error (también se usa en Swagger). */
export const ERROR_CATALOG: Record<ErrorCode, { status: number; description: string }> = {
  VALIDATION_ERROR: { status: 400, description: "Los datos enviados no son válidos. `details` indica cada campo con problema." },
  INVALID_JSON: { status: 400, description: "El cuerpo de la petición no es un JSON válido." },
  UNAUTHENTICATED: { status: 401, description: "Falta el token o la clave de administrador, o no son válidos." },
  FORBIDDEN: { status: 403, description: "Hay sesión, pero no tiene permiso para esta operación." },
  NOT_FOUND: { status: 404, description: "El registro solicitado no existe." },
  ROUTE_NOT_FOUND: { status: 404, description: "La ruta no existe en la API." },
  METHOD_NOT_ALLOWED: { status: 405, description: "La ruta existe, pero no acepta ese método HTTP." },
  CONFLICT: { status: 409, description: "La operación choca con el estado actual de los datos (por ejemplo, un registro duplicado)." },
  OUT_OF_STOCK: { status: 409, description: "No hay existencias suficientes de una o más piezas." },
  PAYLOAD_TOO_LARGE: { status: 413, description: "El cuerpo de la petición es demasiado grande." },
  INTERNAL_ERROR: { status: 500, description: "Error inesperado del servidor. El detalle queda en los logs de Firebase." },
};

export interface FieldIssue {
  field: string;
  message: string;
}

export interface Meta {
  count: number;
  limit: number;
  nextCursor: string | null;
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details?: FieldIssue[];

  constructor(code: ErrorCode, message: string, details?: FieldIssue[]) {
    super(message);
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return ERROR_CATALOG[this.code].status;
  }
}

export function sendData(res: Response, data: unknown, status = 200, meta: Meta | null = null): void {
  res.status(status).json({ success: true, data, error: null, meta });
}

export function sendError(res: Response, error: ApiError): void {
  res.status(error.status).json({
    success: false,
    data: null,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details && error.details.length > 0 ? { details: error.details } : {}),
    },
    meta: null,
  });
}

/** Errores frecuentes con su mensaje en español. */
export const Errors = {
  notFound: (label: string) => new ApiError("NOT_FOUND", `${label} no existe.`),
  validation: (details: FieldIssue[]) =>
    new ApiError("VALIDATION_ERROR", "Revisa los datos enviados.", details),
  field: (field: string, message: string) =>
    new ApiError("VALIDATION_ERROR", "Revisa los datos enviados.", [{ field, message }]),
  conflict: (message: string) => new ApiError("CONFLICT", message),
  unauthenticated: () =>
    new ApiError("UNAUTHENTICATED", "Inicia sesión o envía la clave de administrador para usar esta ruta."),
  forbidden: () => new ApiError("FORBIDDEN", "No tienes permiso para esta operación."),
};
