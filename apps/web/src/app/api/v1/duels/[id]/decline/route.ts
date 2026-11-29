import { ApiError, authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { resolveToday, respondToDuel, todayQuerySchema } from "@/lib/duels";
import { isUuid } from "@/lib/uuid";

/** Lehnt eine Herausforderung ab. */
export const POST = handle<RouteContext<"/api/v1/duels/[id]/decline">>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const query = parseQuery(request, todayQuerySchema);
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Wettkampf nicht gefunden.");
  return json({ duel: await respondToDuel(auth.user.id, id, "decline", resolveToday(query.today)) });
});
