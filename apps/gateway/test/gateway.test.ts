import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const get = (host: string, path: string, init: RequestInit = {}) =>
  SELF.fetch(`https://${host}${path}`, { ...init, headers: { ...(init.headers as object), host } });

const echoed = async (res: Response) =>
  (await res.json()) as { app: string; headers: Record<string, string>; url: string; method: string; body: string | null };

describe("host routing", () => {
  it("returns 404 for an unknown host", async () => {
    expect((await get("nope.example", "/")).status).toBe(404);
  });

  it("routes each host to its own app, ignoring case and port", async () => {
    expect((await echoed(await get("a.apps.test", "/"))).app).toBe("alpha");
    expect((await echoed(await get("b.apps.test", "/"))).app).toBe("beta-site");
    expect((await echoed(await get("hana.example", "/"))).app).toBe("alpha");
    expect((await echoed(await get("A.Apps.Test:8787", "/"))).app).toBe("alpha");
  });

  it("returns 502 when the app has no service binding", async () => {
    const res = await get("o.apps.test", "/");
    expect(res.status).toBe(502);
    expect(await res.text()).toContain("orphan");
  });

  it("answers /_gateway/healthz on any host and never forwards /_gateway/", async () => {
    expect((await get("nope.example", "/_gateway/healthz")).status).toBe(200);
    expect((await get("a.apps.test", "/_gateway/healthz")).status).toBe(200);
    expect((await get("a.apps.test", "/_gateway/other")).status).toBe(404);
  });
});

describe("forwarding public paths", () => {
  it("reaches the app anonymously with the original URL, method and body", async () => {
    const res = await get("a.apps.test", "/posts?x=1", { method: "POST", body: "hello" });
    expect(res.status).toBe(200);
    const seen = await echoed(res);
    expect(seen.url).toBe("https://a.apps.test/posts?x=1");
    expect(seen.method).toBe("POST");
    expect(seen.body).toBe("hello");
  });

  it("drops forged x-shp-* headers in any case and keeps other headers", async () => {
    const res = await get("a.apps.test", "/", {
      headers: { "x-shp-identity": "forged", "X-SHP-Role": "owner", cookie: "fan=1", authorization: "Bearer t", "x-other": "kept" },
    });
    const { headers } = await echoed(res);
    expect(Object.keys(headers).filter((h) => h.toLowerCase().startsWith("x-shp-"))).toEqual([]);
    expect(headers.cookie).toBe("fan=1");
    expect(headers.authorization).toBe("Bearer t");
    expect(headers["x-other"]).toBe("kept");
  });

  it("passes Set-Cookie from the app through", async () => {
    const res = await get("b.apps.test", "/");
    expect(res.headers.get("set-cookie")).toBe("fan=beta-site; Path=/; HttpOnly");
  });
});

describe("protected paths", () => {
  const variants = [
    "/admin",
    "/admin/",
    "/admin/a/b",
    "/%61dmin",
    "/%41dmin",
    "/Admin",
    "/ADMIN",
    "/admin/../admin",
    "/x/../admin",
    "/%2e%2e/admin",
    "/admin/%2e%2e/admin",
    "//admin",
    "///admin//a",
    "/./admin",
    "/admin;x",
    "/admin;x=1/a",
    "/ADMIN%2F",
    "/admin%2fa",
    "/admin%5Ca",
    "/%2561dmin",
    "/dashboard",
    "/DASHBOARD/",
  ];
  it.each(variants)("redirects to login for %s", async (path) => {
    expect((await get("a.apps.test", path, { redirect: "manual" })).status).toBe(302);
  });

  it("does not forward protected requests to the app", async () => {
    const res = await get("a.apps.test", "/admin", { method: "POST", body: "x" });
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.text()).toBe("Unauthorized");
  });

  it("uses the protected list of the app that owns the host", async () => {
    expect((await get("b.apps.test", "/admin")).status).toBe(200);
    expect((await get("b.apps.test", "/studio/x", { redirect: "manual" })).status).toBe(302);
  });

  it("leaves lookalike public paths public", async () => {
    for (const p of ["/administrator", "/admins", "/blog/admin", "/%61dministrator"]) {
      expect((await get("a.apps.test", p)).status).toBe(200);
    }
  });

  it("rejects malformed percent-encoding with 400", async () => {
    expect((await get("a.apps.test", "/%E0%A4%A")).status).toBe(400);
  });
});
