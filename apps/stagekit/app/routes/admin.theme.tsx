import { redirect } from "react-router";
import { requirePermission } from "../../src/auth/operator";
import type { Route } from "./+types/admin.theme";

// The theme had a screen of its own. Its address opens the design tab.
export async function loader({ request, context }: Route.LoaderArgs) {
  await requirePermission(request, context.cloudflare.env, "editSite");
  throw redirect("/admin?tab=design");
}
