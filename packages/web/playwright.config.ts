import { defineConfig, devices } from "@playwright/test";

const reuseExistingServer = process.env.PW_REUSE_SERVER === "true";
const apiPort = process.env.PORT || "3005";
const backendUrl = process.env.BACKEND_URL || `http://localhost:${apiPort}`;
const internalSecret = process.env.INTERNAL_API_SECRET || "yNMBM1YObVZ8VLbq6mkmQXk4Dd761hDlF7LUIXpKpHY=";
const nextauthSecret = process.env.NEXTAUTH_SECRET || "4dLJegpqk7spz+OJX8xMwcals+NlBlw+5ady4mgzQFM=";

export default defineConfig({
  testDir: "./src/tests/e2e",
  fullyParallel: false,
  retries: 1,
  workers: 1,
  reporter: "html",
  timeout: 60000,

  use: {
    baseURL: "http://localhost:3013",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    navigationTimeout: 60000,
    actionTimeout: 30000,
  },

  webServer: [
    {
      name: "api",
      command: "pnpm --dir ../api dev",
      env: {
        ENABLE_TEST_AUTH: process.env.ENABLE_TEST_AUTH || "true",
        DISABLE_REDIS_RATE_LIMIT: "true",
        PORT: apiPort,
        INTERNAL_API_SECRET: internalSecret,
        FRONTEND_URL: "http://localhost:3013",
        ALLOWED_ORIGINS: "http://localhost:3013",
        REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
        ...(process.env.DATABASE_URL ? { DATABASE_URL: process.env.DATABASE_URL } : {}),
        ...(process.env.DIRECT_DATABASE_URL ? { DIRECT_DATABASE_URL: process.env.DIRECT_DATABASE_URL } : {}),
        DISABLE_BULLMQ: process.env.DISABLE_BULLMQ || "true",
        DISABLE_BULLMQ_WORKERS: process.env.DISABLE_BULLMQ_WORKERS || "true",
      },
      url: `http://localhost:${apiPort}/api/health`,
      timeout: 180 * 1000,
      reuseExistingServer,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      name: "web",
      command: "pnpm exec next dev -p 3013",
      env: {
        BACKEND_URL: backendUrl,
        ENABLE_TEST_AUTH: process.env.ENABLE_TEST_AUTH || "true",
        NEXT_PUBLIC_API_URL: backendUrl,
        NEXT_PUBLIC_ENABLE_TEST_AUTH: process.env.NEXT_PUBLIC_ENABLE_TEST_AUTH || process.env.ENABLE_TEST_AUTH || "true",
        NEXTAUTH_URL: "http://localhost:3013",
        NEXTAUTH_SECRET: nextauthSecret,
        INTERNAL_API_SECRET: internalSecret,
      },
      url: "http://localhost:3013",
      timeout: 180 * 1000,
      reuseExistingServer,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
