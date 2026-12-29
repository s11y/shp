import { verifyIdentity, type Role } from "@shp/app-sdk";
import manifest from "../shp.app";
import { ensureHost, type Host } from "./store";

// The gateway signs the operator's identity for this app. Anything else is a 401: slotkit has no login of its own.
export async function requireHost(request: Request, env: Env): Promise<Host & { email: string; role: Role }> {
  const result = await verifyIdentity(request, { publicKeys: JSON.parse(env.SHP_IDENTITY_PUBLIC_KEYS), audience: manifest.id });
  if (!result.ok) throw new Response("Unauthorized", { status: 401 });
  const { sub, name, email, role } = result.identity;
  return { ...(await ensureHost(env.DB, sub, name)), email, role };
}

/** For what reaches into other people's things. The gateway decides who is an admin here. */
export async function requireAdmin(request: Request, env: Env) {
  const host = await requireHost(request, env);
  if (host.role === "member") throw new Response("Forbidden", { status: 403 });
  return host;
}
