import { z } from "zod";
import type { PostKind } from "@/generated/prisma/client";
import { DEFAULT_DISPLAY_NAME, hiddenUserIds } from "@/lib/community";
import { db } from "@/lib/db";
import { isPushConfigured, pushSender, type PushPayload } from "@/lib/push/apns";

// ───────────────────────── Geräte ─────────────────────────

const deviceToken = z
  .string()
  .regex(/^[0-9a-fA-F]{32,200}$/, "Geräte-Token als Hex-Zeichenfolge erwartet")
  .transform((value) => value.toLowerCase());

export const pushDeviceSchema = z.object({
  token: deviceToken,
  environment: z.enum(["sandbox", "production"]),
});

export const pushDeviceRemovalSchema = z.object({ token: deviceToken });

/**
 * Registriert ein Gerät für Push-Mitteilungen. Ein Token gehört immer genau
 * einem Konto: Meldet sich auf dem Gerät ein anderes Konto an, wandert es mit.
 */
export async function registerPushDevice(
  userId: string,
  input: z.infer<typeof pushDeviceSchema>,
): Promise<void> {
  const environment = input.environment === "production" ? "PRODUCTION" : "SANDBOX";
  const now = new Date();
  await db.pushDevice.upsert({
    where: { token: input.token },
    create: { userId, token: input.token, environment, lastSeenAt: now },
    update: { userId, environment, lastSeenAt: now },
  });
}

/** Entfernt ein eigenes Gerät (z. B. beim Abmelden). Fremde Tokens bleiben unberührt. */
export async function removePushDevice(userId: string, token: string): Promise<void> {
  await db.pushDevice.deleteMany({ where: { userId, token } });
}

// ───────────────────────── Versand ─────────────────────────

const SEND_CONCURRENCY = 20;
/** So viele zuletzt aktive Konten mit «Alle» erhalten Mitteilungen zu einem Beitrag. */
export const EVERYONE_RECIPIENT_LIMIT = 500;

/**
 * Sendet eine Mitteilung an alle Geräte der Konten. Ohne APNs-Konfiguration
 * geschieht nichts. Tokens, die Apple als abgemeldet meldet, werden entfernt.
 */
async function deliver(userIds: string[], payload: PushPayload): Promise<void> {
  if (userIds.length === 0 || !isPushConfigured()) return;
  const devices = await db.pushDevice.findMany({
    where: { userId: { in: userIds } },
    select: { token: true, environment: true },
  });
  const gone: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < devices.length) {
      const device = devices[next];
      next += 1;
      try {
        const outcome = await pushSender.send(device, payload);
        if (outcome.ok) continue;
        if (outcome.gone) gone.push(device.token);
        else console.error(`APNs lehnte eine Mitteilung ab (${outcome.status} ${outcome.reason ?? ""})`);
      } catch (error) {
        console.error("Push-Mitteilung konnte nicht gesendet werden", error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, devices.length) }, worker));
  if (gone.length > 0) {
    await db.pushDevice.deleteMany({ where: { token: { in: gone } } });
  }
}

const pending = new Set<Promise<void>>();

/**
 * Startet den Versand, ohne dass die API-Antwort darauf wartet. Ein Fehler
 * beim Versand lässt nie eine Anfrage scheitern; er wird nur protokolliert.
 */
function dispatch(task: () => Promise<void>): void {
  const run = task()
    .catch((error) => console.error("Push-Mitteilungen fehlgeschlagen", error))
    .finally(() => pending.delete(run));
  pending.add(run);
}

/** Wartet, bis alle gestarteten Mitteilungen verarbeitet sind (Tests, Skripte). */
export async function whenPushesSettled(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}

function alert(title: string | null, body: string): PushPayload["aps"] {
  return { alert: { title: title ?? DEFAULT_DISPLAY_NAME, body }, sound: "default" };
}

const POST_BODIES: Record<PostKind, string> = {
  TEXT: "hat einen Beitrag geteilt",
  MACROS: "hat einen Ernährungstag geteilt",
  WATER_STREAK: "hat eine Wasser-Serie geteilt",
  WEIGHT_MILESTONE: "hat einen Gewichts-Meilenstein geteilt",
  WORKOUT: "hat ein Workout geteilt",
  ACHIEVEMENT: "hat einen Erfolg geteilt",
  DUEL: "hat ein Wettkampf-Ergebnis geteilt",
};

/**
 * Wer zu einem neuen Beitrag benachrichtigt wird: Followerinnen und Follower
 * mit «Gefolgte» oder «Alle» sowie die zuletzt aktiven Konten mit «Alle». Nie
 * die Autorin/der Autor selbst und nie über eine Blockierung hinweg.
 */
export async function postRecipients(authorId: string): Promise<string[]> {
  const excluded = [authorId, ...(await hiddenUserIds(authorId))];
  const followers = await db.follow.findMany({
    where: {
      followingId: authorId,
      followerId: { notIn: excluded },
      follower: { deletedAt: null, blockedAt: null, pushScope: { in: ["FOLLOWING", "EVERYONE"] } },
    },
    select: { followerId: true },
  });
  const everyone = await db.$queryRaw<{ id: string }[]>`
    SELECT u."id"
    FROM "User" u
    WHERE u."pushScope" = 'EVERYONE'::"PushScope"
      AND u."deletedAt" IS NULL AND u."blockedAt" IS NULL
      AND u."id" <> ALL(${excluded}::uuid[])
      AND EXISTS (SELECT 1 FROM "PushDevice" d WHERE d."userId" = u."id")
    ORDER BY (
      SELECT MAX(s."lastUsedAt") FROM "Session" s
      WHERE s."userId" = u."id" AND s."revokedAt" IS NULL
    ) DESC NULLS LAST, u."id" ASC
    LIMIT ${EVERYONE_RECIPIENT_LIMIT}
  `;
  return [...new Set([...followers.map((row) => row.followerId), ...everyone.map((row) => row.id)])];
}

/** Neuer Beitrag: Mitteilung an Follower und an Konten mit «Alle». */
export function notifyNewPost(post: { id: string; userId: string; kind: PostKind }): void {
  dispatch(async () => {
    if (!isPushConfigured()) return;
    const author = await db.user.findUnique({
      where: { id: post.userId },
      select: { displayName: true },
    });
    if (!author) return;
    await deliver(await postRecipients(post.userId), {
      aps: alert(author.displayName, POST_BODIES[post.kind]),
      kind: "post",
      postId: post.id,
      userId: post.userId,
    });
  });
}

/** Mitteilung an genau ein Konto, sofern es Mitteilungen nicht abgeschaltet hat. */
function notifyUser(
  recipientId: string,
  senderId: string,
  build: (senderName: string | null) => PushPayload,
): void {
  dispatch(async () => {
    if (!isPushConfigured()) return;
    const [recipient, sender] = await Promise.all([
      db.user.findUnique({
        where: { id: recipientId },
        select: { pushScope: true, deletedAt: true, blockedAt: true },
      }),
      db.user.findUnique({ where: { id: senderId }, select: { displayName: true } }),
    ]);
    if (!recipient || !sender) return;
    if (recipient.pushScope === "OFF" || recipient.deletedAt || recipient.blockedAt) return;
    await deliver([recipientId], build(sender.displayName));
  });
}

export function notifyDuelInvite(duel: { id: string; creatorId: string; opponentId: string }): void {
  notifyUser(duel.opponentId, duel.creatorId, (name) => ({
    aps: alert(name, "fordert dich zu einem Wettkampf heraus"),
    kind: "duel_invite",
    duelId: duel.id,
    userId: duel.creatorId,
  }));
}

export function notifyDuelAccepted(duel: { id: string; creatorId: string; opponentId: string }): void {
  notifyUser(duel.creatorId, duel.opponentId, (name) => ({
    aps: alert(name, "hat deinen Wettkampf angenommen"),
    kind: "duel_accepted",
    duelId: duel.id,
    userId: duel.opponentId,
  }));
}

export function notifyNewFollower(followerId: string, followedId: string): void {
  notifyUser(followedId, followerId, (name) => ({
    aps: alert(name, "folgt dir jetzt"),
    kind: "follow",
    userId: followerId,
  }));
}
