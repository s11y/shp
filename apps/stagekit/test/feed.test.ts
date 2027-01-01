import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimFeedCheck, createDb, getFeeds } from "../src/db/repo";
import { THEME_KEYS } from "../src/domain/theme";
import { findFeedUrl, parseFeed } from "../src/feed/parse";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { THEME_CLASSES } from "./theme-classes";
import { UA } from "./user-agents";

const SITE = "https://blog.example/";
const FEED = "https://blog.example/feed";

const rss = (...items: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Blog</title>${items.join("")}</channel></rss>`;
const item = (title: string, extra = "") => `<item><title>${title}</title><link>${SITE}${encodeURIComponent(title)}</link>${extra}</item>`;

describe("フィードの読み取り", () => {
  const expected = [{ title: "A & B", url: "https://blog.example/1", publishedAt: Date.UTC(2026, 11, 25, 4), image: "https://img.example/1.png" }];

  it.each([
    ["RSS 2.0", rss(`<item><title><![CDATA[A & B]]></title><link>https://blog.example/1</link><pubDate>Fri, 25 Dec 2026 13:00:00 +0900</pubDate><media:thumbnail>https://img.example/1.png</media:thumbnail></item>`)],
    ["RSS 2.0 の enclosure", rss(`<item><title>A &amp;amp; B</title><link>/1</link><pubDate>Fri, 25 Dec 2026 13:00:00 +0900</pubDate><enclosure url="https://img.example/1.png" type="image/png"/></item>`)],
    ["RSS 1.0", `<rdf:RDF><channel><title>Blog</title></channel><item><title>A &#38; B</title><link>https://blog.example/1</link><dc:date>2026-12-25T13:00:00+09:00</dc:date><media:content medium="image" url="https://img.example/1.png"/></item></rdf:RDF>`],
    ["Atom", `<feed><title>Blog</title><entry><title type="html">&lt;b&gt;A&lt;/b&gt; &amp;amp; B</title><link rel="self" href="https://blog.example/x"/><link rel="alternate" href="https://blog.example/1"/><published>2026-12-25T04:00:00Z</published><media:group><media:thumbnail url="https://img.example/1.png"/></media:group></entry></feed>`],
  ])("%s を同じ形にする", (_name, xml) => {
    expect(parseFeed(xml, FEED)).toEqual(expected);
  });

  it("知らない実体参照は、書かれたまま出す", () => {
    expect(parseFeed(rss(`<item><title>&constructor; &foo;</title><link>${SITE}1</link></item>`), FEED)![0]!.title).toBe("&constructor; &foo;");
  });

  it("読む件数は、終了タグの書き方によらない", () => {
    const xml = rss(...Array.from({ length: 30 }, (_, i) => item(`n${i}`))).replaceAll("</item>", "</item\n>");
    expect(parseFeed(xml, FEED)).toHaveLength(10);
  });

  it.each(["0001-01-01T00:00:00Z", "9999-12-31T00:00:00Z", "きのう"])("あり得ない日付（%s）は、日付なしにする", (date) => {
    expect(parseFeed(rss(item("a", `<pubDate>${date}</pubDate>`)), FEED)![0]!.publishedAt).toBeUndefined();
  });

  it("URL でない guid や、長すぎるリンクはリンクにしない", () => {
    expect(parseFeed(rss(`<item><title>a</title><guid isPermaLink="false">tag-1</guid></item>`, `<item><title>b</title><link>${SITE}${"x".repeat(3000)}</link></item>`), FEED)).toEqual([]);
    expect(parseFeed(rss(`<item><title>a</title><guid>${SITE}1</guid></item>`), FEED)![0]!.url).toBe(`${SITE}1`);
  });

  it("閉じないタグを並べた文字列でも、時間がかからない", () => {
    const start = Date.now();
    parseFeed(rss(`<item><title>${"&lt;a ".repeat(160_000)}</title><link>${SITE}1</link></item>`, `<item><link>${SITE}2</link><description>${"&lt;".repeat(160_000)}</description></item>`), FEED);
    findFeedUrl("<link ".repeat(80_000), SITE);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("日付のない記事も読む", () => {
    expect(parseFeed(rss(item("a")), FEED)).toEqual([{ title: "a", url: `${SITE}a` }]);
  });

  it("タイトルのない投稿は本文の先頭で呼ぶ", () => {
    expect(parseFeed(rss(`<item><link>${SITE}1</link><description>&lt;p&gt;こんにちは&lt;/p&gt;</description></item>`), FEED)![0]!.title).toBe("こんにちは");
  });

  it("タイトルの山かっこの文字は消さない", () => {
    expect(parseFeed(rss(item("Vec&lt;T&gt; の話").replace(/<link>.*<\/link>/, `<link>${SITE}1</link>`)), FEED)![0]!.title).toBe("Vec<T> の話");
  });

  it("http(s) でないリンクの記事と、https でない画像は捨てる", () => {
    const items = parseFeed(rss("<item><title>bad</title><link>javascript:alert(1)</link></item>", item("ok", '<enclosure url="http://img.example/1.png" type="image/png"/><enclosure url="https://a.example/1.mp3" type="audio/mpeg"/>')), FEED);
    expect(items).toEqual([{ title: "ok", url: `${SITE}ok` }]);
  });

  it("11 件目からは読まず、途中で切れていても読める", () => {
    const xml = rss(...Array.from({ length: 30 }, (_, i) => item(`n${i}`)));
    expect(parseFeed(xml.slice(0, -200), FEED)).toHaveLength(10);
  });

  it("記事が 0 件のフィードは、フィードとして扱う", () => {
    expect(parseFeed(rss(), FEED)).toEqual([]);
    expect(parseFeed("<feed><title>x</title></feed>", FEED)).toEqual([]);
  });

  it.each(["<!doctype html><html><body>hi</body></html>", "plain text", "", '{"a":1}'])("フィードでないもの（%s）は null", (text) => {
    expect(parseFeed(text, FEED)).toBeNull();
  });

  it.each([
    [`<link rel="alternate" type="application/rss+xml" href="/feed">`, FEED],
    [`<link href='/feed?a=1&amp;b=2' type='application/atom+xml' rel='alternate'/>`, `${FEED}?a=1&b=2`],
    [`<link rel="alternate" hreflang="en" href="/en"><link rel=alternate type=application/rss+xml href=/feed>`, FEED],
    [`<link rel="stylesheet" href="/a.css">`, null],
    [`<link rel="alternate" type="application/rss+xml" href="javascript:alert(1)">`, null],
  ])("ページの %s からフィードを探す", (html, url) => {
    expect(findFeedUrl(html, SITE)).toBe(url);
  });
});

let auth: Record<string, string> = {};
// What the other sites answer, by URL.
let web: Record<string, () => Response | Promise<Response>> = {};
let asked: string[] = [];

const html = (head: string) => new Response(`<html><head>${head}</head></html>`, { headers: { "content-type": "text/html" } });
const feedOf = (...titles: string[]) => () => new Response(rss(...titles.map((title) => item(title, "<pubDate>Fri, 25 Dec 2026 16:00:00 GMT</pubDate>"))));

type Draft = { url: string; count?: number; thumbnails?: boolean };
function save(feeds: Draft[], fields: Record<string, string> = {}) {
  const form = new FormData();
  const blocks = feeds.map((feed, i) => ({ kind: "feed", id: `f${i}`, count: 3, ...feed }));
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks, sns: [], removeAvatar: false }));
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}
// Past the edge cache, which the page would otherwise come from.
const publicPage = async () => (await get("/_root.data")).text();
const studioId = async () => (await env.DB.prepare("SELECT id FROM studios").first<{ id: string }>())!.id;
const storedFeeds = async () => getFeeds(createDb(env.DB), await studioId());
const row = () => env.DB.prepare("SELECT * FROM feeds").first<{ url: string; feed_url: string; items: string; checked_at: number }>();
const age = (minutes: number) => env.DB.prepare("UPDATE feeds SET checked_at = ?").bind(Date.now() - minutes * 60_000).run();

beforeEach(async () => {
  await resetDb();
  auth = await identityHeaders("owner");
  await get("/admin", auth);
  web = { [SITE]: () => html(`<link rel="alternate" type="application/rss+xml" href="/feed">`), [FEED]: feedOf("one", "two", "three", "four") };
  asked = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const answer = web[url];
    if (!answer) throw new TypeError("no such site");
    return answer();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("新着記事の保存", () => {
  it("ページの URL からフィードを見つけ、選んだ件数を公開ページに出す", async () => {
    expect((await save([{ url: ` ${SITE} ` }])).status).toBe(200);
    expect(await row()).toMatchObject({ url: SITE, feed_url: FEED });
    const page = await (await get("/")).text();
    expect(page).toContain(`href="${SITE}one"`);
    // 16:00 UTC is the next day in Tokyo.
    expect(page).toContain('<time dateTime="2026-12-26">2026/12/26</time>');
    expect(page).toContain(`href="${SITE}three"`);
    expect(page).not.toContain(`href="${SITE}four"`);
  });

  it("保存済みの URL は読み直さず、サイトが落ちていても他の変更を保存できる", async () => {
    await save([{ url: FEED }]);
    web = {};
    asked = [];
    await save([{ url: FEED, count: 1 }]);
    expect(asked).toEqual([]);
    expect(await (await get("/")).text()).not.toContain(`href="${SITE}two"`);
  });

  it("読んでいる間に別の保存がフィードを消しても、両方の記事が残る", async () => {
    await save([{ url: FEED }]);
    const slow = "https://slow.example/feed";
    web[slow] = async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return feedOf("slow")();
    };
    const saving = save([{ url: FEED }, { url: slow }]);
    await vi.waitFor(() => expect(asked).toContain(slow));
    await save([]);
    await saving;
    expect((await storedFeeds()).map(({ url }) => url).sort()).toEqual([FEED, slow]);
  });

  it("読む量に上限がある", async () => {
    let sent = 0;
    web["https://endless.example/"] = () =>
      new Response(new ReadableStream({ pull: (controller) => (++sent > 1000 ? controller.close() : controller.enqueue(new Uint8Array(64 * 1024).fill(32))) }));
    expect(await (await save([{ url: "https://endless.example/" }])).text()).toContain("このページからは新着記事");
    expect(sent).toBeLessThan(50);
  });

  it("保存された記事がないブロックは、公開ページに何も出さない", async () => {
    await save([{ url: FEED }]);
    await env.DB.prepare("DELETE FROM feeds").run();
    expect(await publicPage()).not.toContain("保存すると");
    expect(await (await get("/")).text()).not.toContain("sk-feed");
  });

  it("記事のリンクにも UTM を付ける", async () => {
    await save([{ url: FEED }]);
    await env.DB.prepare("UPDATE studios SET tracking = ?").bind(JSON.stringify({ utm: { source: "s", medium: "m" } })).run();
    expect(await publicPage()).toContain(`${SITE}one?utm_source=s&utm_medium=m`);
  });

  it("ブロックを 1 つだけ削除したときも、そのフィードを消す", async () => {
    web["https://other.example/feed"] = feedOf("other");
    await save([{ url: FEED }, { url: "https://other.example/feed" }]);
    const form = new FormData();
    form.set("remove", JSON.stringify({ block: "f0" }));
    await exports.default.fetch(`${base}/admin?index`, { method: "POST", headers: auth, body: form });
    expect((await storedFeeds()).map(({ url }) => url)).toEqual(["https://other.example/feed"]);
  });

  it("使わなくなったフィードを消す", async () => {
    await save([{ url: FEED }]);
    await save([]);
    expect(await row()).toBeNull();
  });

  it.each([
    ["フィードのないページ", "https://none.example/", "このページからは新着記事"],
    ["開けないページ", "https://down.example/", "ページを開けませんでした"],
    ["URL でない文字", "abc", "URL の形式で入力してください"],
  ])("%sは保存せず、その欄にエラーを出す", async (_name, url, message) => {
    web["https://none.example/"] = () => html("");
    const page = await (await save([{ url: FEED }, { url }])).text();
    expect(page).toMatch(new RegExp(`id="blocks\\.1\\.url-error"[^>]*>${message}`));
    expect(page).not.toContain('id="blocks.0.url-error"');
    expect(await row()).toBeNull();
  });

  it("画像は選んだときだけ出す", async () => {
    web[FEED] = () => new Response(rss(item("one", '<enclosure url="https://img.example/1.png" type="image/png"/>')));
    const image = /<img[^>]*src="https:\/\/img\.example\/1\.png"[^>]*referrerPolicy="no-referrer"/i;
    await save([{ url: FEED }]);
    expect(await (await get("/")).text()).not.toMatch(image);
    await save([{ url: FEED, thumbnails: true }]);
    expect(await (await get("/")).text()).toMatch(image);
  });

  it("記事が 0 件なら何も出さない", async () => {
    web[FEED] = feedOf();
    await save([{ url: FEED }]);
    expect(await (await get("/")).text()).not.toContain("sk-feed");
  });

  it.each(THEME_KEYS)("%s のテーマで出る", async (themeKey) => {
    await save([{ url: FEED }], { themeKey });
    expect(await (await get("/")).text()).toContain(`class="sk-feed ${THEME_CLASSES[themeKey]}-feed"`);
  });

  it("記事のクリックを、ブロックの URL の名前でまとめて数える", async () => {
    await save([{ url: FEED }]);
    const target = /data-stat="([^"]+)"/.exec(await (await get("/")).text())![1]!;
    await exports.default.fetch(`${base}/api/click`, { method: "POST", headers: { "user-agent": UA.safariIos }, body: target });
    await vi.waitFor(async () => expect((await env.DB.prepare("SELECT count FROM page_stats WHERE kind = 'click'").all()).results).toEqual([{ count: 1 }]));
    expect(await (await get("/admin/stats", auth)).text()).toContain("記事（blog.example/feed）");
  });
});

describe("新着記事の更新", () => {
  beforeEach(async () => {
    await save([{ url: FEED }]);
    asked = [];
  });

  it("30 分たつまでは読み直さない", async () => {
    await age(29);
    await publicPage();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toEqual([]);
  });

  it("古くなると、待たせずに今の記事を返し、次から新しい記事を出す", async () => {
    let answered = false;
    web[FEED] = async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      answered = true;
      return feedOf("new", "one")();
    };
    await age(31);
    expect(await publicPage()).toContain(`${SITE}one`);
    expect(answered).toBe(false);
    await vi.waitFor(async () => expect((await row())!.items).toContain("new"));
    expect(await publicPage()).toContain(`${SITE}new`);
  });

  it("同じ確認時刻を見た呼び出しのうち、1 つだけが読みに行ける", async () => {
    const db = createDb(env.DB);
    await age(31);
    const id = await studioId();
    const [feed] = await getFeeds(db, id);
    expect([await claimFeedCheck(db, id, feed!), await claimFeedCheck(db, id, feed!)]).toEqual([true, false]);
  });

  it("ブログの RSS の場所が変わったら、ページから探し直す", async () => {
    await save([{ url: SITE }]);
    web = { [SITE]: () => html(`<link rel="alternate" type="application/rss+xml" href="/new">`), [`${SITE}new`]: feedOf("moved") };
    await age(31);
    await publicPage();
    await vi.waitFor(async () => expect(await row()).toMatchObject({ feed_url: `${SITE}new`, items: expect.stringContaining("moved") }));
  });

  it("同時に開かれても 1 度だけ読む", async () => {
    await age(31);
    await Promise.all(Array.from({ length: 5 }, publicPage));
    await vi.waitFor(() => expect(asked).toEqual([FEED]));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toEqual([FEED]);
  });

  it.each([
    ["つながらない", () => Promise.reject(new TypeError("down"))],
    ["エラーを返す", () => new Response("oops", { status: 500 })],
    ["フィードでないものを返す", () => html("")],
    ["記事のないフィードを返す", () => new Response(rss())],
    ["途中で切れたものを返す", () => new Response("<rss><channel><title>Mai")],
  ])("サイトが%sときは、前の記事を残し、すぐには読み直さない", async (_name, answer) => {
    web[FEED] = answer;
    await age(31);
    await publicPage();
    await vi.waitFor(async () => expect((await row())!.checked_at).toBeGreaterThan(Date.now() - 60_000));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const before = asked.length;
    expect(await publicPage()).toContain(`${SITE}one`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toHaveLength(before);
  });

  it("大きなフィードは、10 件を過ぎたところで読むのをやめる", async () => {
    let sent = 0;
    web[FEED] = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(new TextEncoder().encode(sent === 0 ? "<rss><channel>" : item(`big${sent}`, `<description>${"x".repeat(1000)}</description>`)));
            if (++sent > 20_000) controller.close();
          },
        }),
      );
    await age(31);
    await publicPage();
    await vi.waitFor(async () => expect(JSON.parse((await row())!.items)).toHaveLength(10));
    expect(sent).toBeLessThan(50);
  });
});
