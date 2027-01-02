import type { Role } from "@shp/app-sdk";

/** `managePages`: see and stop the pages other people own. */
export type Permission = "editSite" | "managePages";

// The gateway decides who may open /admin. Inside stagekit every role the gateway lets in edits
// the profile and the theme. Someone with a space of their own always comes as a member.
export const PERMISSIONS: Record<Role, Record<Permission, boolean>> = {
  owner: { editSite: true, managePages: true },
  admin: { editSite: true, managePages: true },
  member: { editSite: true, managePages: false },
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role][permission];
}
