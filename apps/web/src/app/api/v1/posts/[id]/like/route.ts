import { ApiError, authenticate, handle, json } from "@/lib/api/http";
import { findVisiblePost } from "@/lib/community";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/posts/[id]/like">;

async function likeCount(postId: string): Promise<number> {
  return db.like.count({ where: { postId } });
}

/** Gefällt mir (idempotent). */
export const PUT = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const post = isUuid(id) ? await findVisiblePost(auth.user.id, id) : null;
  if (!post) throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");
  await db.like.upsert({
    where: { postId_userId: { postId: id, userId: auth.user.id } },
    create: { postId: id, userId: auth.user.id },
    update: {},
  });
  return json({ likedByMe: true, likeCount: await likeCount(id) });
});

/** Gefällt mir zurücknehmen (idempotent). */
export const DELETE = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");
  await db.like.deleteMany({ where: { postId: id, userId: auth.user.id } });
  return json({ likedByMe: false, likeCount: await likeCount(id) });
});
