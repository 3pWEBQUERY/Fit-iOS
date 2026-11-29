import { ApiError, authenticate, handle, json } from "@/lib/api/http";
import { getChallenge } from "@/lib/community";
import { isUuid } from "@/lib/uuid";

/** Challenge mit Rangliste. */
export const GET = handle<RouteContext<"/api/v1/challenges/[id]">>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const challenge = isUuid(id) ? await getChallenge(auth.user.id, id) : null;
  if (!challenge) throw new ApiError(404, "not_found", "Challenge nicht gefunden.");
  return json({ challenge });
});
