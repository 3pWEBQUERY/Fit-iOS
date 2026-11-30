import { ApiError, authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { resolveToday, respondToDuel, todayQuerySchema } from "@/lib/duels";
import { notifyDuelAccepted } from "@/lib/push/notify";
import { isUuid } from "@/lib/uuid";

/** Nimmt eine Herausforderung an. Danach läuft der Wettkampf. */
export const POST = handle<RouteContext<"/api/v1/duels/[id]/accept">>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const query = parseQuery(request, todayQuerySchema);
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Wettkampf nicht gefunden.");
  const duel = await respondToDuel(auth.user.id, id, "accept", resolveToday(query.today));
  notifyDuelAccepted({ id: duel.id, creatorId: duel.creator.user.id, opponentId: auth.user.id });
  return json({ duel });
});
