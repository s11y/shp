import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/signup.tsx"),
  route("confirm/:token", "routes/confirm.tsx"),
  route("webhooks/resend", "routes/webhook.ts"),
  route("admin", "routes/admin.tsx", [
    index("routes/admin.home.tsx"),
    route("new", "routes/admin.new.tsx"),
    route("campaigns/:id", "routes/admin.campaign.tsx"),
    route("subscribers", "routes/admin.subscribers.tsx"),
    route("import", "routes/admin.import.tsx"),
    route("settings", "routes/admin.settings.tsx"),
  ]),
  route("admin/subscribers.csv", "routes/admin.csv.ts"),
] satisfies RouteConfig;
