import type { AppManifest, Role, Space } from "@shp/app-sdk";

export const MEMBER_ROLES = ["owner", "admin", "member"] as const satisfies readonly Role[];
export type MemberRole = Role;

/** What a member may be in one app. Owners and admins need no entry: they are that in every app. */
export const APP_ROLES = ["member", "admin"] as const satisfies readonly Role[];
export type AppRole = (typeof APP_ROLES)[number];

export type AppGrant = { role: AppRole; space: Space };

export type Membership = { role: MemberRole; apps: Record<string, AppGrant> };

export const ROLE_LABELS: Record<MemberRole, string> = { owner: "オーナー", admin: "管理者", member: "メンバー" };

export const NAME_MAX = 60;

export const isMemberRole = (v: unknown): v is MemberRole => (MEMBER_ROLES as readonly unknown[]).includes(v);
export const isAppRole = (v: unknown): v is AppRole => (APP_ROLES as readonly unknown[]).includes(v);

/** What the app is told about this person, or null when they may not open its protected paths. */
export function appAccess(app: Pick<AppManifest, "id" | "access" | "spaces">, { role, apps }: Membership): { role: MemberRole; space: Space } | null {
  if (role !== "member") return { role, space: "shared" };
  const grant = apps[app.id];
  if (!grant || (grant.space === "own" && !app.spaces)) return null;
  // An admin of an app manages what the members share, so someone with a space of their own never is one.
  const granted = grant.space === "own" ? "member" : grant.role;
  return app.access === "admins" && granted !== "admin" ? null : { role: granted, space: grant.space };
}

/** Whether this person works in a space of their own. Neither the members screen nor they themselves change how they sign in. */
export const hasOwnSpace = ({ apps }: Membership): boolean => Object.values(apps).some(({ space }) => space === "own");

/** Whose membership each role may create, change and delete. */
export const MANAGES: Record<MemberRole, readonly MemberRole[]> = {
  owner: MEMBER_ROLES,
  admin: ["member"],
  member: [],
};

export const managesMembers = (role: MemberRole): boolean => MANAGES[role].length > 0;
