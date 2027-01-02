import { env, exports } from "cloudflare:workers";
import { SPACE_PATH } from "@shp/app-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { purgePublicPage } from "../src/cache/public-page";
import { createDb, createOwnStudio, deleteOwnStudio, ensureStudio, getOwnStudio, listOwnedPages, OWNED_PAGES_PER_SCREEN, recordHit, saveThemeSettings, setSuspended } from "../src/db/repo";
import { Handle } from "../src/domain/handle";
import { deleteImages } from "../src/storage/r2";
import { base, forgedIdentityHeaders, get, identityHeaders, ownerOf, post, resetDb } from "./helpers";

const db = createDb(env.DB);
type Sent = Record<string, string>;
const own = (sub: string, aud?: string) => identityHeaders("member", { sub, space: "own", aud });
const rows = async (sql: string, ...args: unknown[]) => (await env.DB.prepare(sql).bind(...args).all<Record<string, unknown>>()).results;
const TABLES = { studios: "id", pages: "studio_id", themes_settings: "studio_id", feeds: "studio_id", page_stats: "studio_id" };
const stored = async (studioId: string) =>
  Object.fromEntries(await Promise.all(Object.entries(TABLES).map(async ([table, column]) => [table, await rows(`SELECT * FROM ${table} WHERE ${column} = ?`, studioId)] as const)));
const mediaKeys = async () => (await env.MEDIA.list()).objects.map(({ key }) => key).sort();
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const png = () => new File([PNG], "a.png", { type: "image/png" });

/** Saves a page with an avatar, a background and a cover, through the editor. */
async function save(headers: Sent, name: string) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: name, bio: "", cover: { text: "" }, blocks: [], sns: [], removeAvatar: false }));
  form.set("themeKey", "pop");
  for (const field of ["avatar", "background", "blockImage.cover"]) form.set(field, png());
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers, body: form });
}

async function person(name: string) {
  const headers = await own(`user-${name}`);
  await createOwnStudio(env.DB, ownerOf(`user-${name}`), Handle.parse(name));
  expect((await save(headers, name)).status).toBe(200);
  const { studioId } = (await getOwnStudio(env.DB, `user-${name}`))!;
  await recordHit(db, Handle.parse(name), { kind: "view", source: "direct", device: "phone" } as never);
  await env.DB.prepare("INSERT INTO feeds (studio_id, url, feed_url, items, checked_at) VALUES (?, 'https://example.com', 'https://example.com/f', '[]', 0)").bind(studioId).run();
  return { headers, studioId };
}

beforeEach(async () => {
  await resetDb();
  await Promise.all(["hana", "sora", "hana_2"].map((name) => purgePublicPage(`${base}/${name}`)));
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
});

describe("停止と再開", () => {
  const change = (id: string, to: string, headers: Sent) => post("/admin/pages", { id, to }, headers);

  it("停止すると、キャッシュも含めてすぐ 404 になり、数えず、本人は停止の画面だけを見る。再開で元に戻る", async () => {
    const { studioId, headers } = await person("hana");
    const owner = await identityHeaders("owner");
    await ensureStudio(env.DB, "Shared");
    expect((await get("/hana")).status).toBe(200);
    const before = await stored(studioId);

    expect((await change(studioId, "stopped", owner)).status).toBe(200);
    expect((await get("/hana")).status).toBe(404);
    expect((await get("/hana.data")).status).toBe(404);
    await recordHit(db, Handle.parse("hana"), { kind: "view", source: "direct", device: "phone" } as never);
    expect((await stored(studioId)).page_stats).toEqual(before.page_stats);

    for (const path of ["/admin", "/admin/theme", "/admin/stats", "/admin/stats.csv", "/admin/tracking"]) {
      expect((await get(path, headers)).headers.get("location")).toBe("/admin/stopped");
    }
    expect((await save(headers, "Changed")).headers.get("location")).toBe("/admin/stopped");
    expect((await post("/admin/tracking", { metaPixelId: "123456789012345" }, headers)).headers.get("location")).toBe("/admin/stopped");
    expect((await get("/admin/start", headers)).headers.get("location")).toBe("/admin");
    const shown = await get("/admin/stopped", headers);
    expect(shown.status).toBe(200);
    expect(await shown.text()).toContain("ページは停止中です");
    expect((await stored(studioId)).pages).toEqual(before.pages);

    expect((await change(studioId, "public", owner)).status).toBe(200);
    expect((await get("/hana")).status).toBe(200);
    expect((await get("/admin", headers)).status).toBe(200);
    expect((await get("/admin/stopped", headers)).headers.get("location")).toBe("/admin");
  });

  it("止めた名前は、ほかの人が取れない", async () => {
    const { studioId } = await person("hana");
    await setSuspended(db, studioId, true);
    expect(await createOwnStudio(env.DB, ownerOf("user-sora"), Handle.parse("hana"))).toBe(false);
  });

  it("みんなで使うページは止められない", async () => {
    const shared = await ensureStudio(env.DB, "Shared");
    expect((await change(shared, "stopped", await identityHeaders("owner"))).status).toBe(200);
    expect(await rows("SELECT suspended_at FROM studios WHERE id = ?", shared)).toEqual([{ suspended_at: null }]);
    expect((await get("/")).status).toBe(200);
  });

  it("オーナーと管理者だけが一覧を開き、停止できる", async () => {
    const { studioId, headers } = await person("hana");
    for (const allowed of [await identityHeaders("owner"), await identityHeaders("admin")]) expect((await get("/admin/pages", allowed)).status).toBe(200);
    for (const refused of [headers, await identityHeaders("member")]) {
      expect((await get("/admin/pages", refused)).status).toBe(403);
      expect((await change(studioId, "stopped", refused)).status).toBe(403);
      expect(await (await get("/admin", refused)).text()).not.toContain("ページ一覧");
    }
    expect((await get("/admin/pages")).status).toBe(401);
    expect((await get("/hana")).status).toBe(200);
  });
});

describe("ページ一覧", () => {
  it("誰も自分のページを持たなければ、メニューに出ない", async () => {
    const owner = await identityHeaders("owner");
    expect(await (await get("/admin", owner)).text()).not.toContain("ページ一覧");
    await person("hana");
    expect(await (await get("/admin", owner)).text()).toContain("ページ一覧");
  });

  it("持ち主のメールアドレスは一覧にだけ出て、公開ページには出ない", async () => {
    const email = "hana.owner@example.com";
    const headers = await identityHeaders("member", { sub: "user-hana", email, space: "own" });
    expect((await post("/admin/start", { handle: "hana" }, headers)).headers.get("location")).toBe("/admin");
    expect(await (await get("/admin/pages", await identityHeaders("owner"))).text()).toContain(email);
    for (const path of ["/hana", "/hana.data"]) {
      const shown = await get(path);
      expect(shown.status).toBe(200);
      expect(await shown.text()).not.toContain(email);
    }
  });

  it("名前の一部で探せる。_ はそのままの文字として扱う", async () => {
    await ensureStudio(env.DB, "Shared");
    for (const name of ["hana", "hana_2", "sora"]) await createOwnStudio(env.DB, ownerOf(name), Handle.parse(name));
    const found = async (search: string) => (await listOwnedPages(db, { search, page: 1 })).list.map(({ handle }) => handle).sort();
    expect(await found("")).toEqual(["hana", "hana_2", "sora"]);
    expect(await found("ana")).toEqual(["hana", "hana_2"]);
    expect(await found("_")).toEqual(["hana_2"]);
    expect(await (await get("/admin/pages?q=SORA", await identityHeaders("owner"))).text()).toContain("「sora」を含むページ（1）");
  });

  it("多いときは画面を分け、全員が 1 回ずつ出る", async () => {
    const n = OWNED_PAGES_PER_SCREEN + 1;
    await env.DB.batch(Array.from({ length: n }, (_, i) => env.DB.prepare("INSERT INTO studios (id, handle, owner_id, name, created_at) VALUES (?1, ?1, ?1, 'x', 0)").bind(`page-${i}`)));
    const [first, last] = [await listOwnedPages(db, { search: "", page: 1 }), await listOwnedPages(db, { search: "", page: 99 })];
    expect([first.pages, first.list.length, last.page, last.list.length]).toEqual([2, OWNED_PAGES_PER_SCREEN, 2, 1]);
    expect(new Set([...first.list, ...last.list].map(({ id }) => id)).size).toBe(n);
  });
});

describe("スペースを消す", () => {
  const erase = (headers: Sent) => exports.default.fetch(`${base}${SPACE_PATH}`, { method: "DELETE", headers });

  it("その人のものは、表にも画像にも残らない。ほかの人のものは減らない", async () => {
    const hana = await person("hana");
    const afterHana = await mediaKeys();
    expect(afterHana).toHaveLength(3);
    const sora = await person("sora");
    const shared = await ensureStudio(env.DB, "Shared");
    const kept = [await stored(sora.studioId), await stored(shared)];
    expect(Object.values(await stored(hana.studioId)).every((found) => found.length === 1)).toBe(true);
    expect((await get("/hana")).status).toBe(200);

    expect((await erase(hana.headers)).status).toBe(204);
    expect(Object.values(await stored(hana.studioId)).flat()).toEqual([]);
    expect([await stored(sora.studioId), await stored(shared)]).toEqual(kept);
    const left = await mediaKeys();
    expect(left).toHaveLength(3);
    expect(left.filter((key) => afterHana.includes(key))).toEqual([]);
    expect((await get("/hana")).status).toBe(404);
    expect((await erase(hana.headers)).status).toBe(204);
  });

  it("すべての表が、studios から消える", async () => {
    const tables = (await rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'")).map(({ name }) => name);
    expect(tables.sort()).toEqual(Object.keys(TABLES).sort());
  });

  it("停止中のページも消せる", async () => {
    const { headers, studioId } = await person("hana");
    await setSuspended(db, studioId, true);
    expect((await erase(headers)).status).toBe(204);
    expect(await mediaKeys()).toEqual([]);
  });

  it("画像を消せなければ何も消さず、やり直すと最後まで消える", async () => {
    const { studioId } = await person("hana");
    const before = await stored(studioId);
    await expect(deleteOwnStudio(env.DB, "user-hana", () => Promise.reject(new Error("R2 is down")))).rejects.toThrow("R2 is down");
    expect(await stored(studioId)).toEqual(before);
    expect(await deleteOwnStudio(env.DB, "user-hana", (keys) => deleteImages(env.MEDIA, keys))).toBe("hana");
    expect(await mediaKeys()).toEqual([]);
  });

  it("画像が多くても、R2 が 1 回で受け取れる数に分けて消す", async () => {
    const calls: number[] = [];
    const keys = Array.from({ length: 2500 }, () => `blocks/${crypto.randomUUID()}.png`);
    await deleteImages({ delete: async (some: string[]) => void calls.push(some.length) } as never, [...keys, "not-ours"]);
    expect(calls).toEqual([1000, 1000, 500]);
  });

  it("消している間に保存された画像も残らない", async () => {
    const { headers, studioId } = await person("hana");
    let saves = 0;
    await deleteOwnStudio(env.DB, "user-hana", async (keys) => {
      if (saves++ === 0) await save(headers, "Another tab");
      if (saves === 2) await saveThemeSettings(db, studioId, { themeKey: "mono", settings: {} } as never);
      await deleteImages(env.MEDIA, keys);
    });
    expect(Object.values(await stored(studioId)).flat()).toEqual([]);
    expect(saves).toBe(3);
  });

  it("本人の情報が無い依頼、別のアプリ宛て、共有のスペースの人からの依頼は断る", async () => {
    await person("hana");
    await ensureStudio(env.DB, "Shared");
    expect((await erase({})).status).toBe(401);
    expect((await erase(await forgedIdentityHeaders())).status).toBe(401);
    expect((await erase(await own("user-hana", "slotkit"))).status).toBe(401);
    for (const role of ["owner", "member"] as const) expect((await erase(await identityHeaders(role, { sub: "user-hana" }))).status).toBe(403);
    expect(await rows("SELECT count(*) AS n FROM studios")).toEqual([{ n: 2 }]);
  });
});
