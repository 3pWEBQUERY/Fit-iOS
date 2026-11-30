import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { createHash } from "node:crypto";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_JWKS_URL = new URL("https://appleid.apple.com/auth/keys");

let remoteKeys: JWTVerifyGetKey | undefined;

function appleKeys(): JWTVerifyGetKey {
  remoteKeys ??= createRemoteJWKSet(APPLE_JWKS_URL, { cooldownDuration: 60_000 });
  return remoteKeys;
}

export class AppleTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppleTokenError";
  }
}

export type AppleIdentity = { sub: string };

/**
 * Prüft ein Identity-Token aus «Mit Apple anmelden» gegen Apples öffentliche
 * Schlüssel (JWKS): Signatur, Aussteller, Audience (Bundle-ID), Ablauf und,
 * falls mitgeschickt, die Nonce (SHA-256 der Roh-Nonce der App).
 */
export async function verifyAppleIdentityToken(
  identityToken: string,
  options: { audience: string; rawNonce?: string; keys?: JWTVerifyGetKey },
): Promise<AppleIdentity> {
  try {
    const { payload } = await jwtVerify(identityToken, options.keys ?? appleKeys(), {
      issuer: APPLE_ISSUER,
      audience: options.audience,
      algorithms: ["RS256"],
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw new AppleTokenError("Das Token enthält keine Nutzerkennung.");
    }
    if (options.rawNonce !== undefined) {
      const expected = createHash("sha256").update(options.rawNonce, "utf8").digest("hex");
      if (payload.nonce !== expected) {
        throw new AppleTokenError("Die Nonce stimmt nicht überein.");
      }
    }
    return { sub: payload.sub };
  } catch (error) {
    if (error instanceof AppleTokenError) throw error;
    throw new AppleTokenError("Das Apple-Token ist ungültig oder abgelaufen.");
  }
}
