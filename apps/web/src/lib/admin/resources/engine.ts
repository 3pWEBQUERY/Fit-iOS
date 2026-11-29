import { z } from "zod";
import { db, type Db, type Tx } from "@/lib/db";
import { daySchema, formatDay, parseDay } from "@/lib/dates";
import { PAGE_SIZE, type ListParams } from "@/lib/admin/list-params";
import type {
  FieldDef,
  FormValues,
  ParsedValues,
  ResourceDef,
  Row,
} from "@/lib/admin/resources/types";

type Delegate = {
  findMany: (args: Record<string, unknown>) => Promise<Row[]>;
  findFirst: (args: Record<string, unknown>) => Promise<Row | null>;
  findUnique: (args: Record<string, unknown>) => Promise<Row | null>;
  count: (args: Record<string, unknown>) => Promise<number>;
  create: (args: Record<string, unknown>) => Promise<Row>;
  update: (args: Record<string, unknown>) => Promise<Row>;
  delete: (args: Record<string, unknown>) => Promise<Row>;
};

/** Prisma-Delegate einer Ressource (für die generischen Admin-Abfragen). */
export function delegate(client: Db | Tx, model: string): Delegate {
  const candidate = (client as unknown as Record<string, Delegate | undefined>)[model];
  if (!candidate) throw new Error(`Unbekanntes Modell: ${model}`);
  return candidate;
}

export type DeletedFilter = "active" | "deleted" | "all";

export function deletedFilter(resource: ResourceDef, params: ListParams): DeletedFilter {
  if (!resource.softDelete) return "all";
  const value = params.filters.deleted;
  return value === "deleted" || value === "all" ? value : "active";
}

function buildWhere(resource: ResourceDef, params: ListParams): Record<string, unknown> {
  const conditions: Record<string, unknown>[] = [];
  if (resource.baseWhere) conditions.push(resource.baseWhere);

  const deleted = deletedFilter(resource, params);
  if (resource.softDelete && deleted === "active") conditions.push({ deletedAt: null });
  if (resource.softDelete && deleted === "deleted") conditions.push({ deletedAt: { not: null } });

  if (params.q && resource.list.search) conditions.push(resource.list.search.where(params.q));

  for (const filter of resource.list.filters) {
    const value = params.filters[filter.name];
    if (!value) continue;
    const condition = filter.where(value);
    if (condition) conditions.push(condition);
  }
  return conditions.length > 0 ? { AND: conditions } : {};
}

export type ListResult = {
  rows: Row[];
  total: number;
  page: number;
  pageCount: number;
  sort: { key: string; dir: "asc" | "desc" };
};

/** Serverseitig gefilterte, sortierte und paginierte Liste einer Ressource. */
export async function listResource(resource: ResourceDef, params: ListParams): Promise<ListResult> {
  const where = buildWhere(resource, params);
  const sortKey =
    params.sort && resource.list.sorts[params.sort] ? params.sort : resource.list.defaultSort.key;
  const dir = params.sort && resource.list.sorts[params.sort] ? params.dir : resource.list.defaultSort.dir;
  const orderBy = resource.list.sorts[sortKey](dir);

  const model = delegate(db, resource.model);
  const total = await model.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(params.page, pageCount);
  const rows = await model.findMany({
    where,
    orderBy: [...(Array.isArray(orderBy) ? orderBy : [orderBy]), { id: "asc" }],
    include: resource.list.include,
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  return { rows, total, page, pageCount, sort: { key: sortKey, dir } };
}

export async function findResourceRow(
  resource: ResourceDef,
  id: string,
  include?: Record<string, unknown>,
  client: Db | Tx = db,
): Promise<Row | null> {
  return delegate(client, resource.model).findFirst({
    where: resource.baseWhere ? { AND: [{ id }, resource.baseWhere] } : { id },
    include,
  });
}

// ───────────────────────── Formulare ─────────────────────────

const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim().length === 0 ? null : value;

function fieldSchema(field: FieldDef): z.ZodType {
  const requiredMessage = `${field.label} ist ein Pflichtfeld.`;
  // Leere Pflichtfelder meldet `validateForm` vorab mit einer klaren Meldung.
  const optional = <T extends z.ZodType>(schema: T) =>
    field.required ? z.preprocess(emptyToNull, schema) : z.preprocess(emptyToNull, schema.nullable());

  switch (field.type) {
    case "text":
    case "textarea":
    case "markdown": {
      const max = field.maxLength ?? (field.type === "text" ? 200 : 20_000);
      let schema = z
        .string({ error: requiredMessage })
        .trim()
        .max(max, `${field.label}: höchstens ${max} Zeichen.`);
      if (field.type === "text" && field.pattern) {
        schema = schema.regex(new RegExp(`^(?:${field.pattern})$`), `${field.label} hat ein ungültiges Format.`);
      }
      return optional(field.required ? schema.min(1, requiredMessage) : schema);
    }
    case "number": {
      let schema = z.coerce.number({ error: `${field.label} muss eine Zahl sein.` });
      if (field.integer) schema = schema.int(`${field.label} muss eine ganze Zahl sein.`);
      if (field.min !== undefined) schema = schema.min(field.min, `${field.label}: mindestens ${field.min}.`);
      if (field.max !== undefined) schema = schema.max(field.max, `${field.label}: höchstens ${field.max}.`);
      // Dezimalkomma akzeptieren.
      const normalized = z.preprocess(
        (value) => (typeof value === "string" ? value.replace(",", ".") : value),
        schema,
      );
      return optional(normalized);
    }
    case "date":
      return optional(daySchema.transform((value) => parseDay(value)));
    case "datetime":
      return optional(
        z
          .string()
          .refine((value) => parseZurichLocal(value) !== null, `${field.label} ist kein gültiger Zeitpunkt.`)
          .transform((value) => parseZurichLocal(value) as Date),
      );
    case "select": {
      const values = field.options.map((option) => option.value);
      return optional(
        z.string().refine((value) => values.includes(value), `${field.label}: ungültige Auswahl.`),
      );
    }
    case "multiselect": {
      const values = field.options.map((option) => option.value);
      return z.array(z.string().refine((value) => values.includes(value))).default([]);
    }
    case "boolean":
      return z.boolean().default(false);
    case "lines":
      return z
        .array(z.string().trim().min(1).max(500))
        .max(field.maxItems ?? 20, `${field.label}: zu viele Einträge.`)
        .default([]);
    case "image":
    case "food":
      return optional(z.uuid(`${field.label}: ungültige Auswahl.`));
  }
}

/** Liest die rohen Formularwerte passend zu den Felddefinitionen. */
export function readFormValues(fields: FieldDef[], formData: FormData): FormValues {
  const values: FormValues = {};
  for (const field of fields) {
    switch (field.type) {
      case "boolean":
        values[field.name] = formData.get(field.name) === "on";
        break;
      case "multiselect":
        values[field.name] = formData.getAll(field.name).map(String);
        break;
      case "lines":
        values[field.name] = String(formData.get(field.name) ?? "")
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0);
        break;
      default:
        values[field.name] = String(formData.get(field.name) ?? "");
    }
  }
  return values;
}

export type FormValidation =
  | { ok: true; values: ParsedValues }
  | { ok: false; fieldErrors: Record<string, string> };

export function validateForm(fields: FieldDef[], raw: FormValues): FormValidation {
  const shape: Record<string, z.ZodType> = {};
  const fieldErrors: Record<string, string> = {};
  for (const field of fields) {
    shape[field.name] = fieldSchema(field);
    const value = raw[field.name];
    const empty =
      value === null ||
      value === undefined ||
      (typeof value === "string" && value.trim().length === 0) ||
      (Array.isArray(value) && value.length === 0);
    if (field.required && empty && field.type !== "boolean") {
      fieldErrors[field.name] = `${field.label} ist ein Pflichtfeld.`;
    }
  }
  const result = z.object(shape).safeParse(raw);
  if (result.success && Object.keys(fieldErrors).length === 0) {
    return { ok: true, values: result.data as ParsedValues };
  }
  for (const issue of result.success ? [] : result.error.issues) {
    const name = String(issue.path[0] ?? "");
    if (name && !fieldErrors[name]) fieldErrors[name] = issue.message;
  }
  return { ok: false, fieldErrors };
}

// Hilfen für `toValues` in den Ressourcen-Definitionen.

export const text = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

export const day = (value: unknown): string => (value instanceof Date ? formatDay(value) : "");

/** Zeitpunkt für `<input type="datetime-local">` in Schweizer Zeit. */
export function dateTimeLocal(value: unknown): string {
  if (!(value instanceof Date)) return "";
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
  return parts.replace(" ", "T");
}

function zurichOffsetMs(at: Date): number {
  const wall = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(at);
  return new Date(`${wall.replace(" ", "T")}Z`).getTime() - at.getTime();
}

/**
 * Deutet einen Wert aus `<input type="datetime-local">` (ohne Zeitzone) als
 * Schweizer Zeit. Liefert `null` bei ungültiger Eingabe.
 */
export function parseZurichLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value);
  if (!match) return null;
  const [, year, month, dayOfMonth, hour, minute, second] = match;
  const guess = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(dayOfMonth),
    Number(hour),
    Number(minute),
    Number(second ?? 0),
  );
  if (Number.isNaN(guess)) return null;
  return new Date(guess - zurichOffsetMs(new Date(guess)));
}
