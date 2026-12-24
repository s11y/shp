import path from "node:path";
import { generateKeyPair } from "@shp/app-sdk";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run the built Worker bundle (build/server) inside workerd, so the
// `pnpm test` script builds first. This avoids reimplementing the React Router
// virtual server-build module in tests.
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
        } },
      }),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
