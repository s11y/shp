import { verifyIdentity, type Identity, type Role } from "@shp/app-sdk";
import { redirect } from "react-router";
import manifest from "../../shp.app";
import { ensureStudio, getOwnStudio } from "../db/repo";
import type { PageAddress } from "../domain/handle";
import { can, type Permission } from "../domain/member";

// `address` is where the studio's public page is.
export type Operator = { id: string; name: string; email: string; role: Role; studioId: string; address: PageAddress };

// The gateway signs the operator's identity for this app only. Anything else, including a missing
// header, is a 401: stagekit has no login of its own.
export async function requireIdentity(request: Request, env: Env): Promise<Identity> {
  const result = await verifyIdentity(request, {
    publicKeys: JSON.parse(env.SHP_IDENTITY_PUBLIC_KEYS),
    audience: manifest.id,
  });
  if (!result.ok) throw new Response("Unauthorized", { status: 401 });
  return result.identity;
}

// Every admin screen and action gets its studio here, so this alone decides whose data a person reaches.
async function studioOf({ sub, name, space }: Identity, env: Env): Promise<Pick<Operator, "studioId" | "address">> {
  if (space === "shared") return { studioId: await ensureStudio(env.DB, name), address: null };
  const own = await getOwnStudio(env.DB, sub);
  if (!own) throw redirect("/admin/start");
  if (own.suspended) throw redirect("/admin/stopped");
  return { studioId: own.studioId, address: own.address };
}

export async function requireOperator(request: Request, env: Env): Promise<Operator> {
  const identity = await requireIdentity(request, env);
  const { sub, name, email, role } = identity;
  return { id: sub, name, email, role, ...(await studioOf(identity, env)) };
}

// Server actions call this, not just the menu, so hiding a link is never the only guard.
export async function requirePermission(request: Request, env: Env, permission: Permission): Promise<Operator> {
  const operator = await requireOperator(request, env);
  if (!can(operator.role, permission)) throw new Response("この操作を行う権限がありません", { status: 403 });
  return operator;
}
