import { env, exports } from "cloudflare:workers";
import type { RouteConfigEntry } from "@react-router/dev/routes";
import { beforeEach, describe, expect, it, vi } from "vitest";
import routes from "../app/routes";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, createPage, createStudio, ensureStudio } from "../src/db/repo";
import { Handle } from "../src/domain/handle";
import type { Section } from "../src/domain/section";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { UA } from "./user-agents";

const db = createDb(env.DB);
const browser = { "user-agent": UA.safariIos };

const sectionsOf = (displayName: string): Section[] => [
  { type: "profile", avatarKey: null, displayName, bio: "" },
  { type: "blocks", blocks: [{ kind: "link", id: "blog", label: `${displayName}のブログ`, url: "https://example.com/blog" }] },
];

async function newStudio(handle: string, name: string, ownerId?: string) {
  const { id } = await createStudio(db, { handle, name, ownerId });
  await createPage(db, id, { title: name, sections: sectionsOf(name) });
  return id;
}

const click = (path: string) => exports.default.fetch(`${base}${path}`, { method: "POST", headers: browser, body: "link:blog" });

const counted = async () =>
  (await env.DB.prepare("SELECT studio_id AS id, kind, SUM(count) AS count FROM page_stats GROUP BY 1, 2 ORDER BY 1, 2").all()).results;

beforeEach(async () => {
  await resetDb();
  await Promise.all(["hana", "sora"].map((handle) => purgePublicPage(`${base}/${handle}`)));
});

describe("名前の形", () => {
  it.each(["abc", "hana-2", "a_b", "0ab", "a".repeat(30)])("%s は使える", (handle) => {
    expect(Handle.safeParse(handle).success).toBe(true);
  });

  it.each(["", "ab", "a".repeat(31), "Hana", "-ab", "_ab", "a.b", "a/b", "はなこ", "hana ", "hana\n", "admin", "login", "stagekit"])("%j は使えない", (handle) => {
    expect(Handle.safeParse(handle).success).toBe(false);
  });

  it("stagekit が答えるパスは、どれも使えない", () => {
    const top = (routes as RouteConfigEntry[]).flatMap(({ path }) => path?.split("/")[0] ?? []).filter((name) => !name.startsWith(":"));
    expect(top).toContain("admin");
    for (const name of [...top, "api", "assets", "healthz"]) expect([name, Handle.safeParse(name).success]).toEqual([name, false]);
  });
});

describe("公開ページのアドレス", () => {
  let shared: string;
  let hana: string;
  let sora: string;
  beforeEach(async () => {
    // The owned ones first, so that `/` cannot be right by being the oldest row.
    hana = await newStudio("hana", "Hana", "user-hana");
    sora = await newStudio("sora", "Sora", "user-sora");
    shared = await newStudio("studio", "Shared");
  });

  it.each([
    ["/", "Shared"],
    ["/hana", "Hana"],
    ["/sora", "Sora"],
  ])("%s は、そのスタジオの内容と OGP を出す", async (path, name) => {
    const res = await get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    const html = await res.text();
    expect(html).toContain(`<title>${name}</title>`);
    expect(html).toContain(`<meta property="og:url" content="${base}${path}"/>`);
    for (const other of ["Shared", "Hana", "Sora"]) expect(html.includes(`${other}のブログ`)).toBe(other === name);
  });

  it("名前の無いプロフィールのタイトルは、ページの URL になる", async () => {
    await env.DB.prepare("UPDATE pages SET sections = ?").bind(JSON.stringify(sectionsOf(""))).run();
    expect(await (await get("/hana")).text()).toContain("<title>example.com/hana</title>");
    expect(await (await get("/")).text()).toContain("<title>example.com</title>");
  });

  it.each(["/nobody", "/studio", "/ab", "/login", "/hana/extra", "/media", "/media/hana", "/api"])("%s は 404", async (path) => {
    expect((await get(path)).status).toBe(404);
  });

  it("無いページは、見つからないことを伝える", async () => {
    expect(await (await get("/nobody")).text()).toContain("<title>ページが見つかりません</title>");
  });

  it.each(["/Hana?utm_source=x", "/hana/?utm_source=x", "/%68ana?utm_source=x"])("%s は /hana へ転送する", async (path) => {
    const res = await get(path);
    expect([res.status, res.headers.get("location")]).toEqual([301, "/hana?utm_source=x"]);
  });

  it("管理画面のパスは名前として扱わない", async () => {
    await env.DB.prepare("UPDATE studios SET handle = 'admin' WHERE id = ?").bind(hana).run();
    expect((await get("/admin")).status).toBe(401);
    expect(await (await get("/admin", await identityHeaders())).text()).not.toContain("Hanaのブログ");
  });

  it("データだけの応答も、ブラウザにためない", async () => {
    const res = await get("/hana.data");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(await res.text()).toContain("Hanaのブログ");
  });

  it("キャッシュはページごとで、片方を消してももう片方は残る", async () => {
    const shows = async (path: string, text: string) => (await (await get(path)).text()).includes(text);
    for (const path of ["/", "/hana", "/sora"]) await (await get(path)).text();
    await env.DB.prepare("UPDATE pages SET sections = ?").bind(JSON.stringify(sectionsOf("New"))).run();
    expect(await shows("/hana", "Hanaのブログ")).toBe(true);
    await purgePublicPage(`${base}/hana`);
    expect(await Promise.all([shows("/hana", "Newのブログ"), shows("/", "Sharedのブログ"), shows("/sora", "Soraのブログ")])).toEqual([true, true, true]);
  });

  it("閲覧とクリックは、そのページのスタジオに付く", async () => {
    for (const path of ["/", "/hana", "/hana"]) await get(path, browser);
    for (const path of ["/api/click", "/api/click/hana", "/api/click/sora"]) expect((await click(path)).status).toBe(204);
    const expected = [
      { id: shared, kind: "click", count: 1 },
      { id: shared, kind: "view", count: 1 },
      { id: hana, kind: "click", count: 1 },
      { id: hana, kind: "view", count: 2 },
      { id: sora, kind: "click", count: 1 },
    ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.kind < b.kind ? -1 : 1));
    await vi.waitFor(async () => expect(await counted()).toEqual(expected));
  });

  it("無い名前への閲覧とクリックは、何も残さない", async () => {
    for (const path of ["/nobody", "/studio", "/login", "/Hana"]) await get(path, browser);
    expect((await click("/api/click/nobody")).status).toBe(204);
    expect((await click("/api/click/studio")).status).toBe(204);
    for (const path of ["/api/click/login", "/api/click/Hana"]) expect((await click(path)).status).toBe(400);
    // Writes run in order, so once this one shows up, any earlier one would too.
    await click("/api/click/sora");
    await vi.waitFor(async () => expect(await counted()).toEqual([{ id: sora, kind: "click", count: 1 }]));
  });

  it("管理画面が開くのは、持ち主のいないスタジオ", async () => {
    expect(await ensureStudio(env.DB, "Someone")).toBe(shared);
  });
});

it("持ち主のいるスタジオしか無ければ、/ は空で、最初の管理者が / のスタジオを作る", async () => {
  const hana = await newStudio("hana", "Hana", "user-hana");
  const html = await (await get("/")).text();
  expect(html).not.toContain("Hana");
  const created = await ensureStudio(env.DB, "First");
  expect(created).not.toBe(hana);
  expect(await ensureStudio(env.DB, "Second")).toBe(created);
});

it("1 人が持てるスタジオは 1 つ", async () => {
  await newStudio("hana", "Hana", "user-hana");
  await expect(createStudio(db, { handle: "hana2", name: "Hana", ownerId: "user-hana" })).rejects.toThrow();
});
