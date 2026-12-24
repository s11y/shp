import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GATEWAY_WORKER } from "./cloud.ts";
import { must, type Runner } from "./runner.ts";
// The entry Worker used in workers.dev mode. It exists only so that `<id>.<subdomain>.workers.dev`
// reaches the gateway: workers.dev hostnames cannot be routed to another Worker, so each app gets a
// tiny Worker named `<id>` whose service binding GATEWAY points at `shp-gateway`. The request is
// passed on unchanged, so the gateway still sees `<id>.<subdomain>.workers.dev` as the Host.
export const ENTRY_WORKER_SOURCE = `export default {
  fetch(request, env) {
    return env.GATEWAY.fetch(request);
  },
};
`;

export const ENTRY_COMPATIBILITY_DATE = "2026-11-01";

export const entryConfigPath = (home: string, id: string): string => path.join(home, "apps", id, "entry", "wrangler.json");

/** Writes `<home>/apps/<id>/entry/` (the module and its config) and deploys it as the Worker `<id>`. Returns the config path. */
export function deployEntryWorker(runner: Runner, home: string, id: string, log: (m: string) => void): string {
  const file = entryConfigPath(home, id);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(path.join(path.dirname(file), "entry.js"), ENTRY_WORKER_SOURCE);
  const config = {
    name: id,
    main: "entry.js",
    compatibility_date: ENTRY_COMPATIBILITY_DATE,
    workers_dev: true,
    preview_urls: false,
    services: [{ binding: "GATEWAY", service: GATEWAY_WORKER }],
  };
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  must(runner, ["deploy", "-c", file]);
  log(`Deployed the entry Worker ${id} (workers.dev -> ${GATEWAY_WORKER}).`);
  return file;
}

export function deleteEntryWorker(runner: Runner, id: string, log: (m: string) => void): void {
  const deleted = runner.wrangler(["delete", id, "--force"]);
  if (deleted.ok) log(`Deleted the entry Worker ${id}.`);
  else if (/not found|does not exist|10007/i.test(deleted.out)) log(`Entry Worker ${id} is already gone.`);
  else throw new Error(`wrangler delete failed:\n${deleted.out}`);
}
