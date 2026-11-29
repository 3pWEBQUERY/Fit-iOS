import { ApiError, authenticate, handle, json } from "@/lib/api/http";
import { getChallenge } from "@/lib/community";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

type Context = RouteContext<"/api/v1/challenges/[id]/participation">;

/** An einer Challenge teilnehmen (idempotent). */
export const PUT = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  const challenge = isUuid(id)
    ? await db.challenge.findFirst({ where: { id, deletedAt: null, isPublished: true } })
    : null;
  if (!challenge) throw new ApiError(404, "not_found", "Challenge nicht gefunden.");
  await db.challengeParticipation.upsert({
    where: { challengeId_userId: { challengeId: id, userId: auth.user.id } },
    create: { challengeId: id, userId: auth.user.id },
    update: {},
  });
  return json({ challenge: await getChallenge(auth.user.id, id) });
});

/** Teilnahme beenden (idempotent). */
export const DELETE = handle<Context>(async (request, context) => {
  const auth = await authenticate(request, { scope: "community" });
  const { id } = await context.params;
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Challenge nicht gefunden.");
  await db.challengeParticipation.deleteMany({ where: { challengeId: id, userId: auth.user.id } });
  const challenge = await getChallenge(auth.user.id, id);
  if (!challenge) throw new ApiError(404, "not_found", "Challenge nicht gefunden.");
  return json({ challenge });
});
