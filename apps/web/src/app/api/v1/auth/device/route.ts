import { randomUUID } from "node:crypto";
import { clientKey, enforceRateLimit, handle, json } from "@/lib/api/http";
import { createSession } from "@/lib/auth/session";
import { PRIVACY_VERSION } from "@/lib/brand";
import { db } from "@/lib/db";
import { serializeProfile } from "@/lib/sync/serialize";

/**
 * Legt beim ersten App-Start ein anonymes Konto an. Die App speichert das
 * Token in der Keychain und sendet es als `Authorization: Bearer …`.
 */
export const POST = handle(async (request: Request) => {
  await enforceRateLimit(`device-signup:${clientKey(request)}`, 20, 60 * 60);

  const user = await db.user.create({ data: { id: randomUUID() } });
  const { token } = await createSession({
    kind: "DEVICE",
    userId: user.id,
    userAgent: request.headers.get("user-agent"),
  });

  return json(
    { token, profile: serializeProfile(user), privacyVersion: PRIVACY_VERSION },
    { status: 201 },
  );
});
