import { createHash } from "node:crypto";

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** Namespace für alle aus Namen abgeleiteten IDs dieses Projekts. */
export const FIT_NAMESPACE = "6f1d2c1e-8a4b-4c3e-9f60-1b2a3c4d5e6f";

/** UUID Version 5 (SHA-1, RFC 9562). Die iOS-App berechnet dieselben IDs. */
export function uuidv5(name: string, namespace: string = FIT_NAMESPACE): string {
  const namespaceBytes = Buffer.from(namespace.replace(/-/g, ""), "hex");
  const hash = createHash("sha1").update(namespaceBytes).update(name, "utf8").digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Vereinheitlicht einen Barcode wie Open Food Facts: nur Ziffern, kurze Codes
 * auf 8 Stellen, 9- bis 12-stellige Codes (z. B. UPC-A) auf 13 Stellen
 * auffüllen. Liefert `null`, wenn es kein plausibler Barcode ist.
 */
export function normalizeBarcode(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 14) return null;
  if (digits.length < 8) return digits.padStart(8, "0");
  if (digits.length > 8 && digits.length < 13) return digits.padStart(13, "0");
  return digits;
}

/** Deterministische ID eines Open-Food-Facts-Snapshots. */
export function offFoodId(barcode: string): string {
  return uuidv5(`off:${barcode}`);
}
