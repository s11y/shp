import { NavLink, Outlet } from "react-router";
import { requireHost } from "../../src/host";
import type { Route } from "./+types/admin";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  return { name: (await requireHost(request, env)).name };
}

export default function Admin({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <title>Slotkit</title>
      <nav className="admin-nav">
        <NavLink to="/admin" end className="brand">Slotkit</NavLink>
        <NavLink to="/admin" end>予定</NavLink>
        <NavLink to="/admin/calendars">カレンダー連携</NavLink>
        <span className="who">{loaderData.name}</span>
      </nav>
      <main className="wide"><Outlet /></main>
    </>
  );
}
