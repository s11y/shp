#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { domainAdd, domainList, domainRemove, install, release, remove, setup, type Ctx } from "./commands.ts";
import { domainConflictFinder } from "./custom-domain.ts";
import { FakeCloud } from "./fake-cloud.ts";
import { resetPassword } from "./reset-password.ts";
import { seedDryRun } from "./dry-run.ts";
import { signupDisable, signupEnable } from "./signup.ts";
import type { Adoption } from "./state.ts";
import { tracing, wranglerRunner } from "./runner.ts";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const USAGE = `Usage:
  shp setup --domain <apps domain> [--zone <zone>] [--rotate-key] [--new-token]
  shp setup --workers-dev [--subdomain <name>] [--rotate-key] [--new-token]   (no domain: <id>.<subdomain>.workers.dev)
  shp install <release URL | app dir | shp-app.tar.gz> [--use-d1 BINDING=name] [--use-r2 BINDING=name] [--use-kv BINDING=title]
  shp deploy [app dir] [--use-d1 ...] [--use-r2 ...] [--use-kv ...]
  shp delete <id> [--purge]
  shp domain add <app id | gateway> <hostname>   (it then stops answering on workers.dev)
  shp domain add <app id> <hostname> --public    (public pages only, no admin or sign-in there; workers.dev stays)
  shp domain remove <hostname>
  shp domain list [app id | gateway]
  shp release [app dir] [--version <v>] [--out <file>]
  shp signup enable <app id> --terms-url <https URL> --privacy-url <https URL> --terms-version <version>
                         (anyone with a Google account may sign up for a space of their own in the app)
  shp signup disable     (nobody new; those who signed up still sign in)
  shp reset-password <email>   (new one-time password for an operator; ends their sessions)
Global: --home <dir> for generated files (default <repo>/.shp)  --dry-run (print the wrangler commands against an in-memory fake account, started from the real settings read-only)`;

/** `DB=stagekit` pairs -> { DB: "stagekit" } */
function bindings(pairs: string[] | undefined, flag: string): Record<string, string> | undefined {
  if (!pairs?.length) return undefined;
  return Object.fromEntries(
    pairs.map((p) => {
      const [binding, name, ...extra] = p.split("=");
      if (!binding || !name || extra.length) throw new Error(`${flag} wants BINDING=name, got "${p}"`);
      return [binding, name];
    }),
  );
}

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      domain: { type: "string" },
      "workers-dev": { type: "boolean" },
      subdomain: { type: "string" },
      "use-d1": { type: "string", multiple: true },
      "use-r2": { type: "string", multiple: true },
      "use-kv": { type: "string", multiple: true },
      zone: { type: "string" },
      "rotate-key": { type: "boolean" },
      "new-token": { type: "boolean" },
      purge: { type: "boolean" },
      public: { type: "boolean" },
      version: { type: "string" },
      "terms-url": { type: "string" },
      "privacy-url": { type: "string" },
      "terms-version": { type: "string" },
      out: { type: "string" },
      home: { type: "string" },
      "dry-run": { type: "boolean" },
    },
  });
  const [command, arg, arg2] = positionals;
  const realHome = path.resolve(values.home ?? path.join(REPO, ".shp"));
  // A dry run writes its generated files apart, so they never replace the real ones.
  const home = values["dry-run"] ? path.join(realHome, "dry-run") : realHome;
  const gatewaySrcDir = path.join(REPO, "apps", "gateway");
  const log = (m: string) => console.log(m);

  let runner = wranglerRunner();
  // Only reads, so a dry run also asks the real account.
  const findDomainConflict = domainConflictFinder(runner, fetch);
  if (values["dry-run"]) {
    const fake = new FakeCloud();
    seedDryRun(fake, runner, { home, gatewaySrcDir }, log);
    runner = tracing(fake, (line) => log(`[dry-run] ${line}`));
    log(`[dry-run] nothing is written to Cloudflare; commands run against an in-memory account seeded from the real settings. Generated files: ${home}`);
  }
  mkdirSync(home, { recursive: true });
  const ctx = { runner, home, gatewaySrcDir, log, fetch, findDomainConflict } satisfies Ctx;
  const adopt: Adoption = { d1: bindings(values["use-d1"], "--use-d1"), r2: bindings(values["use-r2"], "--use-r2"), kv: bindings(values["use-kv"], "--use-kv") };
  const adoption = adopt.d1 || adopt.r2 || adopt.kv ? adopt : undefined;

  switch (command) {
    case "setup":
      return setup(ctx, { domain: values.domain, zone: values.zone, workersDev: values["workers-dev"], subdomain: values.subdomain, rotateKey: values["rotate-key"], newToken: values["new-token"] });
    case "install":
      if (!arg) throw new Error("install needs a release URL, directory or .tar.gz");
      return install(ctx, arg, { version: values.version, adopt: adoption });
    case "deploy":
      return install(ctx, arg ?? ".", { version: values.version, adopt: adoption });
    case "delete":
      if (!arg) throw new Error("delete needs an app id");
      return remove(ctx, arg, { purge: values.purge });
    case "domain":
      if (arg === "add" && positionals[2] && positionals[3]) return domainAdd(ctx, positionals[2], positionals[3], { public: values.public });
      if (arg === "remove" && arg2) return domainRemove(ctx, arg2);
      if (arg === "list") return domainList(ctx, arg2);
      throw new Error("usage: shp domain add <app id | gateway> <hostname> [--public] | remove <hostname> | list [app id | gateway]");
    case "release":
      await release(ctx, arg ?? ".", { version: values.version, out: values.out });
      return;
    case "signup":
      if (arg === "enable" && arg2) return signupEnable(ctx, arg2, { termsUrl: values["terms-url"], privacyUrl: values["privacy-url"], termsVersion: values["terms-version"] });
      if (arg === "disable") return signupDisable(ctx);
      throw new Error("usage: shp signup enable <app id> --terms-url <URL> --privacy-url <URL> --terms-version <version> | disable");
    case "reset-password":
      if (!arg) throw new Error("reset-password needs the operator's email");
      return resetPassword(ctx, arg);
    default:
      console.error(USAGE);
      process.exit(1);
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`\n${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
