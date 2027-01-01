import { defineApp } from "@shp/app-sdk";

export default defineApp({
  id: "sendkit",
  name: "sendkit",
  resources: { d1: ["DB"] },
  secrets: ["RESEND_API_KEY"],
  // React Router fetches the /admin index route as /admin.data, so the gateway must see it too.
  protected: ["/admin/**", "/admin.data"],
  admin: "/admin",
  // Everyone who gets in sees every address and can mail all of them, so there is no lesser role.
  access: "admins",
});
