export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5433/fit_test";
export const TEST_S3_PORT = Number(process.env.TEST_S3_PORT ?? 9101);
export const TEST_BUCKET = "fit-test";
