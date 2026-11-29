import { ApiError, authenticate, enforceRateLimit, handle, json, readJson } from "@/lib/api/http";
import { reportInputSchema } from "@/lib/community";
import { db } from "@/lib/db";

/** Meldet einen Beitrag, einen Kommentar oder ein Konto an die Moderation. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const input = await readJson(request, reportInputSchema);
  await enforceRateLimit(`reports:${auth.user.id}`, 30, 60 * 60);

  const target: { postId?: string; commentId?: string; targetUserId?: string } = {};
  if (input.targetType === "POST") {
    const post = await db.post.findUnique({ where: { id: input.targetId } });
    if (!post) throw new ApiError(404, "not_found", "Beitrag nicht gefunden.");
    target.postId = post.id;
  } else if (input.targetType === "COMMENT") {
    const comment = await db.comment.findUnique({ where: { id: input.targetId } });
    if (!comment) throw new ApiError(404, "not_found", "Kommentar nicht gefunden.");
    target.commentId = comment.id;
  } else {
    if (input.targetId === auth.user.id) {
      throw new ApiError(422, "validation_failed", "Du kannst dich nicht selbst melden.");
    }
    const user = await db.user.findUnique({ where: { id: input.targetId } });
    if (!user) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
    target.targetUserId = user.id;
  }

  // Dieselbe offene Meldung nicht doppelt anlegen.
  const duplicate = await db.report.findFirst({
    where: { reporterId: auth.user.id, status: "OPEN", targetType: input.targetType, ...target },
  });
  if (duplicate) return json({ reportId: duplicate.id, status: duplicate.status });

  const report = await db.report.create({
    data: {
      reporterId: auth.user.id,
      targetType: input.targetType,
      reason: input.reason,
      details: input.details,
      ...target,
    },
  });
  return json({ reportId: report.id, status: report.status }, { status: 201 });
});
