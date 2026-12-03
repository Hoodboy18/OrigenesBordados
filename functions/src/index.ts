/**
 * Punto de entrada de Cloud Functions.
 * Publica una sola función HTTP llamada `api`:
 *   https://us-central1-origenes-bordados-f3013.cloudfunctions.net/api
 */
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { defineBoolean, defineSecret } from "firebase-functions/params";
import { setGlobalOptions } from "firebase-functions/v2";
import { onRequest } from "firebase-functions/v2/https";
import { createApp } from "./app";
import { FirestoreStore } from "./store/firestoreStore";

// Máximo 5 instancias al mismo tiempo: evita que el costo se dispare.
setGlobalOptions({ region: "us-central1", maxInstances: 5 });

/** false = API abierta (por ahora). true = aplica las reglas de acceso. Se cambia en functions/.env */
const requireAuth = defineBoolean("REQUIRE_AUTH", {
  default: false,
  description: "Si es true, la API exige token de Firebase o clave de administrador según la ruta.",
});

/** Clave del equipo para administrar el catálogo. Se guarda en Secret Manager, nunca en el código. */
const adminApiKey = defineSecret("ADMIN_API_KEY");

initializeApp();

const app = createApp({
  store: new FirestoreStore(getFirestore()),
  verifyIdToken: (token) => getAuth().verifyIdToken(token),
  adminApiKey: () => adminApiKey.value(),
  requireAuth: () => requireAuth.value(),
  logError: (message, error) => logger.error(message, error),
});

export const api = onRequest({ secrets: [adminApiKey], cors: true, invoker: "public" }, app);
