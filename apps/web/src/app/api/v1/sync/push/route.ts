import { authenticate, handle, json, readJson } from "@/lib/api/http";
import { applyPush } from "@/lib/sync/push";
import { pushSchema } from "@/lib/sync/schemas";

/**
 * Nimmt einen Batch lokaler Änderungen entgegen. Idempotent über die `id`
 * jeder Zeile; `updatedAt` vergibt der Server.
 */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "push", limitPerMinute: 60 });
  const body = await readJson(request, pushSchema);
  const results = await applyPush(auth.user.id, body.changes);
  return json({ results });
});
