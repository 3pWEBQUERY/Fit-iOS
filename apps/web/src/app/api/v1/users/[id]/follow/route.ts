import { ApiError, authenticate, enforceRateLimit, handle, json } from "@/lib/api/http";
import { notifyNewFollower } from "@/lib/push/notify";
import { consumeRateLimit } from "@/lib/rate-limit";
import { followUser, unfollowUser } from "@/lib/social";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/users/[id]/follow">;

/** Folgt einem Konto (idempotent). */
export const PUT = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  await enforceRateLimit(`follows:${auth.user.id}`, 200, 60 * 60);
  const { created, ...result } = await followUser(auth.user.id, id);
  // Wiederholtes Entfolgen und Folgen meldet sich höchstens einmal am Tag.
  if (created && (await consumeRateLimit(`follow-push:${auth.user.id}:${id}`, 1, 24 * 60 * 60)).allowed) {
    notifyNewFollower(auth.user.id, id);
  }
  return json(result);
});

/** Folgt einem Konto nicht mehr (idempotent). */
export const DELETE = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  return json(await unfollowUser(auth.user.id, id));
});
