// The in-memory account a `--dry-run` runs against, started from what the real account remembers.
import path from "node:path";
import { GATEWAY_DB } from "./cloud.ts";
import type { FakeCloud } from "./fake-cloud.ts";
import { writeDbConfig, type GatewayPaths } from "./gateway.ts";
import { must, type Runner } from "./runner.ts";
import { findState, saveAdoption, writeSettings, type State } from "./state.ts";

/** `real` is only read from (`d1 list` and SELECTs). `p.home` is the dry run's own directory. */
export function seedDryRun(fake: FakeCloud, real: Runner, p: GatewayPaths, log: (m: string) => void): void {
  fake.seedGateway(GATEWAY_DB, path.join(p.gatewaySrcDir, "migrations"));
  let state: State | undefined;
  try {
    state = findState(real, p);
  } catch (e) {
    log(`[dry-run] could not read the real settings, so starting without any: ${e instanceof Error ? e.message : e}`);
  }
  if (state) {
    const config = writeDbConfig(p, fake.d1.get(GATEWAY_DB)!.uuid);
    writeSettings(fake, config, state);
    for (const [appId, adopt] of Object.entries(state.adopt)) {
      saveAdoption(fake, config, appId, adopt);
      // Adopted resources must exist for the commands that look them up.
      for (const name of Object.values(adopt.d1 ?? {})) if (!fake.d1.has(name)) must(fake, ["d1", "create", name]);
      for (const name of Object.values(adopt.r2 ?? {})) fake.r2.add(name);
      for (const title of Object.values(adopt.kv ?? {})) if (!fake.kv.has(title)) must(fake, ["kv", "namespace", "create", title]);
    }
  }
  fake.calls.length = 0;
}
