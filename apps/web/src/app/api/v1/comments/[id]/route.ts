import { ApiError, authenticate, handle } from "@/lib/api/http";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

/** Löscht einen eigenen Kommentar. */
export const DELETE = handle<RouteContext<"/api/v1/comments/[id]">>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const comment = isUuid(id) ? await db.comment.findUnique({ where: { id } }) : null;
  if (!comment || comment.userId !== auth.user.id) {
    throw new ApiError(404, "not_found", "Kommentar nicht gefunden.");
  }
  if (!comment.deletedAt) {
    await db.comment.update({ where: { id }, data: { deletedAt: new Date() } });
  }
  return new Response(null, { status: 204 });
});
