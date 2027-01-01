import { AdminShell, Brand, BRAND_LINK, Icon, ICONS, NAV_ITEM, Page } from "@shp/ui";
import { FlashProvider } from "@shp/ui/flash";
import { Link, Outlet, useLocation } from "react-router";
import { requireOperator } from "../../src/host";
import type { Route } from "./+types/admin";

export const loader = ({ request, context: { env } }: Route.LoaderArgs) => requireOperator(request, env);

export default function Admin({ loaderData }: Route.ComponentProps) {
  const { pathname } = useLocation();
  const section = /^\/admin\/(subscribers|import)/.test(pathname) ? "subscribers" : /^\/admin\/settings/.test(pathname) ? "settings" : "mail";
  const item = (name: typeof section, to: string, icon: string, label: string) => (
    <Link to={to} className={NAV_ITEM} aria-current={section === name ? "page" : undefined}><Icon d={icon} />{label}</Link>
  );
  return (
    <AdminShell
      brand={<Link to="/admin" className={BRAND_LINK}><Brand name="sendkit" /></Link>}
      operator={loaderData}
      nav={
        <>
          {item("mail", "/admin", ICONS.mail, "メール")}
          {item("subscribers", "/admin/subscribers", ICONS.people, "購読者")}
          {item("settings", "/admin/settings", ICONS.sliders, "設定")}
        </>
      }
      end={<a href="/_gateway/account" className={NAV_ITEM}>アカウント</a>}
    >
      <title>sendkit</title>
      <FlashProvider>
        <Page>
          <Outlet />
        </Page>
      </FlashProvider>
    </AdminShell>
  );
}
