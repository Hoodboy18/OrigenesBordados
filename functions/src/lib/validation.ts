/**
 * Validador de datos de entrada.
 * Cada colección describe sus campos con FieldSpec; de esa misma descripción
 * se generan los mensajes de error y la documentación Swagger, así nunca se desfasan.
 */
import { Errors, FieldIssue } from "./http";

export type FieldType = "string" | "number" | "integer" | "boolean" | "array" | "object";

export interface FieldSpec {
  type: FieldType;
  /** Nombre del campo en español, para los mensajes. */
  label: string;
  description: string;
  required?: boolean;
  nullable?: boolean;
  example?: unknown;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  /** Mensaje cuando el texto no cumple el patrón. */
  patternMessage?: string;
  format?: "email" | "uri";
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
  /** El número debe ser estrictamente mayor que este valor. */
  exclusiveMinimum?: number;
  items?: FieldSpec;
  minItems?: number;
  maxItems?: number;
  properties?: Schema;
}

export type Schema = Record<string, FieldSpec>;

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Valida y limpia el cuerpo de una petición.
 * - `partial: false` (crear): exige los campos obligatorios y aplica valores por defecto.
 * - `partial: true` (actualizar): solo valida los campos enviados.
 * Lanza VALIDATION_ERROR con el detalle de cada campo.
 */
export function validateBody(schema: Schema, input: unknown, options: { partial: boolean }): Record<string, unknown> {
  if (!isPlainObject(input)) {
    throw Errors.field("body", "El cuerpo debe ser un objeto JSON, por ejemplo { \"name\": \"...\" }.");
  }
  if (options.partial && Object.keys(input).length === 0) {
    throw Errors.field("body", "Envía al menos un campo para actualizar.");
  }
  const issues: FieldIssue[] = [];
  const value = validateObject(schema, input, "", options.partial, issues);
  if (issues.length > 0) throw Errors.validation(issues);
  return value;
}

function validateObject(
  schema: Schema,
  input: Record<string, unknown>,
  prefix: string,
  partial: boolean,
  issues: FieldIssue[],
): Record<string, unknown> {
  const output: Record<string, unknown> = {};

  for (const key of Object.keys(input)) {
    if (!(key in schema)) {
      issues.push({ field: prefix + key, message: "Este campo no está permitido." });
    }
  }

  for (const [key, spec] of Object.entries(schema)) {
    const path = prefix + key;
    const raw = input[key];

    if (raw === undefined) {
      if (partial) continue;
      if (spec.required) {
        issues.push({ field: path, message: `${spec.label} es obligatorio.` });
      } else if (spec.default !== undefined) {
        output[key] = structuredClone(spec.default);
      }
      continue;
    }

    const checked = validateValue(spec, raw, path, issues);
    if (checked !== undefined) output[key] = checked;
  }
  return output;
}

function validateValue(spec: FieldSpec, raw: unknown, path: string, issues: FieldIssue[]): unknown {
  const label = spec.label;

  if (raw === null) {
    if (spec.nullable) return null;
    issues.push({ field: path, message: `${label} no puede ser nulo.` });
    return undefined;
  }

  switch (spec.type) {
  case "string": {
    if (typeof raw !== "string") {
      issues.push({ field: path, message: `${label} debe ser texto.` });
      return undefined;
    }
    const text = raw.trim();
    if (text.length === 0 && spec.required) {
      issues.push({ field: path, message: `${label} no puede estar vacío.` });
      return undefined;
    }
    if (spec.minLength !== undefined && text.length < spec.minLength) {
      issues.push({ field: path, message: `${label} debe tener al menos ${spec.minLength} caracteres.` });
      return undefined;
    }
    if (spec.maxLength !== undefined && text.length > spec.maxLength) {
      issues.push({ field: path, message: `${label} debe tener como máximo ${spec.maxLength} caracteres.` });
      return undefined;
    }
    if (spec.enum && !spec.enum.includes(text)) {
      issues.push({ field: path, message: `${label} debe ser uno de: ${spec.enum.join(", ")}.` });
      return undefined;
    }
    if (spec.format === "email" && !EMAIL_PATTERN.test(text)) {
      issues.push({ field: path, message: `${label} debe ser un correo válido, por ejemplo nombre@correo.com.` });
      return undefined;
    }
    if (spec.format === "uri" && !isHttpUrl(text)) {
      issues.push({ field: path, message: `${label} debe ser una URL que empiece con https://.` });
      return undefined;
    }
    if (spec.pattern && !spec.pattern.test(text)) {
      issues.push({ field: path, message: spec.patternMessage ?? `${label} no tiene un formato válido.` });
      return undefined;
    }
    return text;
  }

  case "number":
  case "integer": {
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      issues.push({ field: path, message: `${label} debe ser un número.` });
      return undefined;
    }
    if (spec.type === "integer" && !Number.isInteger(raw)) {
      issues.push({ field: path, message: `${label} debe ser un número entero.` });
      return undefined;
    }
    if (spec.exclusiveMinimum !== undefined && raw <= spec.exclusiveMinimum) {
      issues.push({ field: path, message: `${label} debe ser mayor que ${spec.exclusiveMinimum}.` });
      return undefined;
    }
    if (spec.minimum !== undefined && raw < spec.minimum) {
      issues.push({ field: path, message: `${label} debe ser mayor o igual que ${spec.minimum}.` });
      return undefined;
    }
    if (spec.maximum !== undefined && raw > spec.maximum) {
      issues.push({ field: path, message: `${label} debe ser menor o igual que ${spec.maximum}.` });
      return undefined;
    }
    return raw;
  }

  case "boolean":
    if (typeof raw !== "boolean") {
      issues.push({ field: path, message: `${label} debe ser true o false.` });
      return undefined;
    }
    return raw;

  case "array": {
    if (!Array.isArray(raw)) {
      issues.push({ field: path, message: `${label} debe ser una lista.` });
      return undefined;
    }
    if (spec.minItems !== undefined && raw.length < spec.minItems) {
      issues.push({ field: path, message: `${label} debe tener al menos ${spec.minItems} elemento(s).` });
      return undefined;
    }
    if (spec.maxItems !== undefined && raw.length > spec.maxItems) {
      issues.push({ field: path, message: `${label} debe tener como máximo ${spec.maxItems} elementos.` });
      return undefined;
    }
    const itemSpec = spec.items;
    if (!itemSpec) return raw;
    const before = issues.length;
    const items = raw.map((item, index) => validateValue(itemSpec, item, `${path}[${index}]`, issues));
    return issues.length === before ? items : undefined;
  }

  case "object": {
    if (!isPlainObject(raw)) {
      issues.push({ field: path, message: `${label} debe ser un objeto.` });
      return undefined;
    }
    const before = issues.length;
    const nested = validateObject(spec.properties ?? {}, raw, `${path}.`, false, issues);
    return issues.length === before ? nested : undefined;
  }
  }
}

function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Construye un objeto de ejemplo a partir de los `example` de cada campo (para Swagger y Postman). */
export function exampleFor(schema: Schema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(schema)) {
    const value = exampleValue(spec);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function exampleValue(spec: FieldSpec): unknown {
  if (spec.example !== undefined) return spec.example;
  if (spec.type === "object" && spec.properties) return exampleFor(spec.properties);
  if (spec.type === "array" && spec.items) {
    const item = exampleValue(spec.items);
    return item === undefined ? [] : [item];
  }
  return spec.default;
}
