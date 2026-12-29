import { AdminShell, Brand, BRAND_LINK, Icon, NAV_ITEM } from "@shp/ui";
import { FlashProvider } from "@shp/ui/flash";
import { Link, NavLink, Outlet } from "react-router";
import { adminLinks } from "../admin/chrome";
import { requireOperator } from "../../src/auth/operator";
import type { Route } from "./+types/admin";

export const links = adminLinks;

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId, name, email } = await requireOperator(request, env);
  const studio = await env.DB.prepare("SELECT name FROM studios WHERE id = ?").bind(studioId).first<{ name: string }>();
  return { studioName: studio?.name ?? "", operator: { name, email } };
}

const NAV = [
  { to: "/admin", label: "編集", end: true, icon: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" },
  { to: "/admin/stats", label: "アクセス", end: false, icon: "M4 20h16M7 16v-5M12 16V5M17 16V9" },
];

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  return (
    <AdminShell
      brand={<Link to="/admin" className={BRAND_LINK}><Brand name={loaderData.studioName} /></Link>}
      operator={loaderData.operator}
      nav={NAV.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className={NAV_ITEM}>
          <Icon d={item.icon} />
          {item.label}
        </NavLink>
      ))}
      end={
        <>
          <a href="/" target="_blank" rel="noopener" className={NAV_ITEM}>
            公開ページを見る
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M7 17L17 7M9 7h8v8" />
            </svg>
            <span className="sr-only">（新しいタブで開きます）</span>
          </a>
          <a href="/_gateway/account" className={NAV_ITEM}>
            アカウント
          </a>
        </>
      }
    >
      <title>stagekit</title>
      <FlashProvider>
        <Outlet />
      </FlashProvider>
    </AdminShell>
  );
}
