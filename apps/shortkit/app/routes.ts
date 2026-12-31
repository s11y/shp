import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("admin", "routes/admin.tsx", [
    index("routes/admin.home.tsx"),
    route("new", "routes/admin.new.tsx"),
    route("links/:slug", "routes/admin.link.tsx"),
  ]),
  route(":slug", "routes/redirect.tsx"),
] satisfies RouteConfig;
