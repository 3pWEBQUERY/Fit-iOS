import { ApiError, authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { cancelDuel, getDuel, resolveToday, todayQuerySchema } from "@/lib/duels";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/duels/[id]">;

/** Ein eigener Wettkampf mit aktuellem Stand. */
export const GET = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const query = parseQuery(request, todayQuerySchema);
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Wettkampf nicht gefunden.");
  return json({ duel: await getDuel(auth.user.id, id, resolveToday(query.today)) });
});

/** Zieht eine noch unbeantwortete Herausforderung zurück. */
export const DELETE = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Wettkampf nicht gefunden.");
  await cancelDuel(auth.user.id, id);
  return new Response(null, { status: 204 });
});
