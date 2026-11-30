import { z } from "zod";
import { ApiError, clientKey, enforceRateLimit, handle, json, readJson } from "@/lib/api/http";
import {
  emailSchema,
  passwordSchema,
  resetPassword,
  startUserSession,
} from "@/lib/auth/user-accounts";
import { PRIVACY_VERSION } from "@/lib/brand";
import { serializeProfile } from "@/lib/sync/serialize";

const bodySchema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(/^\d{6}$/),
  password: passwordSchema,
});

/** Setzt mit dem Code aus der E-Mail ein neues Passwort und meldet das Gerät an. */
export const POST = handle(async (request: Request) => {
  await enforceRateLimit(`password-reset:client:${clientKey(request)}`, 30, 60 * 60);
  const body = await readJson(request, bodySchema);
  const user = await resetPassword(body);
  if (!user) {
    throw new ApiError(
      400,
      "invalid_code",
      "Der Code ist falsch oder abgelaufen. Fordere einen neuen Code an.",
    );
  }
  const { token } = await startUserSession(user, request.headers.get("user-agent"));
  return json({ token, profile: serializeProfile(user), privacyVersion: PRIVACY_VERSION });
});
