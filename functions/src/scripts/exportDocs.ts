/**
 * Exporta la documentación a functions/docs:
 *   - openapi.yaml y openapi.json (Swagger)
 *   - OrigenesBordados.postman_collection.json (Postman)
 * Ejecuta: npm run docs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { buildOpenApi } from "../docs/openapi";
import { buildPostmanCollection } from "../docs/postman";

const functionsDir = join(__dirname, "..", "..", "..");
const docsDir = join(functionsDir, "docs");
mkdirSync(docsDir, { recursive: true });

/** La API key web de Firebase es pública (va dentro de la app); se toma de GoogleService-Info.plist si existe. */
function firebaseApiKey(): string {
  const plist = join(functionsDir, "..", "Origenes Bordados", "GoogleService-Info.plist");
  if (!existsSync(plist)) return "PEGA_AQUI_LA_API_KEY_DE_FIREBASE";
  const match = /<key>API_KEY<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(plist, "utf8"));
  return match ? match[1] : "PEGA_AQUI_LA_API_KEY_DE_FIREBASE";
}

const openApi = buildOpenApi();
writeFileSync(join(docsDir, "openapi.json"), JSON.stringify(openApi, null, 2) + "\n");
writeFileSync(join(docsDir, "openapi.yaml"), stringify(openApi, { lineWidth: 0 }));
writeFileSync(
  join(docsDir, "OrigenesBordados.postman_collection.json"),
  JSON.stringify(buildPostmanCollection(firebaseApiKey()), null, 2) + "\n",
);
console.log(`Documentación generada en ${docsDir}`);
