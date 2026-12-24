import type { Role } from "@shp/app-sdk";

export const MEMBER_ROLES = ["owner", "admin", "member"] as const satisfies readonly Role[];
export type MemberRole = Role;

export const ROLE_LABELS: Record<MemberRole, string> = { owner: "オーナー", admin: "管理者", member: "メンバー" };

export const isMemberRole = (v: unknown): v is MemberRole => (MEMBER_ROLES as readonly unknown[]).includes(v);

/** manifest.access: "admins" opens protected paths to owner/admin, "members" to every role. */
export function canAccess(access: "admins" | "members", role: MemberRole): boolean {
  return access === "members" || role === "owner" || role === "admin";
}

export type Permission = "viewMembers" | "manageMembers";

/** Who may do what on the gateway's own screens. Add a column here, not an `if (role === …)` at the call site. */
export const PERMISSIONS: Record<MemberRole, Record<Permission, boolean>> = {
  owner: { viewMembers: true, manageMembers: true },
  admin: { viewMembers: true, manageMembers: false },
  member: { viewMembers: false, manageMembers: false },
};

export const can = (role: MemberRole, permission: Permission): boolean => PERMISSIONS[role][permission];
