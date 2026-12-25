import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3000);

// The files `next start` reads its settings from.
const configured =
  Boolean(process.env.DIDIT_PUBLISHABLE_KEY) ||
  [".env.production.local", ".env.local", ".env.production", ".env"]
    .map((name) => join(__dirname, name))
    .some((file) => existsSync(file) && /^\s*(export\s+)?DIDIT_PUBLISHABLE_KEY\s*=\s*\S/m.test(readFileSync(file, "utf8")));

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
    env: configured
      ? {}
      : {
          DIDIT_PUBLISHABLE_KEY: `pk_test_${Buffer.from("https://auth.example.com").toString("base64url")}`,
          DIDIT_REDIRECT_URI: `http://localhost:${port}/auth/callback`
        }
  }
});
