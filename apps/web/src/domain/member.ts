import type { Role } from "@shp/app-sdk";

export type Permission = "editSite";

// The gateway decides who may open /admin. Inside Stagekit every role the gateway lets in edits
// the profile and the theme, so the table is flat today; it stays so a later permission has one place to go.
export const PERMISSIONS: Record<Role, Record<Permission, boolean>> = {
  owner: { editSite: true },
  admin: { editSite: true },
  member: { editSite: true },
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role][permission];
}
