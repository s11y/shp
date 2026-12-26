import type { ReactNode } from "react";
import { NavLink, Outlet } from "react-router";
import { adminLinks } from "../admin/chrome";
import { FlashProvider } from "../admin/flash";
import { StudioMark, focusRing } from "../admin/ui";
import { requireOperator } from "../../src/auth/operator";
import type { Route } from "./+types/admin";

export const links = adminLinks;

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId, name, email } = await requireOperator(request, env);
  const studio = await env.DB.prepare("SELECT name FROM studios WHERE id = ?").bind(studioId).first<{ name: string }>();
  return { studioName: studio?.name ?? "", operator: { name, email } };
}

const sidebarItem = `flex min-h-10 whitespace-nowrap items-center gap-2.5 rounded-lg px-2.5 text-[#555555] hover:bg-[#f5f5f5] ${focusRing}`;

const icon = { "aria-hidden": true, width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8 } as const;

type NavItem = { to: string; label: string; end: boolean; icon: ReactNode; };

const NAV: NavItem[] = [
  {
    to: "/admin",
    label: "ページ",
    end: true,
    icon: (
      <svg {...icon}>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v4h4M9 12h6M9 16h6" />
      </svg>
    ),
  },
  {
    to: "/admin/theme",
    label: "テーマ",
    end: false,
    icon: (
      <svg {...icon}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 0 0 18" />
      </svg>
    ),
  },
  {
    to: "/admin/stats",
    label: "アクセス",
    end: false,
    icon: (
      <svg {...icon}>
        <path d="M4 20h16M7 16v-5M12 16V5M17 16V9" />
      </svg>
    ),
  },
];

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  return (
    <div className="admin-root flex min-h-screen flex-col bg-[#f5f5f5] text-[#111111] md:flex-row">
      <aside className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#e5e5e5] bg-white px-4 py-3 md:w-60 md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:gap-6 md:border-r md:border-b-0 md:px-4 md:py-6">
        <div className="flex min-w-0 items-center gap-2.5 md:px-2">
          <StudioMark />
          <span className="truncate text-[15px] font-bold">{loaderData.studioName}</span>
        </div>
        <p className="min-w-0 text-xs text-[#555555] md:px-2">
          <span className="block truncate font-semibold text-[#111111]">{loaderData.operator.name}</span>
          <span className="block truncate">{loaderData.operator.email}</span>
        </p>
        <nav aria-label="管理メニュー" className="order-last flex w-full flex-wrap gap-0.5 text-sm md:order-none md:w-auto md:flex-col md:flex-nowrap">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `${sidebarItem} ${isActive ? "bg-[#eeeeee] font-semibold text-[#111111]" : ""}`
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-0.5 text-[13px] md:mt-auto md:ml-0 md:flex-col md:items-stretch">
          <a href="/" target="_blank" rel="noopener" className={`${sidebarItem} gap-2`}>
            公開ページを見る
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M7 17L17 7M9 7h8v8" />
            </svg>
            <span className="sr-only">（新しいタブで開きます）</span>
          </a>
          <a href="/_gateway/account" className={sidebarItem}>
            アカウント
          </a>
          <form method="post" action="/_gateway/logout" className="flex flex-col">
            <button type="submit" className={`${sidebarItem} cursor-pointer text-left`}>
              ログアウト
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 pt-6 pb-12 md:px-8 md:pt-7">
        <FlashProvider>
          <Outlet />
        </FlashProvider>
      </main>
    </div>
  );
}
