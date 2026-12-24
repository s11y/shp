import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

export type RunResult = { ok: boolean; out: string };

/** The only door to Cloudflare. Tests and `--dry-run` swap in a fake. */
export interface Runner {
  wrangler(args: string[], opts?: { input?: string }): RunResult;
}

export function wranglerRunner(): Runner {
  return {
    wrangler(args, opts) {
      const bin = path.join(path.dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
      const res = spawnSync(process.execPath, [bin, ...args], {
        encoding: "utf8",
        input: opts?.input,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, CI: "1", NO_COLOR: "1", WRANGLER_SEND_METRICS: "false" },
      });
      return { ok: res.status === 0, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
    },
  };
}

export function must(runner: Runner, args: string[], opts?: { input?: string }): string {
  const res = runner.wrangler(args, opts);
  if (!res.ok) throw new Error(`wrangler ${args.join(" ")} failed:\n${res.out}`);
  return res.out;
}

/** Wraps a runner so every call is printed. Secret values (stdin) are never printed. */
export function tracing(inner: Runner, print: (line: string) => void): Runner {
  return {
    wrangler(args, opts) {
      const shown = args.map((a) => (a.length > 160 ? `${a.slice(0, 160)}...` : a));
      print(`wrangler ${shown.map((a) => (/[\s'"]/.test(a) ? JSON.stringify(a) : a)).join(" ")}${opts?.input !== undefined ? "   < <stdin redacted>" : ""}`);
      return inner.wrangler(args, opts);
    },
  };
}

/** wrangler prints banners before JSON; take from the first bracket. */
export function parseJsonOutput(out: string): unknown {
  const start = out.search(/[[{]/);
  if (start === -1) throw new Error(`No JSON in wrangler output:\n${out}`);
  return JSON.parse(out.slice(start));
}
