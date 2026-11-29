import { TEST_BUCKET, TEST_DATABASE_URL, TEST_S3_PORT } from "./constants";

// Läuft vor jeder Testdatei: Tests dürfen nie die Entwicklungsdatenbank treffen.
Object.assign(process.env, {
  DATABASE_URL: TEST_DATABASE_URL,
  APP_URL: "http://localhost:3000",
  APPLE_BUNDLE_ID: "ch.3pwebquery.fit",
  BUCKET: TEST_BUCKET,
  ACCESS_KEY_ID: "test",
  SECRET_ACCESS_KEY: "test",
  REGION: "auto",
  ENDPOINT: `http://127.0.0.1:${TEST_S3_PORT}`,
  S3_FORCE_PATH_STYLE: "true",
});
