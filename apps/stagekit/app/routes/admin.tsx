import { AdminShell, Brand, BRAND_LINK, Button, Icon, NAV_ITEM } from "@shp/ui";
import { useCopy } from "@shp/ui/copy";
import { FlashProvider } from "@shp/ui/flash";
import { Link, NavLink, Outlet } from "react-router";
import { adminLinks } from "../admin/chrome";
import { requireOperator } from "../../src/auth/operator";
import { pagePath } from "../../src/domain/handle";
import type { Route } from "./+types/admin";

export const links = adminLinks;

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId, address, email } = await requireOperator(request, env);
  const studio = await env.DB.prepare("SELECT name FROM studios WHERE id = ?").bind(studioId).first<{ name: string }>();
  return { studioName: studio?.name ?? "", pagePath: pagePath(address), operator: { email } };
}

const NAV = [
  { to: "/admin", label: "編集", end: true, icon: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" },
  { to: "/admin/stats", label: "アクセス", end: false, icon: "M4 20h16M7 16v-5M12 16V5M17 16V9" },
  { to: "/admin/tracking", label: "外部計測", end: false, icon: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 2v4M12 18v4M2 12h4M18 12h4" },
];

function CopyPageUrl({ path }: { path: string }) {
  const { copy, result } = useCopy({ path });
  return (
    <Button variant="bare" className={NAV_ITEM} onClick={copy}>
      <span aria-live="polite">{result ?? "URL をコピー"}</span>
    </Button>
  );
}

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
          <a href={loaderData.pagePath} target="_blank" rel="noopener" className={NAV_ITEM}>
            公開ページを見る
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M7 17L17 7M9 7h8v8" />
            </svg>
            <span className="sr-only">（新しいタブで開きます）</span>
          </a>
          <CopyPageUrl path={loaderData.pagePath} />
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
