import { z } from "zod";
import { ApiError, clientKey, enforceRateLimit, handle, json, readJson } from "@/lib/api/http";
import { opaqueKey } from "@/lib/auth/tokens";
import { emailSchema, requestPasswordReset } from "@/lib/auth/user-accounts";

const bodySchema = z.object({ email: emailSchema });

/**
 * «Passwort vergessen»: sendet einen Code an die Adresse, falls es ein Konto
 * dazu gibt. Die Antwort ist in beiden Fällen dieselbe.
 */
export const POST = handle(async (request: Request) => {
  await enforceRateLimit(`password-forgot:client:${clientKey(request)}`, 10, 60 * 60);
  const body = await readJson(request, bodySchema);
  await enforceRateLimit(`password-forgot:account:${opaqueKey(body.email)}`, 3, 60 * 60);

  const result = await requestPasswordReset(body.email);
  if (result === "mail_unavailable") {
    throw new ApiError(
      503,
      "mail_unavailable",
      "Das Zurücksetzen per E-Mail ist zurzeit nicht verfügbar. Bitte wende dich an den Betreiber.",
    );
  }
  return json({ sent: true });
});
