import path from "node:path";
import { generateKeyPair } from "@shp/app-sdk";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The HTTP tests run the built Worker inside workerd, so `pnpm test` builds first.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  const { publicKey, privateKey } = await generateKeyPair();
  return {
    plugins: [
      cloudflareTest({
        main: "./build/server/index.js",
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: { bindings: {
          TEST_MIGRATIONS: migrations,
          SHP_IDENTITY_PUBLIC_KEYS: JSON.stringify([publicKey]),
          TEST_IDENTITY_PRIVATE_KEY: JSON.stringify(privateKey),
          GOOGLE_CLIENT_ID: "test-client-id",
          GOOGLE_CLIENT_SECRET: "test-client-secret",
        } },
      }),
    ],
    test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/apply-migrations.ts"] },
  };
});
