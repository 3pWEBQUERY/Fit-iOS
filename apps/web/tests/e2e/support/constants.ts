export const E2E_PORT = Number(process.env.E2E_PORT ?? 3101);
export const E2E_S3_PORT = Number(process.env.E2E_S3_PORT ?? 9102);
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5433/fit_e2e";

export const ADMIN_EMAIL = "admin@fit.test";
export const ADMIN_PASSWORD = "e2e-admin-passwort-123";

export const USER_ID = "11111111-1111-4111-8111-111111111111";
export const ENTRY_ID = "22222222-2222-4222-8222-222222222222";
export const OATS_ID = "33333333-3333-4333-8333-333333333333";
export const QUARK_ID = "44444444-4444-4444-8444-444444444444";
export const OPPONENT_ID = "55555555-5555-4555-8555-555555555555";
export const DUEL_ID = "66666666-6666-4666-8666-666666666666";
