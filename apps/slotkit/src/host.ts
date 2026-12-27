import { verifyIdentity } from "@shp/app-sdk";
import manifest from "../shp.app";
import { ensureHost, type Host } from "./store";

// The gateway signs the operator's identity for this app. Anything else is a 401: Slotkit has no login of its own.
export async function requireHost(request: Request, env: Env): Promise<Host> {
  const result = await verifyIdentity(request, { publicKeys: JSON.parse(env.SHP_IDENTITY_PUBLIC_KEYS), audience: manifest.id });
  if (!result.ok) throw new Response("Unauthorized", { status: 401 });
  return ensureHost(env.DB, result.identity.sub, result.identity.name);
}
