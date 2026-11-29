import { ApiError, authenticate, handle } from "@/lib/api/http";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/blocks/[userId]">;

/** Blockiert ein Konto: Beiträge und Kommentare sind gegenseitig unsichtbar. */
export const PUT = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { userId } = await context.params;
  if (!isUuid(userId) || userId === auth.user.id) {
    throw new ApiError(422, "validation_failed", "Dieses Konto kann nicht blockiert werden.");
  }
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!target) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  await db.block.upsert({
    where: { blockerId_blockedId: { blockerId: auth.user.id, blockedId: userId } },
    create: { blockerId: auth.user.id, blockedId: userId },
    update: {},
  });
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
