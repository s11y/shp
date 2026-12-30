import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { get, login, OWNER, post, resetDb, setupOwner } from "./helpers";

const GATEWAY = "gateway.apps.test";
// Sorts before alpha's other hosts, so nothing picks another by luck.
const PUBLIC = "aaa.example";
const MAIN = "hana.example";

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("UPDATE apps SET manifest = json_set(manifest, '$.protected', json('[\"/admin/**\",\"/admin.data\"]')) WHERE id = 'alpha'"),
    env.DB.prepare(`INSERT INTO app_hosts (hostname, app_id, kind, public_only) VALUES ('${PUBLIC}','alpha','custom',1), ('zzz.example','alpha','custom',1)`),
    // gamma has nowhere but a public-only host.
    env.DB.prepare("UPDATE app_hosts SET public_only = 1 WHERE app_id = 'gamma'"),
  ]);
});

let cookie = "";
beforeEach(async () => {
  await resetDb();
  await setupOwner();
  cookie = (await login(OWNER.email, OWNER.password, MAIN))!;
});

const seenBy = async (res: Response) => {
  expect(res.status).toBe(200);
  return ((await res.json()) as { headers: Record<string, string> }).headers;
};

describe("public-only host", () => {
  it.each(["/admin", "/admin/a?x=1&y=%2F", "/admin.data?_routes=a", "/%61dmin", "/Admin", "//admin", "/x/../admin", "/%2561dmin"])(
    "sends %s to the same path and query on the main host, signed in or not",
    async (path) => {
      const asked = new URL(`https://${PUBLIC}${path}`);
      for (const who of [undefined, cookie]) {
        const res = await get(path, who, PUBLIC);
        expect(res.status).toBe(302);
        expect(res.headers.get("location")).toBe(`https://${MAIN}${asked.pathname}${asked.search}`);
      }
    },
  );

  it("keeps the port, and redirects HEAD too", async () => {
    const res = await get("/admin", cookie, `${PUBLIC}:8787`);
    expect(res.headers.get("location")).toBe(`https://${MAIN}:8787/admin`);
    const head = await SELF.fetch(`https://${PUBLIC}/admin`, { method: "HEAD", redirect: "manual", headers: { cookie } });
    expect([head.status, head.headers.get("location")]).toEqual([302, `https://${MAIN}/admin`]);
  });

  it("refuses other methods on protected paths", async () => {
    expect((await post("/admin", { a: "1" }, cookie, PUBLIC)).status).toBe(404);
    expect((await post("/admin.data", { a: "1" }, undefined, PUBLIC)).status).toBe(404);
  });

  it("answers 404 on protected paths when the app has no other host", async () => {
    const res = await get("/members/a", cookie, "c.apps.test");
    expect([res.status, res.headers.get("location")]).toEqual([404, null]);
  });

  it("has no sign-in: /_gateway/ is 404 except healthz", async () => {
    for (const path of ["/_gateway", "/_gateway/", "/_gateway/login", "/_gateway/sso?token=x", "/_gateway/setup", "/_gateway/open/alpha", "/_gateway/account", "/_gateway/api/auth/get-session", "/%5Fgateway/login"]) {
      expect([path, (await get(path, cookie, PUBLIC)).status]).toEqual([path, 404]);
    }
    expect((await post("/_gateway/login", OWNER, undefined, PUBLIC)).status).toBe(404);
    expect((await get("/_gateway/healthz", undefined, PUBLIC)).status).toBe(200);
  });

  it("serves public paths without an identity, naming the public host", async () => {
    const headers = await seenBy(await get("/spring", cookie, PUBLIC));
    expect(headers["x-shp-identity"]).toBeUndefined();
    expect(headers["x-shp-public-host"]).toBe(PUBLIC);
  });
});

describe("the other hosts of an app with a public host", () => {
  it("sign in as before and name the public host, first by name", async () => {
    for (const host of [MAIN, "a.apps.test"]) {
      const headers = await seenBy(await get("/", undefined, host));
      expect(headers["x-shp-public-host"]).toBe(PUBLIC);
    }
    const admin = await seenBy(await get("/admin", cookie, MAIN));
    expect(admin["x-shp-identity"]).toBeTruthy();
    expect(admin["x-shp-public-host"]).toBe(PUBLIC);
  });

  it("open picks the main host, and the dashboard lists public hosts last", async () => {
    const owner = (await login(OWNER.email, OWNER.password, GATEWAY))!;
    const res = await get("/_gateway/open/alpha", owner, GATEWAY);
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).host).toBe(MAIN);

    const html = await (await get("/_gateway/", owner, GATEWAY)).text();
    const at = [MAIN, "a.apps.test", PUBLIC, "zzz.example"].map((host) => html.indexOf(`>${host}</a>`));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(-1);
  });
});

describe("x-shp-public-host from the client", () => {
  const forged = (host: string) => SELF.fetch(`https://${host}/`, { headers: { "X-Shp-Public-Host": "evil.example" } });

  it("is replaced on an app with a public host", async () => {
    for (const host of [MAIN, PUBLIC]) expect((await seenBy(await forged(host)))["x-shp-public-host"]).toBe(PUBLIC);
  });

  it("is dropped on an app without one, which gets no such header", async () => {
    expect((await seenBy(await forged("b.apps.test")))["x-shp-public-host"]).toBeUndefined();
    expect((await seenBy(await get("/", undefined, "b.apps.test")))["x-shp-public-host"]).toBeUndefined();
  });
});
