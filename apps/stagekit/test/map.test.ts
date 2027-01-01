import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { directionsUrl, mapEmbedUrl } from "../src/domain/map";
import { THEME_KEYS } from "../src/domain/theme";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { THEME_CLASSES } from "./theme-classes";
import { UA } from "./user-agents";

let auth: Record<string, string> = {};

function save(map: { query: string; label?: string }, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks: [{ kind: "map", id: "m", ...map }], sns: [], removeAvatar: false }));
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}

const storedSections = async () => JSON.parse((await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>())!.sections);
const publicPage = async () => (await get("/")).text();

beforeEach(async () => {
  await resetDb();
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("地図の URL", () => {
  it.each(["東京都千代田区丸の内1-9-1", "A&B #2 店?output=x", "35.681236,139.767125"])("%s をそのまま 1 つの値として渡す", (query) => {
    const map = new URL(mapEmbedUrl(query));
    expect(map.origin + map.pathname).toBe("https://www.google.com/maps");
    expect(Object.fromEntries(map.searchParams)).toEqual({ q: query, output: "embed", hl: "ja" });
    expect(map.hash).toBe("");
    const directions = new URL(directionsUrl(query));
    expect(directions.origin + directions.pathname).toBe("https://www.google.com/maps/dir/");
    expect(Object.fromEntries(directions.searchParams)).toEqual({ api: "1", destination: query });
    expect(directions.hash).toBe("");
  });
});

describe("地図の保存", () => {
  const address = "東京都千代田区丸の内1-9-1";

  it("地図と、表示名、住所、経路のリンクが公開ページに出る", async () => {
    await save({ query: ` ${address} `, label: " 東京店 " });
    const html = await publicPage();
    expect(html).toContain(`src="https://www.google.com/maps?q=${encodeURIComponent(address)}&amp;output=embed&amp;hl=ja"`);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain(`<strong>東京店</strong><span>${address}</span>`);
    expect(html).toContain(`href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(address)}"`);
  });

  it("壊れた文字が混ざっても、公開ページと管理画面が開く", async () => {
    await save({ query: "東京\ud83d" });
    const page = await get("/");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(encodeURIComponent("東京\ufffd"));
    expect((await get("/admin", auth)).status).toBe(200);
  });

  it("表示名が空なら住所を 1 度だけ出す", async () => {
    await save({ query: address, label: "  " });
    expect(await publicPage()).toContain(`<p><strong>${address}</strong></p>`);
  });

  it.each([
    ["空の住所", { query: "  " }, "query", "住所か店名を入力してください"],
    ["地図の URL", { query: "https://maps.app.goo.gl/abc" }, "query", "URL ではなく、住所か店名を入力してください"],
    ["長すぎる住所", { query: "あ".repeat(201) }, "query", "住所か店名は 200 文字以内"],
    ["長すぎる表示名", { query: address, label: "あ".repeat(101) }, "label", "表示名は 100 文字以内"],
  ])("%sは保存せず、その欄にエラーを出す", async (_name, map, field, message) => {
    const html = await (await save(map)).text();
    expect(html).toMatch(new RegExp(`id="blocks\\.0\\.${field}-error"[^>]*>${message}`));
    expect(await storedSections()).toEqual([]);
  });

  it.each(THEME_KEYS)("%s のテーマで出る", async (themeKey) => {
    await save({ query: address }, { themeKey });
    expect(await publicPage()).toContain(`class="sk-map ${THEME_CLASSES[themeKey]}-map"`);
  });

  it("経路のクリックを数え、アクセス画面と CSV に表示名で出す", async () => {
    await save({ query: address, label: "東京店" });
    const target = /data-stat="([^"]+)"/.exec(await publicPage())![1]!;
    await exports.default.fetch(`${base}/api/click`, { method: "POST", headers: { "user-agent": UA.safariIos }, body: target });
    await vi.waitFor(async () => expect((await env.DB.prepare("SELECT count FROM page_stats WHERE kind = 'click'").all()).results).toEqual([{ count: 1 }]));
    expect(await (await get("/admin/stats", auth)).text()).toContain("東京店（経路）");
    expect(await (await get("/admin/stats.csv", auth)).text()).toContain("東京店（経路）");
  });
});
