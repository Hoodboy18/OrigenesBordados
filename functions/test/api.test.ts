/**
 * Pruebas automáticas de la API con una base de datos en memoria (no tocan Firebase).
 * Ejecuta: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../src/app";
import { MemoryStore } from "../src/store/memoryStore";

const ADMIN_KEY = "clave-admin-de-prueba";

function makeApp(options: { requireAuth?: boolean } = {}) {
  const store = new MemoryStore();
  const app = createApp({
    store,
    // En las pruebas, el token "token-<uid>" pertenece al usuario <uid>.
    verifyIdToken: async (token) => {
      if (!token.startsWith("token-")) throw new Error("token inválido");
      return { uid: token.slice("token-".length), email: "cliente@correo.com" };
    },
    adminApiKey: () => ADMIN_KEY,
    requireAuth: () => options.requireAuth ?? false,
    now: () => new Date("2026-11-30T18:00:00.000Z"),
    logError: () => undefined,
  });
  return { app, store };
}

const artisanBody = {
  name: "María de la Cruz Pérez",
  state: "Chiapas",
  region: "Los Altos, Chiapas",
  community: "San Juan Chamula",
  technique: "Telar de cintura",
  yearsOfExperience: 32,
};

const userBody = {
  id: "cliente1",
  name: "Ana",
  lastName: "López Ruiz",
  email: "ana@correo.com",
  phone: "5512345678",
};

const address = {
  street: "Av. Juárez",
  number: "123",
  neighborhood: "Centro",
  postalCode: "06000",
  city: "Ciudad de México",
  state: "Ciudad de México",
};

function expectEnvelope(body: Record<string, unknown>) {
  assert.deepEqual(Object.keys(body).sort(), ["data", "error", "meta", "success"]);
}

async function seedCatalog(app: ReturnType<typeof makeApp>["app"], stock = 3) {
  const artisan = await request(app).post("/artisans").send(artisanBody).expect(201);
  const product = await request(app).post("/products").send({
    name: "Huipil de gala",
    category: "huipiles-blusas",
    price: 4850,
    stock,
    artisanId: artisan.body.data.id,
  }).expect(201);
  await request(app).post("/users").send(userBody).expect(201);
  return { artisanId: artisan.body.data.id as string, productId: product.body.data.id as string };
}

describe("General", () => {
  it("GET / responde con el formato homologado", async () => {
    const { app } = makeApp();
    const res = await request(app).get("/").expect(200);
    expectEnvelope(res.body);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.requireAuth, false);
  });

  it("publica el OpenAPI con las 5 colecciones y la página de Swagger", async () => {
    const { app } = makeApp();
    const spec = await request(app).get("/openapi.json").expect(200);
    for (const path of ["/users", "/artisans", "/products", "/sales", "/transactions"]) {
      assert.ok(spec.body.paths[path], `falta ${path}`);
      assert.ok(spec.body.paths[`${path}/{id}`], `falta ${path}/{id}`);
    }
    const docs = await request(app).get("/docs").expect(200);
    assert.match(docs.text, /swagger-ui/);
  });

  it("ruta inexistente: 404 ROUTE_NOT_FOUND", async () => {
    const { app } = makeApp();
    const res = await request(app).get("/no-existe").expect(404);
    expectEnvelope(res.body);
    assert.equal(res.body.error.code, "ROUTE_NOT_FOUND");
  });

  it("método no permitido: 405 METHOD_NOT_ALLOWED", async () => {
    const { app } = makeApp();
    const res = await request(app).patch("/artisans").send({}).expect(405);
    assert.equal(res.body.error.code, "METHOD_NOT_ALLOWED");
  });

  it("JSON mal escrito: 400 INVALID_JSON", async () => {
    const { app } = makeApp();
    const res = await request(app).post("/artisans").set("Content-Type", "application/json").send("{ name: ").expect(400);
    assert.equal(res.body.error.code, "INVALID_JSON");
  });
});

describe("Artesanos", () => {
  it("CRUD completo", async () => {
    const { app } = makeApp();
    const created = await request(app).post("/artisans").send(artisanBody).expect(201);
    expectEnvelope(created.body);
    const id = created.body.data.id;
    assert.equal(created.body.data.createdAt, "2026-11-30T18:00:00.000Z");

    const list = await request(app).get("/artisans").expect(200);
    assert.equal(list.body.data.length, 1);
    assert.deepEqual(list.body.meta, { count: 1, limit: 20, nextCursor: null });

    await request(app).get(`/artisans/${id}`).expect(200);
    const updated = await request(app).put(`/artisans/${id}`).send({ yearsOfExperience: 33 }).expect(200);
    assert.equal(updated.body.data.yearsOfExperience, 33);
    assert.equal(updated.body.data.name, artisanBody.name);

    const deleted = await request(app).delete(`/artisans/${id}`).expect(200);
    assert.deepEqual(deleted.body.data, { id, deleted: true });
    const missing = await request(app).get(`/artisans/${id}`).expect(404);
    assert.equal(missing.body.error.code, "NOT_FOUND");
  });

  it("valida campos y explica cada error", async () => {
    const { app } = makeApp();
    const res = await request(app).post("/artisans").send({ name: "M", state: "Texas", extra: 1 }).expect(400);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
    const fields = res.body.error.details.map((d: { field: string }) => d.field).sort();
    assert.deepEqual(fields, ["extra", "name", "state", "technique"]);
  });

  it("PUT sin campos: 400", async () => {
    const { app } = makeApp();
    const created = await request(app).post("/artisans").send(artisanBody).expect(201);
    const res = await request(app).put(`/artisans/${created.body.data.id}`).send({}).expect(400);
    assert.equal(res.body.error.details[0].field, "body");
  });

  it("no se puede borrar un artesano con piezas: 409", async () => {
    const { app } = makeApp();
    const { artisanId } = await seedCatalog(app);
    const res = await request(app).delete(`/artisans/${artisanId}`).expect(409);
    assert.equal(res.body.error.code, "CONFLICT");
  });

  it("filtra por estado y pagina con cursor", async () => {
    const { app } = makeApp();
    await request(app).post("/artisans").send(artisanBody).expect(201);
    await request(app).post("/artisans").send({ ...artisanBody, name: "Juana Gómez" }).expect(201);
    await request(app).post("/artisans").send({ ...artisanBody, state: "Oaxaca" }).expect(201);

    const chiapas = await request(app).get("/artisans?state=Chiapas").expect(200);
    assert.equal(chiapas.body.data.length, 2);

    const page1 = await request(app).get("/artisans?limit=2").expect(200);
    assert.equal(page1.body.data.length, 2);
    assert.ok(page1.body.meta.nextCursor);
    const page2 = await request(app).get(`/artisans?limit=2&cursor=${page1.body.meta.nextCursor}`).expect(200);
    assert.equal(page2.body.data.length, 1);
    assert.equal(page2.body.meta.nextCursor, null);

    const bad = await request(app).get("/artisans?limit=500&color=rojo").expect(400);
    assert.deepEqual(bad.body.error.details.map((d: { field: string }) => d.field).sort(), ["query.color", "query.limit"]);
  });
});

describe("Piezas", () => {
  it("exige que el artesano exista y aplica valores por defecto", async () => {
    const { app } = makeApp();
    const bad = await request(app).post("/products").send({
      name: "Rebozo", category: "rebozos-sarapes", price: 1200, stock: 1, artisanId: "no-existe",
    }).expect(400);
    assert.equal(bad.body.error.details[0].field, "artisanId");

    const { productId } = await seedCatalog(app);
    const product = await request(app).get(`/products/${productId}`).expect(200);
    assert.equal(product.body.data.isActive, true);
    assert.equal(product.body.data.badge, null);
    assert.deepEqual(product.body.data.images, []);
  });

  it("valida precio, categoría, insignia y fotos", async () => {
    const { app } = makeApp();
    const res = await request(app).post("/products").send({
      name: "Rebozo", category: "zapatos", price: -5, stock: 1.5, artisanId: "x",
      badge: "oferta", images: ["no-es-url"],
    }).expect(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field).sort();
    assert.deepEqual(fields, ["badge", "category", "images[0]", "price", "stock"]);
  });

  it("filtra por categoría y por activas", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app);
    await request(app).put(`/products/${productId}`).send({ isActive: false }).expect(200);
    const active = await request(app).get("/products?isActive=true").expect(200);
    assert.equal(active.body.data.length, 0);
    const huipiles = await request(app).get("/products?category=huipiles-blusas").expect(200);
    assert.equal(huipiles.body.data.length, 1);
  });
});

describe("Usuarios", () => {
  it("crea con el UID, rechaza duplicados y valida teléfono y correo", async () => {
    const { app } = makeApp();
    const created = await request(app).post("/users").send(userBody).expect(201);
    assert.equal(created.body.data.id, "cliente1");
    const duplicate = await request(app).post("/users").send(userBody).expect(409);
    assert.equal(duplicate.body.error.code, "CONFLICT");

    const bad = await request(app).post("/users").send({ ...userBody, id: "otro", phone: "55 1234", email: "ana@" }).expect(400);
    assert.deepEqual(bad.body.error.details.map((d: { field: string }) => d.field).sort(), ["email", "phone"]);

    const updated = await request(app).put("/users/cliente1").send({ phone: "5587654321" }).expect(200);
    assert.equal(updated.body.data.phone, "5587654321");
    await request(app).delete("/users/cliente1").expect(200);
  });
});

describe("Ventas", () => {
  it("calcula el total y descuenta existencias", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app, 3);
    const sale = await request(app).post("/sales").send({
      userId: "cliente1",
      items: [{ productId, quantity: 1 }, { productId, quantity: 1 }],
      shippingAddress: address,
    }).expect(201);
    assert.equal(sale.body.data.total, 9700);
    assert.equal(sale.body.data.status, "pending");
    assert.equal(sale.body.data.items.length, 1);
    assert.equal(sale.body.data.items[0].quantity, 2);

    const product = await request(app).get(`/products/${productId}`).expect(200);
    assert.equal(product.body.data.stock, 1);
  });

  it("sin existencias suficientes: 409 OUT_OF_STOCK y no descuenta nada", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app, 1);
    const res = await request(app).post("/sales").send({
      userId: "cliente1", items: [{ productId, quantity: 2 }], shippingAddress: address,
    }).expect(409);
    assert.equal(res.body.error.code, "OUT_OF_STOCK");
    const product = await request(app).get(`/products/${productId}`).expect(200);
    assert.equal(product.body.data.stock, 1);
  });

  it("valida cliente, piezas y dirección", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app);
    const noUser = await request(app).post("/sales").send({
      userId: "nadie", items: [{ productId, quantity: 1 }], shippingAddress: address,
    }).expect(400);
    assert.equal(noUser.body.error.details[0].field, "userId");

    const badAddress = await request(app).post("/sales").send({
      userId: "cliente1", items: [], shippingAddress: { ...address, postalCode: "123" },
    }).expect(400);
    assert.deepEqual(badAddress.body.error.details.map((d: { field: string }) => d.field).sort(),
      ["items", "shippingAddress.postalCode"]);

    const noProduct = await request(app).post("/sales").send({
      userId: "cliente1", items: [{ productId: "no-existe", quantity: 1 }], shippingAddress: address,
    }).expect(400);
    assert.match(noProduct.body.error.details[0].message, /no existe/);
  });

  it("cancelar devuelve existencias; una cancelada ya no cambia; borrar solo pendientes o canceladas", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app, 3);
    const sale = await request(app).post("/sales").send({
      userId: "cliente1", items: [{ productId, quantity: 2 }], shippingAddress: address,
    }).expect(201);
    const id = sale.body.data.id;

    await request(app).put(`/sales/${id}`).send({ status: "shipped" }).expect(200);
    const stillOut = await request(app).delete(`/sales/${id}`).expect(409);
    assert.equal(stillOut.body.error.code, "CONFLICT");

    const cancelled = await request(app).put(`/sales/${id}`).send({ status: "cancelled" }).expect(200);
    assert.equal(cancelled.body.data.status, "cancelled");
    const product = await request(app).get(`/products/${productId}`).expect(200);
    assert.equal(product.body.data.stock, 3);

    await request(app).put(`/sales/${id}`).send({ status: "paid" }).expect(409);
    await request(app).delete(`/sales/${id}`).expect(200);
  });

  it("no se puede cancelar una venta entregada", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app);
    const sale = await request(app).post("/sales").send({
      userId: "cliente1", items: [{ productId, quantity: 1 }], shippingAddress: address,
    }).expect(201);
    await request(app).put(`/sales/${sale.body.data.id}`).send({ status: "delivered" }).expect(200);
    await request(app).put(`/sales/${sale.body.data.id}`).send({ status: "cancelled" }).expect(409);
  });

  it("borrar una venta pendiente devuelve existencias", async () => {
    const { app } = makeApp();
    const { productId } = await seedCatalog(app, 3);
    const sale = await request(app).post("/sales").send({
      userId: "cliente1", items: [{ productId, quantity: 3 }], shippingAddress: address,
    }).expect(201);
    await request(app).delete(`/sales/${sale.body.data.id}`).expect(200);
    const product = await request(app).get(`/products/${productId}`).expect(200);
    assert.equal(product.body.data.stock, 3);
  });
});

describe("Transacciones", () => {
  async function seedSale(app: ReturnType<typeof makeApp>["app"]) {
    const { productId } = await seedCatalog(app);
    const sale = await request(app).post("/sales").send({
      userId: "cliente1", items: [{ productId, quantity: 1 }], shippingAddress: address,
    }).expect(201);
    return sale.body.data.id as string;
  }

  it("calcula el reparto 80/20 y al aprobarse marca la venta como pagada", async () => {
    const { app } = makeApp();
    const saleId = await seedSale(app);
    const tx = await request(app).post("/transactions").send({
      saleId, amount: 4850, method: "card", status: "approved", reference: "AUT-1",
    }).expect(201);
    assert.equal(tx.body.data.artisanShare, 3880);
    assert.equal(tx.body.data.platformShare, 970);
    assert.equal(tx.body.data.userId, "cliente1");
    assert.equal(tx.body.data.currency, "MXN");

    const sale = await request(app).get(`/sales/${saleId}`).expect(200);
    assert.equal(sale.body.data.status, "paid");

    const filtered = await request(app).get(`/transactions?saleId=${saleId}`).expect(200);
    assert.equal(filtered.body.data.length, 1);
  });

  it("estado por defecto pending; actualizar el monto recalcula el reparto", async () => {
    const { app } = makeApp();
    const saleId = await seedSale(app);
    const tx = await request(app).post("/transactions").send({ saleId, amount: 1000, method: "oxxo" }).expect(201);
    assert.equal(tx.body.data.status, "pending");
    const updated = await request(app).put(`/transactions/${tx.body.data.id}`).send({ amount: 2000 }).expect(200);
    assert.equal(updated.body.data.artisanShare, 1600);
    assert.equal(updated.body.data.platformShare, 400);
    await request(app).delete(`/transactions/${tx.body.data.id}`).expect(200);
    await request(app).delete(`/transactions/${tx.body.data.id}`).expect(404);
  });

  it("monto mayor al total o venta inexistente: 400; venta cancelada: 409", async () => {
    const { app } = makeApp();
    const saleId = await seedSale(app);
    const tooMuch = await request(app).post("/transactions").send({ saleId, amount: 999999, method: "card" }).expect(400);
    assert.equal(tooMuch.body.error.details[0].field, "amount");
    const noSale = await request(app).post("/transactions").send({ saleId: "no-existe", amount: 10, method: "card" }).expect(400);
    assert.equal(noSale.body.error.details[0].field, "saleId");

    await request(app).put(`/sales/${saleId}`).send({ status: "cancelled" }).expect(200);
    await request(app).post("/transactions").send({ saleId, amount: 10, method: "card" }).expect(409);
  });
});

describe("Seguridad (REQUIRE_AUTH=true)", () => {
  it("el catálogo es público, pero escribir exige la clave de administrador", async () => {
    const { app } = makeApp({ requireAuth: true });
    await request(app).get("/products").expect(200);
    const noKey = await request(app).post("/artisans").send(artisanBody).expect(401);
    assert.equal(noKey.body.error.code, "UNAUTHENTICATED");
    const client = await request(app).post("/artisans").set("Authorization", "Bearer token-cliente1").send(artisanBody).expect(403);
    assert.equal(client.body.error.code, "FORBIDDEN");
    await request(app).post("/artisans").set("x-api-key", ADMIN_KEY).send(artisanBody).expect(201);
  });

  it("clave o token inválidos: 401 aunque la API esté abierta", async () => {
    const { app } = makeApp();
    await request(app).get("/products").set("x-api-key", "equivocada").expect(401);
    await request(app).get("/products").set("Authorization", "Bearer basura").expect(401);
    await request(app).get("/products").set("Authorization", "Token abc").expect(401);
  });

  it("cada cliente solo ve y crea lo suyo", async () => {
    const { app } = makeApp({ requireAuth: true });
    const admin = (r: request.Test) => r.set("x-api-key", ADMIN_KEY);
    const artisan = await admin(request(app).post("/artisans")).send(artisanBody).expect(201);
    const product = await admin(request(app).post("/products")).send({
      name: "Huipil", category: "huipiles-blusas", price: 100, stock: 5, artisanId: artisan.body.data.id,
    }).expect(201);

    // El cliente crea su perfil: el id siempre es su UID.
    const profile = await request(app).post("/users").set("Authorization", "Bearer token-ana")
      .send({ name: "Ana", lastName: "López", email: "ana@correo.com", phone: "5512345678" }).expect(201);
    assert.equal(profile.body.data.id, "ana");
    await request(app).post("/users").set("Authorization", "Bearer token-beto")
      .send({ name: "Beto", lastName: "Ruiz", email: "beto@correo.com", phone: "5512345679" }).expect(201);

    await request(app).get("/users").set("Authorization", "Bearer token-ana").expect(403);
    await request(app).get("/users/beto").set("Authorization", "Bearer token-ana").expect(403);
    await request(app).get("/users/ana").set("Authorization", "Bearer token-ana").expect(200);

    const items = [{ productId: product.body.data.id, quantity: 1 }];
    await request(app).post("/sales").set("Authorization", "Bearer token-ana")
      .send({ userId: "beto", items, shippingAddress: address }).expect(403);
    const sale = await request(app).post("/sales").set("Authorization", "Bearer token-ana")
      .send({ userId: "ana", items, shippingAddress: address }).expect(201);
    await admin(request(app).post("/sales")).send({ userId: "beto", items, shippingAddress: address }).expect(201);

    const anaSales = await request(app).get("/sales").set("Authorization", "Bearer token-ana").expect(200);
    assert.equal(anaSales.body.data.length, 1);
    await request(app).get(`/sales/${sale.body.data.id}`).set("Authorization", "Bearer token-beto").expect(403);
    await request(app).get("/sales?userId=beto").set("Authorization", "Bearer token-ana").expect(403);
    await request(app).put(`/sales/${sale.body.data.id}`).set("Authorization", "Bearer token-ana")
      .send({ status: "shipped" }).expect(403);
    await request(app).get("/sales").expect(401);
  });
});
