import { defineApp } from "@shp/app-sdk";

export default defineApp({
  id: "slotkit",
  name: "Slotkit",
  resources: { d1: ["DB"] },
  // React Router fetches the /admin index route as /admin.data, so the gateway must see it too.
  protected: ["/admin/**", "/admin.data"],
  admin: "/admin",
  access: "members",
});
