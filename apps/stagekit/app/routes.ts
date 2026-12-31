import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  // Not under the admin layout: it answers with a file, not a screen.
  route("admin/stats.csv", "routes/admin.stats-csv.ts"),
  index("routes/_index.tsx"),
  route("media/*", "routes/media.tsx"),
  route("admin", "routes/admin.tsx", [
    index("routes/admin._index.tsx"),
    route("theme", "routes/admin.theme.tsx"),
    route("stats", "routes/admin.stats.tsx"),
    route("tracking", "routes/admin.tracking.tsx"),
  ]),
] satisfies RouteConfig;
