"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminMutation } from "@/lib/admin/action";
import { getResource } from "@/lib/admin/resources";
import {
  delegate,
  findResourceRow,
  readFormValues,
  validateForm,
} from "@/lib/admin/resources/engine";
import { FieldError, type FormValues, type ResourceDef, type Row } from "@/lib/admin/resources/types";
import { removeMedia } from "@/lib/media";
import { isUuid } from "@/lib/uuid";

export type FormState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "error"; message: string; fieldErrors: Record<string, string>; values: FormValues };

export type ActionResult = { ok: boolean; message: string };

/** Welche Sync-Sperre eine Änderung an dieser Zeile braucht. */
function lockScope(resource: ResourceDef, row: Row | null): string | null | undefined {
  if (resource.scope === "none") return undefined;
  if (resource.scope === "global") return null;
  const userId = row?.userId;
  return typeof userId === "string" ? userId : null;
}

function ownerId(resource: ResourceDef, row: Row | null): string | null {
  if (resource.scope !== "user" && resource.scope !== "mixed") return null;
  return typeof row?.userId === "string" ? row.userId : null;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

/** Speichert das Formular einer Ressource (Anlegen oder Bearbeiten). */
export async function saveResource(
  slug: string,
  id: string | null,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const resource = getResource(slug);
  const form = resource?.form;
  if (!resource || !form || (id ? !resource.canEdit : !resource.canCreate)) {
    return { status: "error", message: "Diese Aktion ist nicht erlaubt.", fieldErrors: {}, values: {} };
  }
  const raw = readFormValues(form.fields, formData);
  const fail = (message: string, fieldErrors: Record<string, string> = {}): FormState => ({
    status: "error",
    message,
    fieldErrors,
    values: raw,
  });

  const validation = validateForm(form.fields, raw);
  if (!validation.ok) return fail("Bitte prüfe die markierten Felder.", validation.fieldErrors);
  const values = validation.values;

  const existing = id ? await findResourceRow(resource, id, form.include) : null;
  if (id && !existing) return fail("Der Datensatz wurde nicht gefunden.");

  const imageFields = form.fields.filter((field) => field.type === "image").map((field) => field.name);
  const replacedImages: string[] = [];
  let savedId: string;

  try {
    savedId = await adminMutation({
      action: `${resource.model}.${id ? "update" : "create"}`,
      entityType: resource.model,
      lockUserId: lockScope(resource, existing),
      run: async (tx) => {
        const current = id ? await findResourceRow(resource, id, form.include, tx) : null;
        if (id && !current) throw new FieldError("", "Der Datensatz wurde nicht gefunden.");
        const data = await form.toData(values, { tx, existing: current });

        for (const name of imageFields) {
          const nextId = values[name] as string | null;
          const previousId = (current?.[name] as string | null | undefined) ?? null;
          if (nextId === previousId) continue;
          if (nextId) {
            const media = await tx.media.findUnique({ where: { id: nextId } });
            if (!media || media.deletedAt || media.status !== "READY") {
              throw new FieldError(name, "Das Bild ist nicht verfügbar. Bitte lade es erneut hoch.");
            }
            // Bild der Zeile zuordnen, damit die Eigentümerin es in der App sieht.
            const owner = ownerId(resource, current);
            await tx.media.update({
              where: { id: nextId },
              data: {
                access: owner ? "PRIVATE" : (form.imageAccess ?? "AUTHENTICATED"),
                userId: owner ?? media.userId,
              },
            });
          }
          if (previousId) replacedImages.push(previousId);
        }

        const model = delegate(tx, resource.model);
        const saved = id
          ? await model.update({ where: { id }, data })
          : await model.create({ data: { id: randomUUID(), ...data } });
        return {
          result: saved.id,
          entityId: saved.id,
          targetUserId: ownerId(resource, saved),
          summary: `${resource.singular} «${resource.title(saved)}» ${id ? "geändert" : "angelegt"}`,
          before: current,
          after: saved,
        };
      },
    });
  } catch (error) {
    if (error instanceof FieldError) {
      return fail(
        error.field ? "Bitte prüfe die markierten Felder." : error.message,
        error.field ? { [error.field]: error.message } : {},
      );
    }
    if (isUniqueViolation(error)) {
      return fail("Ein Datensatz mit diesen Angaben existiert bereits.");
    }
    throw error;
  }

  // Ersetzte oder entfernte Bilder erst nach erfolgreichem Speichern löschen.
  for (const mediaId of replacedImages) await removeMedia(mediaId);

  revalidatePath("/admin", "layout");
  if (!id) redirect(`/admin/${slug}/${savedId}?gespeichert=1`);
  return { status: "success", message: "Änderungen gespeichert." };
}

async function loadRow(slug: string, id: string) {
  const resource = getResource(slug);
  if (!resource || !isUuid(id)) return null;
  const row = await findResourceRow(resource, id);
  return row ? { resource, row } : null;
}

/** Löscht einen Datensatz (Soft Delete, wo die Tabelle es vorsieht). */
export async function deleteResource(slug: string, id: string): Promise<ActionResult> {
  const loaded = await loadRow(slug, id);
  if (!loaded || !loaded.resource.canDelete) {
    return { ok: false, message: "Der Datensatz wurde nicht gefunden." };
  }
  const { resource, row } = loaded;
  await adminMutation({
    action: `${resource.model}.delete`,
    entityType: resource.model,
    lockUserId: lockScope(resource, row),
    run: async (tx) => {
      const model = delegate(tx, resource.model);
      const now = new Date();
      if (resource.softDelete) {
        if (resource.softDeleteCascade) await resource.softDeleteCascade(tx, row, now);
        else await model.update({ where: { id }, data: { deletedAt: now } });
      } else {
        await model.delete({ where: { id } });
      }
      return {
        result: null,
        entityId: id,
        targetUserId: ownerId(resource, row),
        summary: `${resource.singular} «${resource.title(row)}» gelöscht`,
        before: row,
      };
    },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: `${resource.singular} gelöscht.` };
}

/** Macht ein Soft Delete rückgängig. */
export async function restoreResource(slug: string, id: string): Promise<ActionResult> {
  const loaded = await loadRow(slug, id);
  if (!loaded || !loaded.resource.softDelete || !loaded.resource.canDelete) {
    return { ok: false, message: "Der Datensatz wurde nicht gefunden." };
  }
  const { resource, row } = loaded;
  await adminMutation({
    action: `${resource.model}.restore`,
    entityType: resource.model,
    lockUserId: lockScope(resource, row),
    run: async (tx) => {
      const restored = await delegate(tx, resource.model).update({
        where: { id },
        data: { deletedAt: null },
      });
      return {
        result: null,
        entityId: id,
        targetUserId: ownerId(resource, row),
        summary: `${resource.singular} «${resource.title(row)}» wiederhergestellt`,
        before: row,
        after: restored,
      };
    },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: `${resource.singular} wiederhergestellt.` };
}

/** Führt eine in der Ressource definierte Zeilenaktion aus (z. B. Ausblenden). */
export async function runRowAction(slug: string, key: string, id: string): Promise<ActionResult> {
  const loaded = await loadRow(slug, id);
  const action = loaded?.resource.rowActions?.find((item) => item.key === key);
  if (!loaded || !action || (action.visible && !action.visible(loaded.row))) {
    return { ok: false, message: "Diese Aktion ist hier nicht möglich." };
  }
  const { resource, row } = loaded;
  await adminMutation({
    action: `${resource.model}.${key}`,
    entityType: resource.model,
    lockUserId: lockScope(resource, row),
    run: async (tx, admin) => {
      await action.run(tx, row, { adminUserId: admin.admin.id, now: new Date() });
      const after = await findResourceRow(resource, id, undefined, tx);
      return {
        result: null,
        entityId: id,
        targetUserId: ownerId(resource, row) ?? (typeof row.userId === "string" ? row.userId : null),
        summary: action.summary(row),
        before: row,
        after,
      };
    },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Erledigt." };
}
