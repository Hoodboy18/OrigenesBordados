/**
 * Identidad de quien llama y reglas de acceso.
 *
 * - `Authorization: Bearer <ID token de Firebase>`: un cliente con sesión (JWT de Firebase Auth).
 * - `x-api-key: <clave de administrador>`: el equipo, para administrar el catálogo desde Postman.
 *
 * Interruptor REQUIRE_AUTH:
 * - false (por ahora): la API está abierta; las reglas de acceso no se aplican.
 * - true: se aplican las reglas de abajo. No hay que cambiar código, solo el valor y volver a publicar.
 */
import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ApiError, Errors } from "./http";

export interface Caller {
  uid: string | null;
  email: string | null;
  isAdmin: boolean;
  /** true cuando REQUIRE_AUTH está activo. */
  enforce: boolean;
}

export interface AuthDeps {
  verifyIdToken: (token: string) => Promise<{ uid: string; email?: string }>;
  /** Clave de administrador configurada (cadena vacía si no hay). */
  adminApiKey: () => string;
  requireAuth: () => boolean;
}

export function callerOf(res: Response): Caller {
  return res.locals.caller as Caller;
}

/** Lee el token o la clave de cada petición. Si se envían y no son válidos, responde 401. */
export function identify(deps: AuthDeps) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const caller: Caller = { uid: null, email: null, isAdmin: false, enforce: deps.requireAuth() };

    const apiKey = req.header("x-api-key");
    if (apiKey !== undefined) {
      if (!sameSecret(apiKey, deps.adminApiKey())) {
        throw new ApiError("UNAUTHENTICATED", "La clave de administrador (x-api-key) no es válida.");
      }
      caller.isAdmin = true;
    }

    const authorization = req.header("authorization");
    if (authorization !== undefined) {
      const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
      if (!match) {
        throw new ApiError("UNAUTHENTICATED", "El encabezado Authorization debe ser: Bearer <token>.");
      }
      try {
        const decoded = await deps.verifyIdToken(match[1]);
        caller.uid = decoded.uid;
        caller.email = decoded.email ?? null;
      } catch {
        throw new ApiError("UNAUTHENTICATED", "El token no es válido o ya expiró. Inicia sesión de nuevo.");
      }
    }

    res.locals.caller = caller;
    next();
  };
}

function sameSecret(received: string, expected: string): boolean {
  if (!expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reglas de acceso. Con REQUIRE_AUTH en false no bloquean nada. */
export const Access = {
  /** Solo el equipo (clave de administrador). */
  admin(caller: Caller): void {
    if (!caller.enforce || caller.isAdmin) return;
    throw caller.uid ? Errors.forbidden() : Errors.unauthenticated();
  },

  /** Cualquier cliente con sesión, o el equipo. */
  signedIn(caller: Caller): void {
    if (!caller.enforce || caller.isAdmin || caller.uid) return;
    throw Errors.unauthenticated();
  },

  /** El dueño del registro, o el equipo. */
  ownerOrAdmin(caller: Caller, ownerId: unknown): void {
    if (!caller.enforce || caller.isAdmin) return;
    if (!caller.uid) throw Errors.unauthenticated();
    if (caller.uid !== ownerId) throw Errors.forbidden();
  },

  /** Para listados: devuelve el uid al que hay que limitar la búsqueda, o null si puede ver todo. */
  ownerScope(caller: Caller): string | null {
    if (!caller.enforce || caller.isAdmin) return null;
    if (!caller.uid) throw Errors.unauthenticated();
    return caller.uid;
  },
};
