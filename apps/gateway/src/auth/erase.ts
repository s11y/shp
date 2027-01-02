import { bindingName, IDENTITY_HEADER, signIdentity, SPACE_PATH, type AppId } from "@shp/app-sdk";
import { mainHost } from "../app-host.ts";
import { hasOwnSpace, MANAGES } from "../domain/member.ts";
import type { GatewayEnv } from "../env.ts";
import { deleteMember, deleteOwnSpaceMember, type Actor, type MemberResult } from "./members.ts";
import { loadMembership } from "./session.ts";

/**
 * Has each app the person has a space of their own in delete what is there. True when all of them did.
 * Asking again is harmless, so after a failure the whole deletion can simply be repeated.
 */
async function eraseSpaces(env: GatewayEnv, userId: string, origin: string): Promise<boolean> {
  const user = await env.DB.prepare("SELECT email, name FROM users WHERE id = ?").bind(userId).first<{ email: string; name: string }>();
  if (!user) return true;
  const { results } = await env.DB.prepare("SELECT app_id FROM member_apps WHERE user_id = ? AND space = 'own'").bind(userId).all<{ app_id: AppId }>();
  for (const { app_id: appId } of results) {
    const app = env[bindingName(appId)] as Fetcher | undefined;
    const token = await signIdentity(JSON.parse(env.IDENTITY_PRIVATE_KEY), { sub: userId, ...user, role: "member", space: "own", aud: appId });
    // The app's own host, by which it knows its public pages.
    const url = new URL(SPACE_PATH, origin);
    url.hostname = (await mainHost(env.DB, appId)) ?? url.hostname;
    try {
      const res = await app?.fetch(url.href, { method: "DELETE", headers: { [IDENTITY_HEADER]: token } });
      // Only 204 means the app knows this request: an app from before it may answer anything else.
      if (res?.status === 204) continue;
      console.error(`${appId} did not erase a space: ${res ? res.status : "no service binding"}`);
    } catch (error) {
      console.error(`${appId} did not erase a space`, error);
    }
    return false;
  }
  return true;
}

/** Deletes a member. What the members share stays; a space of the person's own goes first, or nothing is deleted. */
export async function removeMember(env: GatewayEnv, origin: string, actor: Actor, userId: string): Promise<MemberResult> {
  const membership = userId === actor.id ? null : await loadMembership(env.DB, userId);
  if (membership && hasOwnSpace(membership) && MANAGES[actor.role].includes(membership.role) && !(await eraseSpaces(env, userId, origin))) {
    return { ok: false, reason: "appFailed" };
  }
  return deleteMember(env.DB, actor, userId);
}

/** Someone with a space of their own leaves, and takes everything along. */
export async function leave(env: GatewayEnv, origin: string, userId: string): Promise<MemberResult> {
  if (!(await eraseSpaces(env, userId, origin))) return { ok: false, reason: "appFailed" };
  return deleteOwnSpaceMember(env.DB, userId);
}
