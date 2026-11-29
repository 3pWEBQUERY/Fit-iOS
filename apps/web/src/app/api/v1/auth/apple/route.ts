import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  ApiError,
  authenticate,
  bearerToken,
  clientKey,
  enforceRateLimit,
  handle,
  json,
  readJson,
} from "@/lib/api/http";
import { deleteUserAccount } from "@/lib/account";
import { AppleTokenError, verifyAppleIdentityToken } from "@/lib/auth/apple";
import { createSession, revokeSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { serializeProfile } from "@/lib/sync/serialize";

const bodySchema = z.object({
  identityToken: z.string().min(20).max(10_000),
  /** Roh-Nonce der App; im Token steht ihr SHA-256. */
  nonce: z.string().min(8).max(200).optional(),
  /**
   * link    – Apple-ID mit dem aktuellen Konto verknüpfen (Sichern)
   * restore – in das bereits mit dieser Apple-ID verknüpfte Konto wechseln
   */
  mode: z.enum(["link", "restore"]).default("link"),
});

/**
 * «Mit Apple anmelden» zum Sichern und Wiederherstellen. Das Identity-Token
 * wird serverseitig gegen Apples JWKS geprüft.
 */
export const POST = handle(async (request: Request) => {
  // Mit Token: verknüpfen oder wiederherstellen. Ohne Token (Startseite der
  // App): anmelden oder ein neues Konto mit dieser Apple-ID anlegen.
  const auth = bearerToken(request)
    ? await authenticate(request, { scope: "apple", limitPerMinute: 10 })
    : null;
  if (!auth) await enforceRateLimit(`apple-signin:${clientKey(request)}`, 20, 60 * 60);
  const body = await readJson(request, bodySchema);

  let identity;
  try {
    identity = await verifyAppleIdentityToken(body.identityToken, {
      audience: env().APPLE_BUNDLE_ID,
      rawNonce: body.nonce,
    });
  } catch (error) {
    if (error instanceof AppleTokenError) {
      throw new ApiError(401, "invalid_apple_token", error.message);
    }
    throw error;
  }

  if (!auth) {
    const known = await db.user.findUnique({ where: { appleSub: identity.sub } });
    if (known?.deletedAt) {
      throw new ApiError(404, "not_found", "Das gesicherte Konto existiert nicht mehr.");
    }
    const user =
      known ?? (await db.user.create({ data: { id: randomUUID(), appleSub: identity.sub } }));
    const { token } = await createSession({
      kind: "DEVICE",
      userId: user.id,
      userAgent: request.headers.get("user-agent"),
    });
    return json(
      { status: known ? "restored" : "created", token, profile: serializeProfile(user) },
      { status: known ? 200 : 201 },
    );
  }

  const linked = await db.user.findUnique({ where: { appleSub: identity.sub } });

  if (!linked) {
    if (auth.user.appleSub) {
      throw new ApiError(
        409,
        "already_linked",
        "Dieses Konto ist bereits mit einer anderen Apple-ID verknüpft.",
      );
    }
    const user = await db.user.update({
      where: { id: auth.user.id },
      data: { appleSub: identity.sub },
    });
    return json({ status: "linked", profile: serializeProfile(user) });
  }

  if (linked.id === auth.user.id) {
    return json({ status: "linked", profile: serializeProfile(linked) });
  }

  if (body.mode !== "restore") {
    throw new ApiError(
      409,
      "apple_account_exists",
      "Mit dieser Apple-ID ist bereits ein Konto gesichert. Zum Wiederherstellen mit mode=restore erneut senden; die Daten des aktuellen Kontos werden dabei gelöscht.",
    );
  }
  if (linked.deletedAt) {
    throw new ApiError(404, "not_found", "Das gesicherte Konto existiert nicht mehr.");
  }

  const { token } = await createSession({
    kind: "DEVICE",
    userId: linked.id,
    userAgent: request.headers.get("user-agent"),
  });
  await revokeSession(auth.session.id);
  // Das bisherige anonyme Konto wird vollständig entfernt, damit keine
  // verwaisten Gesundheitsdaten zurückbleiben.
  if (!auth.user.appleSub) {
    await deleteUserAccount(auth.user.id);
  }

  return json({ status: "restored", token, profile: serializeProfile(linked) });
});
