import { defineApp } from "@shp/app-sdk";

export default defineApp({
  id: "stagekit",
  name: "stagekit",
  resources: { d1: ["DB"], r2: ["MEDIA"] },
  // React Router fetches the /admin index route as /admin.data (the others live under /admin/), so the gateway must see it too.
  protected: ["/admin/**", "/admin.data"],
  admin: "/admin",
  access: "members",
  spaces: true,
});
