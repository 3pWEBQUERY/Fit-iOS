import { ApiError, authenticate, enforceRateLimit, handle, json, readJson } from "@/lib/api/http";
import { commentInputSchema, findVisiblePost, listComments } from "@/lib/community";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/posts/[id]/comments">;

export const GET = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const post = isUuid(id) ? await findVisiblePost(auth.user.id, id) : null;
  if (!post) throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");
  return json({ comments: await listComments(auth.user.id, id) });
});

/** Neuer Kommentar. Idempotent über die `id`. */
export const POST = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const input = await readJson(request, commentInputSchema);
  const post = isUuid(id) ? await findVisiblePost(auth.user.id, id) : null;
  if (!post) throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");

  const existing = await db.comment.findUnique({ where: { id: input.id } });
  if (existing && existing.userId !== auth.user.id) {
    throw new ApiError(409, "conflict", "Diese ID ist bereits vergeben.");
  }
  if (!existing) {
    await enforceRateLimit(`comments:${auth.user.id}`, 120, 60 * 60);
    await db.comment.create({
      data: { id: input.id, postId: id, userId: auth.user.id, text: input.text },
    });
  }
  return json({ comments: await listComments(auth.user.id, id) }, { status: existing ? 200 : 201 });
});
