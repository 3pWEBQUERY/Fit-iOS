import { ApiError, authenticate, handle, json } from "@/lib/api/http";
import { getUserProfile } from "@/lib/social";
import { isUuid } from "@/lib/uuid";

/** Öffentliches Profil eines Kontos mit Zählern und freigeschalteten Erfolgen. */
export const GET = handle<RouteContext<"/api/v1/users/[id]">>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const user = isUuid(id) ? await getUserProfile(auth.user.id, id) : null;
  if (!user) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  return json({ user });
});
