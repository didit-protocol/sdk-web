import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  reporter: "list",
  timeout: 90_000,
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: "chromium",
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}
  },
  webServer: {
    command: `npx next start -p ${port}`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: true,
    // The tests that need no Frontend API also run without one: any well-formed key starts the app.
    env: {
      DIDIT_PUBLISHABLE_KEY: process.env.DIDIT_PUBLISHABLE_KEY ?? `pk_test_${Buffer.from("https://auth.example.com").toString("base64url")}`,
      DIDIT_REDIRECT_URI: process.env.DIDIT_REDIRECT_URI ?? `http://localhost:${port}/auth/callback`
    }
  }
});
