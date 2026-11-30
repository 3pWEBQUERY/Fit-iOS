import { execFileSync } from "node:child_process";
import { TEST_DATABASE_URL, TEST_S3_PORT } from "./constants";
import { startS3Emulator } from "./s3-emulator";

export default async function setup() {
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: "pipe",
  });
  const emulator = await startS3Emulator(TEST_S3_PORT);
  return async () => {
    await emulator.close();
  };
}
