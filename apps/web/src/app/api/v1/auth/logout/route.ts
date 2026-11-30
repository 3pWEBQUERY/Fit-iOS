import { authenticate, handle } from "@/lib/api/http";
import { revokeSession } from "@/lib/auth/session";

/** Meldet dieses Gerät ab (widerruft das Token). Das Konto bleibt bestehen. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { allowBlocked: true });
  await revokeSession(auth.session.id);
  return new Response(null, { status: 204 });
});
