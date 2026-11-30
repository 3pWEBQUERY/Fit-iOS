import { authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { pullChanges } from "@/lib/sync/pull";
import { pullQuerySchema } from "@/lib/sync/schemas";

/** Alle Änderungen seit `cursor`, inklusive Admin-Änderungen und Löschungen. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "pull", limitPerMinute: 120 });
  const query = parseQuery(request, pullQuerySchema);
  return json(await pullChanges(auth.user.id, query.cursor, query.limit));
});
