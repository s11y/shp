import { verifyIdentity, type Role } from "@shp/app-sdk";
import manifest from "../../shp.app";
import { ensureStudio } from "../db/repo";
import { can, type Permission } from "../domain/member";

export type Operator = { id: string; name: string; email: string; role: Role; studioId: string };

// The gateway signs the operator's identity for this app only. Anything else, including a missing
// header, is a 401: Stagekit has no login of its own.
export async function requireOperator(request: Request, env: Env): Promise<Operator> {
  const result = await verifyIdentity(request, {
    publicKeys: JSON.parse(env.SHP_IDENTITY_PUBLIC_KEYS),
    audience: manifest.id,
  });
  if (!result.ok) throw new Response("Unauthorized", { status: 401 });
  const { sub, name, email, role } = result.identity;
  const studioId = await ensureStudio(env.DB, name);
  return { id: sub, name, email, role, studioId };
}

// Server actions call this, not just the menu, so hiding a link is never the only guard.
export async function requirePermission(request: Request, env: Env, permission: Permission): Promise<Operator> {
  const operator = await requireOperator(request, env);
  if (!can(operator.role, permission)) throw new Response("この操作を行う権限がありません", { status: 403 });
  return operator;
}
