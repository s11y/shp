import { AdminShell, Brand, BRAND_LINK, Icon, NAV_ITEM, Page } from "@shp/ui";
import { FlashProvider } from "@shp/ui/flash";
import { Link, NavLink, Outlet } from "react-router";
import { requireHost } from "../../src/host";
import type { Route } from "./+types/admin";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const { name, email, role } = await requireHost(request, env);
  return { name, email, isAdmin: role !== "member" };
}

const NAV: { to: string; label: string; end: boolean; icon: string; adminOnly?: true }[] = [
  { to: "/admin", label: "予定", end: true, icon: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" },
  { to: "/admin/calendars", label: "カレンダー連携", end: false, icon: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3" },
  { to: "/admin/team", label: "全員の予定", end: false, adminOnly: true, icon: "M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15.5c1.8.7 2.9 2.3 3.5 4.5" },
];

export default function Admin({ loaderData }: Route.ComponentProps) {
  return (
    <AdminShell
      brand={<Link to="/admin" className={BRAND_LINK}><Brand name="Slotkit" /></Link>}
      operator={loaderData}
      nav={NAV.filter((item) => !item.adminOnly || loaderData.isAdmin).map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className={NAV_ITEM}>
          <Icon d={item.icon} />
          {item.label}
        </NavLink>
      ))}
      end={<a href="/_gateway/account" className={NAV_ITEM}>アカウント</a>}
    >
      <title>Slotkit</title>
      <FlashProvider>
        <Page>
          <Outlet />
        </Page>
      </FlashProvider>
    </AdminShell>
  );
}
