import { deleteUserAccount } from "@/lib/account";
import { authenticate, handle, json } from "@/lib/api/http";
import { PRIVACY_VERSION } from "@/lib/brand";
import { serializeProfile } from "@/lib/sync/serialize";

export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { allowBlocked: true });
  return json({ profile: serializeProfile(auth.user), privacyVersion: PRIVACY_VERSION });
});

/** Löscht das Konto und alle Daten unwiderruflich (inkl. Bilder im Bucket). */
export const DELETE = handle(async (request: Request) => {
  const auth = await authenticate(request, {
    allowBlocked: true,
    scope: "delete-account",
    limitPerMinute: 5,
  });
  await deleteUserAccount(auth.user.id);
  return new Response(null, { status: 204 });
});
