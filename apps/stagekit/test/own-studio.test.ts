import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import sharedHandleSql from "../migrations/0014_shared_studio_handle.sql?raw";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, createOwnStudio, createStudio, ensureStudio, getOwnStudio } from "../src/db/repo";
import { epochHour } from "../src/domain/hour";
import { Handle } from "../src/domain/handle";
import { base, get, identityHeaders, ownerOf, resetDb } from "./helpers";
import { UA } from "./user-agents";

const db = createDb(env.DB);
const handle = (name: string) => Handle.parse(name);
const own = (sub: string) => identityHeaders("member", { sub, space: "own" });
type Headers_ = Record<string, string>;

const send = (path: string, body: FormData, headers: Headers_) => exports.default.fetch(`${base}${path}`, { method: "POST", redirect: "manual", headers, body });
const formOf = (fields: Record<string, string | File>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const save = (headers: Headers_, name: string) =>
  send(
    "/admin?index",
    formOf({
      payload: JSON.stringify({
        displayName: name,
        bio: "",
        blocks: [{ kind: "link", id: "blog", label: `${name}のブログ`, url: "https://example.com/blog" }],
        sns: [],
        removeAvatar: false,
      }),
      avatar: new File([PNG], "a.png", { type: "image/png" }),
      themeKey: "pop",
    }),
    headers,
  );
const start = (headers: Headers_, name: string) => send("/admin/start", formOf({ handle: name }), headers);

const rows = async (sql: string) => (await env.DB.prepare(sql).all<Record<string, unknown>>()).results;
// Everything stored about a studio.
const stored = async (studioId: string) =>
  JSON.stringify(
    await Promise.all(
      [["studios", "id"], ["pages", "studio_id"], ["themes_settings", "studio_id"], ["feeds", "studio_id"], ["page_stats", "studio_id"]].map(
        async ([table, column]) => (await env.DB.prepare(`SELECT * FROM ${table} WHERE ${column} = ?`).bind(studioId).all()).results,
      ),
    ),
  );

let hana: Headers_;
let sora: Headers_;
let owner: Headers_;
beforeEach(async () => {
  await resetDb();
  await Promise.all(["hana", "sora"].map((name) => purgePublicPage(`${base}/${name}`)));
  for (const { key } of (await env.MEDIA.list()).objects) await env.MEDIA.delete(key);
  [hana, sora, owner] = await Promise.all([own("user-hana"), own("user-sora"), identityHeaders("owner")]);
});

describe("名前を決める", () => {
  it.each(["/admin", "/admin/theme", "/admin/stats", "/admin/stats.csv", "/admin/tracking"])("スタジオが無ければ、%s は名前を決める画面へ送る", async (path) => {
    const res = await get(path, hana);
    expect([res.status, res.headers.get("location")]).toEqual([302, "/admin/start"]);
    expect(await rows("SELECT id FROM studios")).toEqual([]);
  });

  it("スタジオが無い間の保存は、何も変えない", async () => {
    await ensureStudio(env.DB, "Shared");
    const before = await rows("SELECT * FROM pages");
    expect((await save(hana, "Hana")).headers.get("location")).toBe("/admin/start");
    expect((await send("/admin/tracking", formOf({ metaPixelId: "123456789012345" }), hana)).headers.get("location")).toBe("/admin/start");
    expect(await rows("SELECT * FROM pages")).toEqual(before);
    expect((await env.MEDIA.list()).objects).toEqual([]);
  });

  it("決めると、その URL に空のページができ、編集画面が開く。本人の名前はどこにも出ない", async () => {
    expect((await get("/admin/start", hana)).status).toBe(200);
    const res = await start(hana, " Hana ");
    expect([res.status, res.headers.get("location")]).toEqual([302, "/admin"]);
    const admin = await get("/admin", hana);
    expect(admin.status).toBe(200);
    const html = await admin.text();
    expect(html).toMatch(/<a href="\/hana"[^>]*>公開ページを見る/);
    expect(html).toContain("example.com/hana");
    const page = await get("/hana");
    expect(page.status).toBe(200);
    const shown = await page.text();
    expect(shown).toContain("<title>hana</title>");
    expect(shown).not.toContain("Test member");
  });

  it.each([
    ["", "3〜30 文字"],
    ["ab", "3〜30 文字"],
    ["は な", "3〜30 文字"],
    ["a/b", "3〜30 文字"],
    ["admin", "この名前は使えません"],
    ["sora", "この名前はすでに使われています"],
  ])("%j は断り、理由を出す", async (name, reason) => {
    await createOwnStudio(env.DB, ownerOf("user-sora"), handle("sora"));
    const res = await start(hana, name);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(reason);
    expect(await getOwnStudio(env.DB, "user-hana")).toBeNull();
  });

  it("決めたあとは開き直せず、名前は変わらない", async () => {
    await start(hana, "hana");
    expect((await get("/admin/start", hana)).headers.get("location")).toBe("/admin");
    expect((await start(hana, "other")).headers.get("location")).toBe("/admin");
    expect(await rows("SELECT handle, owner_id FROM studios")).toEqual([{ handle: "hana", owner_id: "user-hana" }]);
  });

  it("同じ名前を同時に決めると、片方だけが取れ、もう片方には何も残らない", async () => {
    const results = await Promise.all([createOwnStudio(env.DB, ownerOf("user-hana"), handle("same")), createOwnStudio(env.DB, ownerOf("user-sora"), handle("same"))]);
    expect(results.sort()).toEqual([false, true]);
    for (const table of ["studios", "pages", "themes_settings"]) expect(await rows(`SELECT * FROM ${table}`)).toHaveLength(1);
  });

  it("同じ人が二重に送っても、スタジオは 1 つだけできる", async () => {
    expect(await Promise.all(["one", "two"].map((name) => createOwnStudio(env.DB, ownerOf("user-hana"), handle(name))))).toEqual([true, true]);
    for (const table of ["studios", "pages", "themes_settings"]) expect(await rows(`SELECT * FROM ${table}`)).toHaveLength(1);
  });

  it("共有のスタジオを使う人は、この画面を使わない", async () => {
    expect((await get("/admin/start", owner)).headers.get("location")).toBe("/admin");
    expect((await start(owner, "mine")).headers.get("location")).toBe("/admin");
    expect(await rows("SELECT id FROM studios WHERE owner_id IS NOT NULL")).toEqual([]);
  });

  it("本人情報が無ければ 401", async () => {
    expect((await get("/admin/start")).status).toBe(401);
    expect((await start({}, "hana")).status).toBe(401);
  });
});

describe("2 人のスタジオと共有のスタジオ", () => {
  let ids: Record<"hana" | "sora" | "shared", string>;
  beforeEach(async () => {
    await createOwnStudio(env.DB, ownerOf("user-hana"), handle("hana"));
    await createOwnStudio(env.DB, ownerOf("user-sora"), handle("sora"));
    ids = {
      hana: (await getOwnStudio(env.DB, "user-hana"))!.studioId,
      sora: (await getOwnStudio(env.DB, "user-sora"))!.studioId,
      // Made last: the first operator must not land in the studio of someone who came earlier.
      shared: await ensureStudio(env.DB, "Shared"),
    };
    for (const [headers, name] of [[hana, "Hana"], [sora, "Sora"], [owner, "Shared"]] as const) {
      expect((await save(headers, name)).status).toBe(200);
      await send("/admin/tracking", formOf({ googleAnalyticsId: `G-${name.toUpperCase()}1234` }), headers);
    }
    const hour = epochHour(Date.now());
    for (const [id, count] of [[ids.hana, 111], [ids.sora, 222], [ids.shared, 333]] as const) {
      await env.DB.prepare("INSERT INTO page_stats (studio_id, hour, kind, count) VALUES (?, ?, 'view', ?)").bind(id, hour, count).run();
    }
  });

  const marks = { Hana: ["Hanaのブログ", "G-HANA1234", "111"], Sora: ["Soraのブログ", "G-SORA1234", "222"], Shared: ["Sharedのブログ", "G-SHARED1234", "333"] };

  it("管理画面のどの読み込みも、自分のスタジオのものだけを返す", async () => {
    for (const [headers, me] of [[hana, "Hana"], [sora, "Sora"], [owner, "Shared"]] as const) {
      const seen: string[] = [];
      for (const path of ["/admin", "/admin.data", "/admin/stats", "/admin/stats.data", "/admin/stats.csv", "/admin/tracking", "/admin/tracking.data"]) {
        const res = await get(path, headers);
        expect([path, res.status]).toEqual([path, 200]);
        seen.push(await res.text());
      }
      const all = seen.join("\n");
      for (const mark of marks[me]) expect(all).toContain(mark);
      for (const other of (["Hana", "Sora", "Shared"] as const).filter((name) => name !== me)) {
        for (const mark of marks[other].slice(0, 2)) expect(all).not.toContain(mark);
        expect(all).not.toContain(`>${marks[other][2]}<`);
      }
    }
  });

  it("どの保存も、自分のスタジオだけを変える", async () => {
    const others = async () => [await stored(ids.sora), await stored(ids.shared)];
    const before = await others();
    const images = (await env.MEDIA.list()).objects.length;
    for (const change of [
      () => save(hana, "New"),
      () => send("/admin/tracking", formOf({ googleAnalyticsId: "G-NEW1234567" }), hana),
      () => send("/admin?index", formOf({ remove: JSON.stringify({ block: "blog" }) }), hana),
    ]) {
      const mine = await stored(ids.hana);
      expect((await change()).status).toBe(200);
      expect(await stored(ids.hana)).not.toBe(mine);
      expect(await others()).toEqual(before);
    }
    // The old avatar went with the save that replaced it; those of the others are still there.
    expect((await env.MEDIA.list()).objects).toHaveLength(images);
  });

  it("保存すると、自分の公開ページのキャッシュだけが消える", async () => {
    const shows = async (path: string, text: string) => (await (await get(path)).text()).includes(text);
    for (const [path, name] of [["/hana", "Hana"], ["/sora", "Sora"], ["/", "Shared"]] as const) expect(await shows(path, `${name}のブログ`)).toBe(true);
    // Behind the cache's back: a page that is drawn again shows nothing.
    await env.DB.prepare("UPDATE pages SET sections = '[]' WHERE studio_id <> ?").bind(ids.hana).run();
    await save(hana, "New");
    expect(await Promise.all([shows("/hana", "Newのブログ"), shows("/sora", "Soraのブログ"), shows("/", "Sharedのブログ")])).toEqual([true, true, true]);
    await send("/admin/tracking", formOf({ googleAnalyticsId: "G-NEW1234567" }), hana);
    expect(await shows("/hana", "G-NEW1234567")).toBe(true);
  });

  it("同じ人が共有のスペースで来たら共有のスタジオを、自分のスペースで来たら自分のスタジオを開く", async () => {
    const shared = await identityHeaders("admin", { sub: "user-hana" });
    expect(await (await get("/admin", shared)).text()).toContain("Sharedのブログ");
    expect(await (await get("/admin", hana)).text()).toContain("Hanaのブログ");
  });

  it("公開ページの閲覧は、そのページの持ち主の画面に出る", async () => {
    await exports.default.fetch(`${base}/hana`, { headers: { "user-agent": UA.safariIos } });
    await expect.poll(async () => (await get("/admin/stats", hana)).text()).toContain(">112<");
    expect(await (await get("/admin/stats", sora)).text()).toContain(">222<");
  });
});

describe("共有のスタジオの名前", () => {
  it("だれの名前もふさがず、だれかが先に取った名前でも困らない", async () => {
    await createOwnStudio(env.DB, ownerOf("user-hana"), handle("test-owner"));
    await get("/admin", owner); // the operator is called "Test owner"
    expect(await rows("SELECT handle FROM studios ORDER BY handle")).toEqual([{ handle: "/" }, { handle: "test-owner" }]);
  });

  it("0014 の移行で、今ある共有のスタジオは名前を手放し、持ち主のいるスタジオの名前は変わらない", async () => {
    await createOwnStudio(env.DB, ownerOf("user-sora"), handle("sora"));
    await createStudio(db, { handle: "hana", name: "Shared" });
    await env.DB.prepare(sharedHandleSql).run();
    expect(await rows("SELECT handle FROM studios ORDER BY handle")).toEqual([{ handle: "/" }, { handle: "sora" }]);
    expect(await createOwnStudio(env.DB, ownerOf("user-hana"), handle("hana"))).toBe(true);
  });
});
