import { ApiError, authenticate, enforceRateLimit, handle, json, parseQuery, readJson } from "@/lib/api/http";
import { feedQuerySchema, getFeed, getPost, postInputSchema } from "@/lib/community";
import { db } from "@/lib/db";
import { requireDuelForPost } from "@/lib/duels";
import { notifyNewPost } from "@/lib/push/notify";

/** Feed: neueste sichtbare Beiträge, ohne blockierte Konten. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const query = parseQuery(request, feedQuerySchema);
  return json(await getFeed(auth.user.id, query));
});

/** Neuer Beitrag (Text und/oder Bild, z. B. eine Share-Card). Idempotent über die `id`. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const input = await readJson(request, postInputSchema);

  const achievementKey = input.kind === "ACHIEVEMENT" ? input.payload?.key : undefined;
  if (input.kind === "ACHIEVEMENT" && (typeof achievementKey !== "string" || !achievementKey)) {
    throw new ApiError(422, "validation_failed", "Ein Erfolg braucht «payload.key».");
  }
  if (input.kind === "DUEL" && !input.duelId) {
    throw new ApiError(422, "validation_failed", "Ein Wettkampf-Beitrag braucht «duelId».");
  }
  // Erfolge und Wettkampf-Ergebnisse stellt die App aus den Daten selbst dar.
  const selfContained = input.kind === "ACHIEVEMENT" || input.kind === "DUEL";
  if (!input.text && !input.imageId && !selfContained) {
    throw new ApiError(422, "validation_failed", "Ein Beitrag braucht Text oder ein Bild.");
  }

  const existing = await db.post.findUnique({ where: { id: input.id } });
  if (existing) {
    if (existing.userId !== auth.user.id) {
      throw new ApiError(409, "conflict", "Diese ID ist bereits vergeben.");
    }
    const post = await getPost(auth.user.id, existing.id);
    if (!post) throw new ApiError(410, "deleted", "Dieser Beitrag wurde entfernt.");
    return json({ post });
  }

  await enforceRateLimit(`posts:${auth.user.id}`, 30, 60 * 60);

  if (input.imageId) {
    const media = await db.media.findUnique({ where: { id: input.imageId } });
    if (!media || media.userId !== auth.user.id || media.status !== "READY" || media.deletedAt) {
      throw new ApiError(422, "invalid_media", "Das Bild ist nicht verfügbar.");
    }
    // Mit dem Veröffentlichen wird das Bild für angemeldete Mitglieder sichtbar.
    if (media.access !== "AUTHENTICATED") {
      await db.media.update({ where: { id: media.id }, data: { access: "AUTHENTICATED" } });
    }
  }
  if (input.challengeId) {
    const challenge = await db.challenge.findFirst({
      where: { id: input.challengeId, deletedAt: null, isPublished: true },
    });
    if (!challenge) throw new ApiError(422, "validation_failed", "Unbekannte Challenge.");
  }
  if (input.duelId) await requireDuelForPost(auth.user.id, input.duelId);

  await db.post.create({
    data: {
      id: input.id,
      userId: auth.user.id,
      kind: input.kind,
      text: input.text,
      imageId: input.imageId,
      payload: input.payload ?? undefined,
      challengeId: input.challengeId,
      duelId: input.duelId,
    },
  });
  const post = await getPost(auth.user.id, input.id);
  // Erst nach dem Speichern und ohne die Antwort aufzuhalten.
  notifyNewPost({ id: input.id, userId: auth.user.id, kind: input.kind });
  return json({ post }, { status: 201 });
});
