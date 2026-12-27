// Prepares local dev: a key pair and secrets in dev/.dev.vars, dev/web.local.jsonc carrying the public half,
// and local D1 databases with the migrations and the gateway seed applied. Safe to run again.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { generateKeyPair } from "../../../packages/app-sdk/src/identity.ts";

const dev = new URL(".", import.meta.url).pathname;
const vars = `${dev}.dev.vars`;
const local = `${dev}web.local.jsonc`;
const state = ".wrangler/dev";

if (!existsSync(vars) || !existsSync(local)) {
  const { publicKey, privateKey } = await generateKeyPair();
  const secret = () => randomBytes(24).toString("hex");
  writeFileSync(vars, `BETTER_AUTH_SECRET=${secret()}\nSETUP_TOKEN=${secret()}\nIDENTITY_PRIVATE_KEY=${JSON.stringify(privateKey)}\n`);
  const web = readFileSync(`${dev}web.jsonc`, "utf8").replace(
    /"SHP_IDENTITY_PUBLIC_KEYS": ".*?\]"/,
    () => `"SHP_IDENTITY_PUBLIC_KEYS": ${JSON.stringify(JSON.stringify([publicKey]))}`,
  );
  writeFileSync(local, web);
}

const wrangler = (...args: string[]) => execFileSync("wrangler", [...args, "--local", "--persist-to", state], { stdio: "inherit" });
wrangler("d1", "migrations", "apply", "shp-gateway", "-c", "dev/gateway.jsonc");
wrangler("d1", "migrations", "apply", "shp-stagekit--db", "-c", "dev/web.local.jsonc");
wrangler("d1", "execute", "shp-gateway", "-c", "dev/gateway.jsonc", "--file", "dev/seed.sql");

const token = /^SETUP_TOKEN=(.*)$/m.exec(readFileSync(vars, "utf8"))![1];
console.log(`\nStart with \`pnpm --filter @stagekit/web local\`, then create the owner at:\nhttp://stagekit.apps.localhost:8787/_gateway/setup?token=${token}`);
