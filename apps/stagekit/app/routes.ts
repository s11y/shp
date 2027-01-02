import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  // Not under the admin layout: it answers with a file, not a screen.
  route("admin/stats.csv", "routes/admin.stats-csv.ts"),
  // Nor these two: whoever sees them has no studio for the layout to show.
  route("admin/start", "routes/admin.start.tsx"),
  route("admin/stopped", "routes/admin.stopped.tsx"),
  // One file for both: the shared studio's page, and the page of a studio someone owns.
  index("routes/_index.tsx"),
  route(":handle", "routes/_index.tsx", { id: "handle" }),
  route("media/*", "routes/media.tsx"),
  route("admin", "routes/admin.tsx", [
    index("routes/admin._index.tsx"),
    route("theme", "routes/admin.theme.tsx"),
    route("stats", "routes/admin.stats.tsx"),
    route("tracking", "routes/admin.tracking.tsx"),
    route("pages", "routes/admin.pages.tsx"),
  ]),
] satisfies RouteConfig;
