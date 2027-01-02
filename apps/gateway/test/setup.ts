import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
await env.DB.batch([
  env.DB.prepare("DELETE FROM apps"),
  ...[
    ["alpha", ["/admin/**", "/Dashboard"], "/admin"],
    ["beta-site", ["/studio/**"]],
    ["orphan", ["/admin/**"]],
    ["gamma", ["/members/**"], "/members"],
    // The one app that takes people with a space of their own.
    ["delta", ["/members/**"], "/members"],
  ].map(([id, prot, admin]) =>
    env.DB.prepare("INSERT INTO apps (id, name, worker_name, manifest, version) VALUES (?, ?, ?, ?, '1.0.0')").bind(
      id,
      id,
      `shp-${id}`,
      JSON.stringify({ id, name: id, resources: {}, protected: prot, access: id === "gamma" || id === "delta" ? "members" : "admins", ...(id === "delta" ? { spaces: true } : {}), ...(admin ? { admin } : {}) }),
    ),
  ),
  env.DB.prepare("INSERT INTO app_hosts (hostname, app_id, kind) VALUES ('a.apps.test','alpha','subdomain'),('hana.example','alpha','custom'),('b.apps.test','beta-site','subdomain'),('o.apps.test','orphan','subdomain'),('c.apps.test','gamma','subdomain'),('d.apps.test','delta','subdomain')"),
]);
