import { env, exports } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { base, get, identityHeaders, resetDb } from "./helpers";

const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "image.bin");
const link = (id: string) => ({ kind: "link", id, label: `L-${id}`, url: `https://example.com/${id}`, image: { layout: "thumb" } });
let auth: Record<string, string> = {};

function send(fields: Record<string, string | File>, headers = auth) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers, body: form });
}
const remove = (entry: object, headers?: Record<string, string>) => send({ remove: JSON.stringify(entry) }, headers);
const mediaKeys = async () => (await env.MEDIA.list()).objects.map((o) => o.key);
const publicPage = async () => (await get("/")).text();

beforeEach(async () => {
  await resetDb();
  for (const key of await mediaKeys()) await env.MEDIA.delete(key);
  auth = await identityHeaders("owner");
  await get("/admin", auth);
  const payload = {
    cover: { text: "", linkId: "a" },
    displayName: "Hana",
    bio: "",
    blocks: [link("a"), link("b")],
    sns: [{ platform: "x", url: "https://x.com/one" }, { platform: "x", url: "https://x.com/two" }],
    removeAvatar: false,
  };
  await send({ payload: JSON.stringify(payload), "blockImage.cover": png(), "blockImage.a": png(), "blockImage.b": png() });
});

it("消したコンテンツだけが公開ページからすぐ消え、画像とトップ写真のボタンも消える", async () => {
  expect(await publicPage()).toContain("L-a");
  expect(await mediaKeys()).toHaveLength(3);
  expect((await remove({ block: "a" })).status).toBe(200);
  const html = await publicPage();
  expect(html).not.toContain("https://example.com/a");
  expect(html).toContain("L-b");
  expect(html).toContain("https://x.com/one");
  expect(await mediaKeys()).toHaveLength(2);
});

it("SNS は選んだ 1 件だけを消し、二度送っても同じ結果になる", async () => {
  for (let i = 0; i < 2; i++) {
    expect((await remove({ sns: { platform: "x", url: "https://x.com/one" } })).status).toBe(200);
    const html = await publicPage();
    expect(html).not.toContain("https://x.com/one");
    expect(html).toContain("https://x.com/two");
  }
});

it("ログインしていなければ消せない", async () => {
  expect((await remove({ block: "a" }, {})).status).not.toBe(200);
  expect(await publicPage()).toContain("L-a");
});
