import type { ReactNode } from "react";
import { NavLink, Outlet } from "react-router";
import { requireHost } from "../../src/host";
import type { Route } from "./+types/admin";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const { name, email, role } = await requireHost(request, env);
  return { name, email, isAdmin: role !== "member" };
}

const Icon = ({ d }: { d: string }) => (
  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={d} /></svg>
);

const NAV: { to: string; label: string; end: boolean; icon: ReactNode; adminOnly?: true }[] = [
  { to: "/admin", label: "予定", end: true, icon: <Icon d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" /> },
  { to: "/admin/calendars", label: "カレンダー連携", end: false, icon: <Icon d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3" /> },
  { to: "/admin/team", label: "全員の予定", end: false, adminOnly: true, icon: <Icon d="M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15.5c1.8.7 2.9 2.3 3.5 4.5" /> },
];

export default function Admin({ loaderData }: Route.ComponentProps) {
  return (
    <div className="admin">
      <title>Slotkit</title>
      <aside>
        <div className="brand"><span className="mark" aria-hidden>S</span>Slotkit</div>
        <p className="who"><strong>{loaderData.name}</strong><span>{loaderData.email}</span></p>
        <nav aria-label="管理メニュー">
          {NAV.filter((item) => !item.adminOnly || loaderData.isAdmin).map((item) => <NavLink key={item.to} to={item.to} end={item.end} className="nav-item">{item.icon}{item.label}</NavLink>)}
        </nav>
        <div className="account">
          <a href="/_gateway/account" className="nav-item">アカウント</a>
          <form method="post" action="/_gateway/logout"><button className="nav-item">ログアウト</button></form>
        </div>
      </aside>
      <main><Outlet /></main>
    </div>
  );
}
