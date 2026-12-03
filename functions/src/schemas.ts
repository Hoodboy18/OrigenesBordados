/**
 * Campos de cada colección de Firestore.
 * De aquí salen las validaciones, los mensajes de error y la documentación Swagger.
 */
import { FieldSpec, Schema } from "./lib/validation";

// MARK: - Catálogos
export const MEXICAN_STATES = [
  "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua",
  "Ciudad de México", "Coahuila", "Colima", "Durango", "Estado de México", "Guanajuato", "Guerrero",
  "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit", "Nuevo León", "Oaxaca", "Puebla",
  "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco", "Tamaulipas",
  "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
] as const;

/** Categorías del documento de contexto (clave → nombre que ve el usuario). */
export const CATEGORIES = {
  "huipiles-blusas": "Huipiles & Blusas",
  "rebozos-sarapes": "Rebozos & Sarapes",
  "accesorios-quechquemitl": "Accesorios & Quechquémitl",
  "textiles-hogar": "Textiles del Hogar",
} as const;

export const BADGES = ["nuevo", "exclusivo"] as const;
export const SALE_STATUSES = ["pending", "paid", "shipped", "delivered", "cancelled"] as const;
export const PAYMENT_METHODS = ["card", "transfer", "cash", "oxxo"] as const;
export const TRANSACTION_STATUSES = ["pending", "approved", "rejected", "refunded"] as const;

/** Porcentaje del precio que regresa al artesano (comercio justo). */
export const ARTISAN_SHARE = 0.8;

// MARK: - Campos reutilizables
const NAME_PATTERN = /^[\p{L}][\p{L} .'-]*$/u;

const personName = (label: string, example: string): FieldSpec => ({
  type: "string", label, required: true, minLength: 2, maxLength: 60, example,
  pattern: NAME_PATTERN, patternMessage: `${label} solo puede tener letras, espacios, puntos o guiones.`,
  description: `${label} del cliente.`,
});

const stateField = (required: boolean, description: string): FieldSpec => ({
  type: "string", label: "El estado", required, enum: MEXICAN_STATES, example: "Chiapas", description,
});

// MARK: - users (perfil del cliente; el id es el UID de Firebase Auth)
export const userCreateSchema: Schema = {
  id: {
    type: "string", label: "El id", maxLength: 128, pattern: /^[A-Za-z0-9_-]+$/,
    patternMessage: "El id solo puede tener letras, números, guiones y guiones bajos.",
    example: "Xy12AbCdEf34GhIjKl56MnOp7890",
    description: "UID del usuario en Firebase Auth. Si no se envía, se genera uno.",
  },
  name: personName("El nombre", "María"),
  lastName: personName("Los apellidos", "De la Cruz Pérez"),
  email: {
    type: "string", label: "El correo", required: true, format: "email", maxLength: 120,
    example: "maria@correo.com", description: "Correo electrónico del cliente.",
  },
  phone: {
    type: "string", label: "El teléfono", required: true, pattern: /^\d{10}$/,
    patternMessage: "El teléfono debe tener exactamente 10 dígitos, sin espacios ni lada.",
    example: "5512345678", description: "Teléfono de México a 10 dígitos.",
  },
};
export const userUpdateSchema: Schema = omit(userCreateSchema, ["id"]);

// MARK: - artisans
export const artisanSchema: Schema = {
  name: {
    type: "string", label: "El nombre", required: true, minLength: 2, maxLength: 100,
    example: "María de la Cruz Pérez", description: "Nombre completo del artesano o la artesana.",
  },
  state: stateField(true, "Estado de la República donde vive."),
  region: { type: "string", label: "La región", maxLength: 120, example: "Los Altos, Chiapas", description: "Región." },
  community: { type: "string", label: "La comunidad", maxLength: 120, example: "San Juan Chamula", description: "Comunidad." },
  technique: {
    type: "string", label: "La técnica", required: true, minLength: 2, maxLength: 80,
    example: "Telar de cintura", description: "Técnica textil principal.",
  },
  specialty: {
    type: "string", label: "La especialidad", maxLength: 120,
    example: "Telar de cintura tzotzil", description: "Especialidad o pieza característica.",
  },
  bio: {
    type: "string", label: "La biografía", maxLength: 2000,
    example: "Maestra artesana con más de 30 años tejiendo los códigos visuales de su comunidad tzotzil.",
    description: "Historia del artesano.",
  },
  imageUrl: {
    type: "string", label: "La foto", format: "uri", maxLength: 500,
    example: "https://example.com/artesanas/maria.jpg", description: "URL de la foto.",
  },
  yearsOfExperience: {
    type: "integer", label: "Los años de oficio", minimum: 0, maximum: 100, example: 32,
    description: "Años de experiencia en el oficio.",
  },
};

// MARK: - products
export const productSchema: Schema = {
  name: {
    type: "string", label: "El nombre", required: true, minLength: 2, maxLength: 120,
    example: "Huipil de gala de San Juan Chamula", description: "Nombre de la pieza.",
  },
  description: {
    type: "string", label: "La descripción", maxLength: 2000,
    example: "Huipil tejido en telar de cintura con brocado de lana teñida con tintes naturales.",
    description: "Descripción de la pieza.",
  },
  category: {
    type: "string", label: "La categoría", required: true, enum: Object.keys(CATEGORIES),
    example: "huipiles-blusas",
    description: "Categoría: " + Object.entries(CATEGORIES).map(([k, v]) => `\`${k}\` (${v})`).join(", ") + ".",
  },
  badge: {
    type: "string", label: "La insignia", enum: BADGES, nullable: true, default: null, example: "nuevo",
    description: "Insignia de la pieza: `nuevo`, `exclusivo` o `null`.",
  },
  price: {
    type: "number", label: "El precio", required: true, exclusiveMinimum: 0, maximum: 1000000, example: 4850,
    description: "Precio en pesos mexicanos (MXN).",
  },
  stock: {
    type: "integer", label: "Las existencias", required: true, minimum: 0, maximum: 100000, example: 3,
    description: "Piezas disponibles.",
  },
  artisanId: {
    type: "string", label: "El artesano", required: true, maxLength: 128, example: "ARTISAN_ID",
    description: "Id del artesano que hizo la pieza (debe existir en `artisans`).",
  },
  technique: { type: "string", label: "La técnica", maxLength: 80, example: "Telar de cintura", description: "Técnica." },
  state: stateField(false, "Estado de origen de la pieza."),
  images: {
    type: "array", label: "Las fotos", maxItems: 5, default: [],
    items: { type: "string", label: "La foto", format: "uri", maxLength: 500, description: "URL de una foto." },
    example: ["https://example.com/piezas/huipil-1.jpg"], description: "Hasta 5 fotos de la pieza.",
  },
  isActive: {
    type: "boolean", label: "Activa", default: true, example: true,
    description: "Si la pieza se muestra y se puede vender.",
  },
};

// MARK: - sales
export const shippingAddressSpec: FieldSpec = {
  type: "object", label: "La dirección de envío", required: true, description: "Dirección de entrega.",
  properties: {
    street: { type: "string", label: "La calle", required: true, minLength: 2, maxLength: 120, example: "Av. Juárez", description: "Calle." },
    number: { type: "string", label: "El número", required: true, maxLength: 20, example: "123", description: "Número exterior." },
    interior: { type: "string", label: "El interior", maxLength: 20, example: "4B", description: "Número interior (opcional)." },
    neighborhood: { type: "string", label: "La colonia", required: true, minLength: 2, maxLength: 120, example: "Centro", description: "Colonia." },
    postalCode: {
      type: "string", label: "El código postal", required: true, pattern: /^\d{5}$/,
      patternMessage: "El código postal debe tener 5 dígitos.", example: "06000", description: "Código postal.",
    },
    city: { type: "string", label: "La ciudad", required: true, minLength: 2, maxLength: 120, example: "Ciudad de México", description: "Ciudad o municipio." },
    state: stateField(true, "Estado."),
    references: { type: "string", label: "Las referencias", maxLength: 200, example: "Portón verde", description: "Referencias (opcional)." },
  },
};

export const saleCreateSchema: Schema = {
  userId: {
    type: "string", label: "El cliente", required: true, maxLength: 128, example: "USER_ID",
    description: "Id del cliente que compra (debe existir en `users`).",
  },
  items: {
    type: "array", label: "Las piezas", required: true, minItems: 1, maxItems: 50,
    description: "Piezas compradas. El precio y el total los calcula la API con el precio real de cada pieza.",
    items: {
      type: "object", label: "La pieza", description: "Pieza y cantidad.",
      properties: {
        productId: { type: "string", label: "La pieza", required: true, maxLength: 128, example: "PRODUCT_ID", description: "Id de la pieza." },
        quantity: { type: "integer", label: "La cantidad", required: true, minimum: 1, maximum: 100, example: 1, description: "Cantidad." },
      },
    },
  },
  shippingAddress: shippingAddressSpec,
  notes: { type: "string", label: "Las notas", maxLength: 500, example: "Es para regalo", description: "Notas del pedido (opcional)." },
};

export const saleUpdateSchema: Schema = {
  status: {
    type: "string", label: "El estado del pedido", enum: SALE_STATUSES, example: "shipped",
    description: "`pending`, `paid`, `shipped`, `delivered` o `cancelled`. Al cancelar se devuelven las existencias.",
  },
  shippingAddress: { ...shippingAddressSpec, required: false },
  notes: saleCreateSchema.notes,
};

// MARK: - transactions
export const transactionCreateSchema: Schema = {
  saleId: {
    type: "string", label: "La venta", required: true, maxLength: 128, example: "SALE_ID",
    description: "Id de la venta que se paga (debe existir en `sales`).",
  },
  amount: {
    type: "number", label: "El monto", required: true, exclusiveMinimum: 0, maximum: 10000000, example: 4850,
    description: "Monto pagado en MXN. No puede ser mayor que el total de la venta.",
  },
  method: {
    type: "string", label: "El método de pago", required: true, enum: PAYMENT_METHODS, example: "card",
    description: "`card`, `transfer`, `cash` u `oxxo`.",
  },
  status: {
    type: "string", label: "El estado del pago", enum: TRANSACTION_STATUSES, default: "pending", example: "approved",
    description: "`pending`, `approved`, `rejected` o `refunded`. Al aprobarse, la venta pasa a `paid`.",
  },
  reference: {
    type: "string", label: "La referencia", maxLength: 100, example: "AUT-778899",
    description: "Folio o referencia del pago (opcional).",
  },
};
export const transactionUpdateSchema: Schema = omit(transactionCreateSchema, ["saleId", "status"]);
transactionUpdateSchema.status = { ...transactionCreateSchema.status, default: undefined };

// MARK: - Campos que solo agrega la API (para la documentación de respuestas)
const timestamps: Schema = {
  createdAt: { type: "string", label: "Creado", description: "Fecha de creación (ISO 8601).", example: "2026-11-30T18:00:00.000Z" },
  updatedAt: { type: "string", label: "Actualizado", description: "Fecha de la última actualización (ISO 8601).", example: "2026-11-30T18:00:00.000Z" },
};
const idField = (example: string): FieldSpec => ({ type: "string", label: "Id", description: "Id del documento en Firestore.", example });

export const responseExtras: Record<string, Schema> = {
  users: { id: idField("Xy12AbCdEf34GhIjKl56MnOp7890"), ...timestamps },
  artisans: { id: idField("ARTISAN_ID"), ...timestamps },
  products: { id: idField("PRODUCT_ID"), ...timestamps },
  sales: {
    id: idField("SALE_ID"),
    total: { type: "number", label: "Total", description: "Total de la venta en MXN (calculado por la API).", example: 4850 },
    currency: { type: "string", label: "Moneda", description: "Siempre `MXN`.", example: "MXN" },
    status: saleUpdateSchema.status,
    ...timestamps,
  },
  transactions: {
    id: idField("TRANSACTION_ID"),
    userId: { type: "string", label: "Cliente", description: "Cliente de la venta (se copia de la venta).", example: "USER_ID" },
    currency: { type: "string", label: "Moneda", description: "Siempre `MXN`.", example: "MXN" },
    artisanShare: { type: "number", label: "Parte del artesano", description: "80 % del monto (comercio justo).", example: 3880 },
    platformShare: { type: "number", label: "Parte de la plataforma", description: "20 % del monto.", example: 970 },
    ...timestamps,
  },
};

/** Cómo se ven las piezas dentro de una venta ya creada. */
export const saleItemResponseSpec: FieldSpec = {
  type: "object", label: "Pieza vendida", description: "Pieza con su precio al momento de la compra.",
  properties: {
    productId: { type: "string", label: "Pieza", description: "Id de la pieza.", example: "PRODUCT_ID" },
    name: { type: "string", label: "Nombre", description: "Nombre de la pieza al momento de la compra.", example: "Huipil de gala de San Juan Chamula" },
    artisanId: { type: "string", label: "Artesano", description: "Id del artesano.", example: "ARTISAN_ID" },
    unitPrice: { type: "number", label: "Precio unitario", description: "Precio en MXN al momento de la compra.", example: 4850 },
    quantity: { type: "integer", label: "Cantidad", description: "Cantidad.", example: 1 },
    subtotal: { type: "number", label: "Subtotal", description: "Precio por cantidad.", example: 4850 },
  },
};

function omit(schema: Schema, keys: string[]): Schema {
  const copy: Schema = {};
  for (const [key, spec] of Object.entries(schema)) {
    if (!keys.includes(key)) copy[key] = { ...spec };
  }
  return copy;
}
