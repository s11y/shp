import { AdminShell, Brand, BRAND_LINK, Icon, NAV_ITEM, Page } from "@shp/ui";
import { FlashProvider } from "@shp/ui/flash";
import { Link, NavLink, Outlet } from "react-router";
import { requireViewer } from "../../src/host";
import type { Route } from "./+types/admin";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const { email } = await requireViewer(request, env);
  return { email };
}

export default function Admin({ loaderData }: Route.ComponentProps) {
  return (
    <AdminShell
      brand={<Link to="/admin" className={BRAND_LINK}><Brand name="shortkit" /></Link>}
      operator={loaderData}
      nav={
        <NavLink to="/admin" className={NAV_ITEM}>
          <Icon d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3" />
          リンク
        </NavLink>
      }
      end={<a href="/_gateway/account" className={NAV_ITEM}>アカウント</a>}
    >
      <title>shortkit</title>
      <FlashProvider>
        <Page>
          <Outlet />
        </Page>
      </FlashProvider>
    </AdminShell>
  );
}
