import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_DATABASE_URL, E2E_PORT, E2E_S3_PORT } from "./tests/e2e/support/constants";

const serverEnv = {
  DATABASE_URL: E2E_DATABASE_URL,
  APP_URL: E2E_BASE_URL,
  BUCKET: "fit-e2e",
  ACCESS_KEY_ID: "e2e",
  SECRET_ACCESS_KEY: "e2e",
  REGION: "auto",
  ENDPOINT: `http://127.0.0.1:${E2E_S3_PORT}`,
  S3_FORCE_PATH_STYLE: "true",
  S3_EMULATOR_PORT: String(E2E_S3_PORT),
};

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  // Die Tests teilen sich eine Datenbank und laufen nacheinander.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/support/global-setup.ts",
  timeout: 60_000,
  use: {
    baseURL: E2E_BASE_URL,
    locale: "de-CH",
    timezoneId: "Europe/Zurich",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
          : {},
      },
    },
  ],
  webServer: [
    {
      command: "pnpm exec tsx tests/support/s3-emulator.ts",
      url: `http://127.0.0.1:${E2E_S3_PORT}/fit-e2e`,
      env: serverEnv,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // Produktions-Build, damit die Tests dasselbe prüfen, was deployt wird.
      command: `pnpm exec prisma generate && pnpm exec next build && pnpm exec next start -p ${E2E_PORT}`,
      url: `${E2E_BASE_URL}/api/health`,
      env: serverEnv,
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
