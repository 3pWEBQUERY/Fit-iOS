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
import { credentialsSchema, registerUser, startUserSession } from "@/lib/auth/user-accounts";
import { PRIVACY_VERSION } from "@/lib/brand";
import { serializeProfile } from "@/lib/sync/serialize";

/**
 * Registrierung mit E-Mail und Passwort.
 * - Ohne Token: legt ein neues Konto an und gibt ein Token zurück.
 * - Mit Token: hängt die Zugangsdaten an das angemeldete (anonyme) Konto.
 */
export const POST = handle(async (request: Request) => {
  await enforceRateLimit(`user-register:${clientKey(request)}`, 10, 60 * 60);
  const existing = bearerToken(request)
    ? await authenticate(request, { scope: "register", limitPerMinute: 10 })
    : null;
  const body = await readJson(request, credentialsSchema);

  const result = await registerUser({ ...body, existingUser: existing?.user });
  if (result === "email_taken") {
    throw new ApiError(
      409,
      "email_taken",
      "Mit dieser E-Mail-Adresse gibt es bereits ein Konto. Melde dich an oder setze das Passwort zurück.",
    );
  }
  if (result === "already_has_email") {
    throw new ApiError(409, "already_has_email", "Dieses Konto hat bereits eine E-Mail-Adresse.");
  }

  if (existing) {
    return json({ token: null, profile: serializeProfile(result), privacyVersion: PRIVACY_VERSION });
  }
  const { token } = await startUserSession(result, request.headers.get("user-agent"));
  return json(
    { token, profile: serializeProfile(result), privacyVersion: PRIVACY_VERSION },
    { status: 201 },
  );
});
