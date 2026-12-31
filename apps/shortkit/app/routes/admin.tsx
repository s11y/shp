import { AdminShell, Brand, BRAND_LINK, Icon, ICONS, NAV_ITEM, Page } from "@shp/ui";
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
          <Icon d={ICONS.link} />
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
