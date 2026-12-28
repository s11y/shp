// What already uses a hostname on Cloudflare. wrangler asks before it takes a hostname over only when it
// runs in a terminal; the CLI runs it without one, and then it replaces the DNS record without asking.
import { GATEWAY_WORKER } from "./cloud.ts";
import { must, type Runner } from "./runner.ts";

export type DomainConflict = { kind: "dns" } | { kind: "worker"; service: string };
export type FindDomainConflict = (hostname: string) => Promise<DomainConflict | undefined>;

type Credentials = { type: "oauth" | "api_token"; token: string } | { type: "api_key"; key: string; email: string };
type Changeset = { updated: { id: string; modified?: boolean }[]; conflicting: unknown[] };

function wranglerJson<T>(runner: Runner, args: string[]): T {
  const out = must(runner, args);
  try {
    return JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as T;
  } catch {
    // The output can hold a token, so it stays out of the message.
    throw new Error(`Could not read the output of wrangler ${args.join(" ")}`);
  }
}

function accountId(runner: Runner): string {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
  const { accounts } = wranglerJson<{ accounts?: { id: string }[] }>(runner, ["whoami", "--json"]);
  if (accounts?.length !== 1) throw new Error("Could not tell which Cloudflare account to use. Set CLOUDFLARE_ACCOUNT_ID.");
  return accounts[0]!.id;
}

/** Asks the endpoint wrangler reads before its own confirmation prompt. It changes nothing. */
export function domainConflictFinder(runner: Runner, fetchFn: typeof fetch): FindDomainConflict {
  return async (hostname) => {
    const base = `https://api.cloudflare.com/client/v4/accounts/${accountId(runner)}/workers`;
    const auth = wranglerJson<Credentials>(runner, ["auth", "token", "--json"]);
    const headers = {
      "content-type": "application/json",
      ...(auth.type === "api_key" ? { "x-auth-key": auth.key, "x-auth-email": auth.email } : { authorization: `Bearer ${auth.token}` }),
    };
    const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
      const res = await fetchFn(`${base}${path}`, { ...init, headers });
      const body = (await res.json().catch(() => undefined)) as { success: boolean; result: T; errors?: { message: string }[] } | undefined;
      if (!body?.success) throw new Error(`Could not check whether ${hostname} is in use, so nothing was changed: ${body?.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`}`);
      return body.result;
    };

    const changes = await call<Changeset>(`/scripts/${GATEWAY_WORKER}/domains/changeset?replace_state=true`, { method: "POST", body: JSON.stringify([{ hostname }]) });
    for (const { id } of changes.updated.filter((d) => d.modified)) {
      const { service } = await call<{ service: string }>(`/domains/records/${id}`);
      if (service !== GATEWAY_WORKER) return { kind: "worker", service };
    }
    return changes.conflicting.length ? { kind: "dns" } : undefined;
  };
}
