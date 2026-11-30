import { createHash, randomBytes } from "node:crypto";

/** Neues Sitzungs-Token (256 Bit Zufall, URL-sicher). */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** In der Datenbank liegt nur dieser Hash, nie das Token selbst. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Kürzt einen Wert (z. B. eine IP-Adresse) auf einen nicht umkehrbaren Schlüssel. */
export function opaqueKey(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 32);
}
