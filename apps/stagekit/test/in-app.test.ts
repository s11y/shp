import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, createPage, createStudio } from "../src/db/repo";
import { openerFor } from "../src/domain/in-app";
import type { Section } from "../src/domain/section";
import { get, identityHeaders, resetDb } from "./helpers";
import { UA } from "./user-agents";

const TARGET = "https://shop.example/a?b=1&c=2#d";
const instagram = "instagram://extbrowser/?url=https%3A%2F%2Fshop.example%2Fa%3Fb%3D1%26c%3D2%23d";
const intent =
  "intent://shop.example/a?b=1&c=2#d#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=https%3A%2F%2Fshop.example%2Fa%3Fb%3D1%26c%3D2%23d;end";
const line = "https://shop.example/a?b=1&c=2&openExternalBrowser=1#d";

describe("アプリごとのリンクの開き方", () => {
  it.each([
    ["instagramIos", instagram],
    ["instagramAndroid", intent],
    ["threadsAndroid", intent],
    ["facebookAndroid", intent],
    ["lineIos", line],
    ["lineAndroid", line],
  ] as const)("%s", (name, expected) => {
    expect(openerFor(UA[name])!(TARGET)).toBe(expected);
  });

  it.each(["threadsIos", "facebookIos", "xIos", "tiktokIos", "safariIos", "chromeAndroid", "chromeDesktop", "twitterBot"] as const)(
    "%s はそのまま開く",
    (name) => {
      expect(openerFor(UA[name])).toBeNull();
    },
  );

  it.each([
    ["https://shop.example", "https://shop.example?openExternalBrowser=1"],
    ["https://shop.example/?q=a%20b#x?y#z", "https://shop.example/?q=a%20b&openExternalBrowser=1#x?y#z"],
    ["https://shop.example/?openExternalBrowser=1", "https://shop.example/?openExternalBrowser=1"],
  ])("LINE には URL を書き換えずにパラメータを足す: %s", (url, expected) => {
    expect(openerFor(UA.lineIos)!(url)).toBe(expected);
  });
});

const db = createDb(env.DB);
const page = (on: boolean): Section[] => {
  const flag = on ? { openInBrowser: true } : {};
  return [
    { type: "profile", avatarKey: null, displayName: "Hana", bio: "" },
    {
      type: "blocks",
      blocks: [
        { kind: "link", id: "1", label: "ブログ", url: "https://blog.example/post", ...flag },
        { kind: "link", id: "2", label: "店", url: "https://shop.example/" },
      ],
    },
    {
      type: "sns",
      accounts: [
        { platform: "x", url: "https://x.com/hana", ...flag },
        { platform: "youtube", url: "https://youtube.com/@hana" },
      ],
    },
  ];
};

async function seed(on: boolean) {
  const studio = await createStudio(db, { handle: "demo", name: "Demo Studio" });
  await createPage(db, studio.id, { title: "Demo", sections: page(on) });
}

const html = async (userAgent: string) => (await get("/", { "user-agent": userAgent })).text();
// The hrefs a visitor can tap among the page's links and SNS icons.
const hrefs = (body: string) => [...body.matchAll(/<a [^>]*?href="([^"]*)"/g)].map((m) => m[1]!.replaceAll("&amp;", "&"));
const stored = ["https://blog.example/post", "https://shop.example/", "https://x.com/hana", "https://youtube.com/@hana"];
// Only the first link and the first SNS account are flagged.
const escaped = [
  "instagram://extbrowser/?url=https%3A%2F%2Fblog.example%2Fpost",
  "https://shop.example/",
  "instagram://extbrowser/?url=https%3A%2F%2Fx.com%2Fhana",
  "https://youtube.com/@hana",
];

beforeEach(resetDb);

describe("公開ページ", () => {
  it("どのリンクもオフなら、どのブラウザにも同じ HTML を返す", async () => {
    await seed(false);
    const normal = await html(UA.safariIos);
    for (const [name, userAgent] of Object.entries(UA)) {
      expect(await html(userAgent), name).toBe(normal);
    }
    expect(hrefs(normal)).toEqual(stored);
  });

  it("オンのリンクと SNS だけを外部ブラウザ行きにする", async () => {
    await seed(true);
    expect(hrefs(await html(UA.instagramIos))).toEqual(escaped);
  });

  it("LINE はページを移さず、オンのリンクにだけパラメータを足す", async () => {
    await seed(true);
    const response = await get("/", { "user-agent": UA.lineIos });
    expect(response.status).toBe(200);
    expect(hrefs(await response.text())).toEqual([
      "https://blog.example/post?openExternalBrowser=1",
      "https://shop.example/",
      "https://x.com/hana?openExternalBrowser=1",
      "https://youtube.com/@hana",
    ]);
  });

  it("通常のブラウザは、先にアプリ内ブラウザが来てもキャッシュを共有しない", async () => {
    await seed(true);
    expect(hrefs(await html(UA.instagramIos))).toEqual(escaped);
    expect(hrefs(await html(UA.safariIos))).toEqual(stored);
    expect(hrefs(await html(UA.instagramIos))).toEqual(escaped);
  });

  it("管理画面の切り替えは、キャッシュ済みのアプリ内ブラウザ向けページにもすぐ反映される", async () => {
    const auth = await identityHeaders("owner");
    await seed(false);
    expect(hrefs(await html(UA.instagramIos))).toEqual(stored);
    const save = (on: boolean) => {
      const [profile, content, sns] = page(on) as [
        Extract<Section, { type: "profile" }>,
        Extract<Section, { type: "blocks" }>,
        Extract<Section, { type: "sns" }>,
      ];
      const payload = { displayName: profile.displayName, bio: "", blocks: content.blocks, sns: sns.accounts, removeAvatar: false };
      return exports.default.fetch("http://example.com/admin?index", {
        method: "POST",
        redirect: "manual",
        headers: auth,
        body: new URLSearchParams({ payload: JSON.stringify(payload) }),
      });
    };
    const checked = async () =>
      [...(await (await get("/admin", auth)).text()).matchAll(/外部で開く<\/span>/g)].length;

    await save(true);
    expect(hrefs(await html(UA.instagramIos))).toEqual(escaped);
    expect(await checked()).toBe(2);

    await save(false);
    expect(hrefs(await html(UA.instagramIos))).toEqual(stored);
    expect(await checked()).toBe(0);
  });
});
