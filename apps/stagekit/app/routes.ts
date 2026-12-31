import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/_index.tsx"),
  route("media/*", "routes/media.tsx"),
  route("admin", "routes/admin.tsx", [
    index("routes/admin._index.tsx"),
    route("theme", "routes/admin.theme.tsx"),
    route("stats", "routes/admin.stats.tsx"),
    route("tracking", "routes/admin.tracking.tsx"),
  ]),
] satisfies RouteConfig;
