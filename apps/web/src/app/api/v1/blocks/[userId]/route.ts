import { ApiError, authenticate, handle } from "@/lib/api/http";
import { db } from "@/lib/db";
import { blockUser } from "@/lib/social";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/blocks/[userId]">;

/**
 * Blockiert ein Konto: Beiträge und Kommentare sind gegenseitig unsichtbar,
 * gegenseitiges Folgen und offene Herausforderungen enden.
 */
export const PUT = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { userId } = await context.params;
  if (!isUuid(userId) || userId === auth.user.id) {
    throw new ApiError(422, "validation_failed", "Dieses Konto kann nicht blockiert werden.");
  }
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!target) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  await blockUser(auth.user.id, userId);
  return new Response(null, { status: 204 });
});

/** Hebt eine Blockierung auf. */
export const DELETE = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { userId } = await context.params;
  if (!isUuid(userId)) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  await db.block.deleteMany({ where: { blockerId: auth.user.id, blockedId: userId } });
  return new Response(null, { status: 204 });
});
