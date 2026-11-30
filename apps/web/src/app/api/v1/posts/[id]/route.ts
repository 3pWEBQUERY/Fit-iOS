import { ApiError, authenticate, handle, json } from "@/lib/api/http";
import { getPost } from "@/lib/community";
import { db } from "@/lib/db";
import { removeMedia } from "@/lib/media";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/posts/[id]">;

export const GET = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const post = isUuid(id) ? await getPost(auth.user.id, id) : null;
  if (!post) throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");
  return json({ post });
});

/** Löscht einen eigenen Beitrag samt Bild. */
export const DELETE = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const post = isUuid(id) ? await db.post.findUnique({ where: { id } }) : null;
  if (!post || post.userId !== auth.user.id) {
    throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");
  }
  if (!post.deletedAt) {
    await db.post.update({ where: { id }, data: { deletedAt: new Date(), imageId: null } });
    if (post.imageId) await removeMedia(post.imageId);
  }
  return new Response(null, { status: 204 });
});
