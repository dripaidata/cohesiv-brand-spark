import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Walks the Compiled journey in a real browser, against the real function code and a stand-in for GitHub.
const SITE = "http://127.0.0.1:8090";
const FUNCTION_PORT = 8091;

// Set once by the main process; test workers inherit it.
if (!process.env.E2E_LOG) {
  process.env.E2E_LOG = path.join(tmpdir(), `compiled-e2e-${process.pid}.jsonl`);
  writeFileSync(process.env.E2E_LOG, "");
}

// A throwaway key in the format GitHub gives out, with its line breaks flattened as a secrets form might.
const appKey = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], channel: process.env.CI ? undefined : "chrome", baseURL: SITE, trace: "retain-on-failure" },
  webServer: [
    {
      command: "npx --yes deno@2 run --no-config --no-lock --node-modules-dir=none --allow-net --allow-env --allow-read --allow-write e2e/function-server.ts",
      port: FUNCTION_PORT,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        DENO_NO_PACKAGE_JSON: "1",
        DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${FUNCTION_PORT}`,
        E2E_LOG: process.env.E2E_LOG,
        GITHUB_CLIENT_ID: "test-client",
        GITHUB_CLIENT_SECRET: "test-only",
        GITHUB_APP_PRIVATE_KEY: appKey.privateKey.trim().replace(/\n/g, " "),
        E2E_APP_PUBLIC_KEY: appKey.publicKey,
        LINKEDIN_CLIENT_ID: "li-client",
        LINKEDIN_CLIENT_SECRET: "test-only",
        COMPILED_ALLOWED_ORIGINS: SITE,
        SUPABASE_URL: "http://db.test",
        SUPABASE_SERVICE_ROLE_KEY: "test-only",
      },
    },
    {
      command: "npx vite --host 127.0.0.1 --port 8090 --strictPort",
      url: SITE,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        VITE_SUPABASE_URL: `http://127.0.0.1:${FUNCTION_PORT}`,
        VITE_SUPABASE_PUBLISHABLE_KEY: "test-only",
        VITE_SUPABASE_PROJECT_ID: "test",
      },
    },
  ],
});
