import { z } from "zod";
import { ApiError, authenticate, handle, json, readJson } from "@/lib/api/http";
import { db } from "@/lib/db";
import { saveFood } from "@/lib/foods";
import { lockScopeForWrite } from "@/lib/sync/lock";
import { foodSchema } from "@/lib/sync/schemas";
import { serializeFood } from "@/lib/sync/serialize";

const bodySchema = foodSchema.extend({ id: z.uuid() });

/**
 * Speichert ein eigenes Lebensmittel (source CUSTOM) oder einen
 * Open-Food-Facts-Snapshot (source OFF). Idempotent über die `id`.
 */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "food-write", limitPerMinute: 60 });
  const { id, ...input } = await readJson(request, bodySchema);

  const result = await db.$transaction(async (tx) => {
    await lockScopeForWrite(tx, input.source === "OFF" ? null : auth.user.id);
    return saveFood(tx, auth.user.id, id, input);
  });

  if (result.status === "deleted") {
    throw new ApiError(410, "deleted", "Dieses Lebensmittel wurde gelöscht.");
  }
  if (result.status === "rejected") {
    const status = result.code === "forbidden" ? 403 : result.code === "conflict" ? 409 : 422;
    throw new ApiError(status, result.code, result.message);
  }
  return json({ food: serializeFood(result.food) });
});
