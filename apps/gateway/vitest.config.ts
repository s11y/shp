import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { generateKeyPair } from "@shp/app-sdk";
import { defineConfig } from "vitest/config";

const echoApp = (name: string) => ({
  name,
  modules: true,
  scriptPath: path.join(import.meta.dirname, "test/fixtures/echo-app.js"),
  compatibilityDate: "2026-11-01",
  bindings: { APP_NAME: name },
});

export default defineConfig(async () => {
  const keys = await generateKeyPair();
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0000",
            SETUP_TOKEN: "test-setup-token",
            GATEWAY_HOST: "gateway.apps.test",
            GATEWAY_OLD_HOST: "old-gateway.apps.test",
            IDENTITY_PRIVATE_KEY: JSON.stringify(keys.privateKey),
            IDENTITY_PUBLIC_KEY: JSON.stringify(keys.publicKey),
          },
          serviceBindings: { APP_ALPHA: "alpha", APP_BETA_SITE: "beta-site", APP_GAMMA: "gamma", APP_DELTA: "delta" },
          workers: [echoApp("alpha"), echoApp("beta-site"), echoApp("gamma"), echoApp("delta")],
        },
      }),
    ],
    test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/setup.ts"] },
  };
});
