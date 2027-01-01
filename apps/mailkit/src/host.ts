import { PUBLIC_HOST_HEADER, verifyIdentity } from "@shp/app-sdk";
import manifest from "../shp.app";

// The gateway signs the operator's identity for this app. Anything else is a 401: mailkit has no login of its own.
export async function requireOperator(request: Request, env: Env): Promise<{ email: string }> {
  const result = await verifyIdentity(request, { publicKeys: JSON.parse(env.SHP_IDENTITY_PUBLIC_KEYS), audience: manifest.id });
  if (!result.ok) throw new Response("Unauthorized", { status: 401 });
  return { email: result.identity.email };
}

/** Where subscribers reach the app: the public-only host the gateway names, or else the host of this request. */
export function publicOrigin(request: Request): string {
  const url = new URL(request.url);
  const named = request.headers.get(PUBLIC_HOST_HEADER);
  if (named) url.hostname = named;
  return url.origin;
}
