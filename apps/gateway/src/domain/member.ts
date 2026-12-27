import type { AppManifest, Role } from "@shp/app-sdk";

export const MEMBER_ROLES = ["owner", "admin", "member"] as const satisfies readonly Role[];
export type MemberRole = Role;

/** What a member may be in one app. Owners and admins need no entry: they are that in every app. */
export const APP_ROLES = ["member", "admin"] as const satisfies readonly Role[];
export type AppRole = (typeof APP_ROLES)[number];

export type Membership = { role: MemberRole; apps: Record<string, AppRole> };

export const ROLE_LABELS: Record<MemberRole, string> = { owner: "オーナー", admin: "管理者", member: "メンバー" };

export const isMemberRole = (v: unknown): v is MemberRole => (MEMBER_ROLES as readonly unknown[]).includes(v);
export const isAppRole = (v: unknown): v is AppRole => (APP_ROLES as readonly unknown[]).includes(v);

/** The role the app is told, or null when this person may not open its protected paths. */
export function appRole(app: Pick<AppManifest, "id" | "access">, { role, apps }: Membership): MemberRole | null {
  if (role !== "member") return role;
  const granted = apps[app.id];
  return granted === undefined || (app.access === "admins" && granted !== "admin") ? null : granted;
}

/** Whose membership each role may create, change and delete. */
export const MANAGES: Record<MemberRole, readonly MemberRole[]> = {
  owner: MEMBER_ROLES,
  admin: ["member"],
  member: [],
};

export const managesMembers = (role: MemberRole): boolean => MANAGES[role].length > 0;
