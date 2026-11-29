import { z } from "zod";
import { ApiError, clientKey, handle, json, readJson } from "@/lib/api/http";
import { authenticateUser, emailSchema, startUserSession } from "@/lib/auth/user-accounts";
import { PRIVACY_VERSION } from "@/lib/brand";
import { serializeProfile } from "@/lib/sync/serialize";

const bodySchema = z.object({ email: emailSchema, password: z.string().min(1).max(200) });

/** Anmeldung mit E-Mail und Passwort. Gibt ein neues Token für dieses Gerät zurück. */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request, bodySchema);
  const result = await authenticateUser(body.email, body.password, clientKey(request));
  if (!result.ok) {
    if (result.reason === "rate_limited") {
      throw new ApiError(
        429,
        "rate_limited",
        "Zu viele Anmeldeversuche. Bitte später erneut versuchen.",
        { retryAfterSeconds: result.retryAfterSeconds },
        { "Retry-After": String(result.retryAfterSeconds) },
      );
    }
    throw new ApiError(401, "invalid_credentials", "E-Mail-Adresse oder Passwort ist falsch.");
  }
  const { token } = await startUserSession(result.user, request.headers.get("user-agent"));
  return json({ token, profile: serializeProfile(result.user), privacyVersion: PRIVACY_VERSION });
});
