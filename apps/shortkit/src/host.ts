import { PUBLIC_HOST_HEADER, verifyIdentity } from "@shp/app-sdk";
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

/** Where the short links are: the public-only host the gateway names, or else the host the admin is open on. */
export function shortHost(request: Request): { host: string; origin: string } {
  const url = new URL(request.url);
  const named = request.headers.get(PUBLIC_HOST_HEADER);
  if (named) url.hostname = named;
  return { host: url.host, origin: url.origin };
}

/** The hosts that answer short links. A link to one of them could loop. */
export const ownHostnames = (request: Request): string[] => [new URL(request.url).hostname, new URL(shortHost(request).origin).hostname];
