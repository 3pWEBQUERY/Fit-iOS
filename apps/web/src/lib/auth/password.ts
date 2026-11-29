import { hash, verify } from "@node-rs/argon2";

// Argon2id mit den von OWASP empfohlenen Mindestparametern
// (19 MiB Speicher, 2 Durchläufe, 1 Thread).
const ARGON2ID = 2;
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const MIN_PASSWORD_LENGTH = 12;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// Wird geprüft, wenn es das Konto nicht gibt, damit die Antwortzeit nicht
// verrät, ob eine E-Mail-Adresse existiert.
let dummyHash: Promise<string> | undefined;

export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword("timing-ausgleich-ohne-konto");
  await verifyPassword(await dummyHash, password);
}
