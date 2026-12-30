import { verifyIdentity } from "@shp/app-sdk";
import manifest from "../shp.app";
import { ensureOwner, type Viewer } from "./store";

// The gateway signs the operator's identity for this app. Anything else is a 401: shortkit has no login of its own.
export async function requireViewer(request: Request, env: Env): Promise<Viewer & { email: string }> {
  const result = await verifyIdentity(request, { publicKeys: JSON.parse(env.SHP_IDENTITY_PUBLIC_KEYS), audience: manifest.id });
  if (!result.ok) throw new Response("Unauthorized", { status: 401 });
  const { sub, name, email, role } = result.identity;
  await ensureOwner(env.DB, sub, name);
  return { id: sub, name, email, isAdmin: role !== "member" };
}
