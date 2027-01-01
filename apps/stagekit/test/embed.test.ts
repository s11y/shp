import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, saveThemeSettings } from "../src/db/repo";
import { measuredHeight, parseEmbed } from "../src/domain/embed";
import { Block } from "../src/domain/section";
import { purgePublicPage } from "../src/cache/public-page";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { THEME_KEYS } from "../src/domain/theme";

const YT = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
const WIDE = { aspectRatio: "16 / 9" };
const scPlayer = (page: string) => `https://w.soundcloud.com/player/?url=${encodeURIComponent(page)}&visual=false`;

describe("parseEmbed", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", YT],
    ["https://youtube.com/watch?v=dQw4w9WgXcQ&list=PL0123456789&index=2", YT],
    ["https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ", YT],
    ["http://WWW.YouTube.com/watch?v=dQw4w9WgXcQ", YT],
    ["https://youtu.be/dQw4w9WgXcQ?si=AbCdEfGhIjKlMnOp", YT],
    ["https://youtu.be/dQw4w9WgXcQ?t=43", `${YT}?start=43`],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s", `${YT}?start=90`],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s", `${YT}?start=3723`],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ?start=12", `${YT}?start=12`],
    ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", YT],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=abc", YT],
    ["https://www.youtube.com/live/dQw4w9WgXcQ?feature=share", YT],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=x", YT],
  ])("YouTube %s", (url, src) => {
    expect(parseEmbed(url)).toMatchObject({ provider: "youtube", name: "YouTube", src, size: WIDE });
  });

  it.each([
    ["https://www.instagram.com/instagram/", "instagram"],
    ["https://instagram.com/some.one_1?igsh=abc&utm_source=qr", "some.one_1"],
    ["https://www.instagram.com/p/fA9uwTtkSN/?igsh=abc", "p/fA9uwTtkSN"],
    ["https://www.instagram.com/p/fA9uwTtkSN/?img_index=2", "p/fA9uwTtkSN"],
    ["https://www.instagram.com/reel/DhnuzjmBavF/", "reel/DhnuzjmBavF"],
    ["https://www.instagram.com/reels/DhnuzjmBavF/", "reel/DhnuzjmBavF"],
    ["https://www.instagram.com/some.one/p/fA9uwTtkSN/", "p/fA9uwTtkSN"],
    ["https://www.instagram.com/some.one/reel/DhnuzjmBavF/", "reel/DhnuzjmBavF"],
  ])("Instagram %s", (url, page) => {
    expect(parseEmbed(url)).toMatchObject({ provider: "instagram", name: "Instagram", src: `https://www.instagram.com/${page}/embed/` });
  });

  it("ショート動画は縦長にする", () => {
    expect(parseEmbed("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toMatchObject({ src: YT, size: { aspectRatio: "9 / 16", maxWidth: 320 } });
  });

  it.each([
    ["track/4uLU6hMCjMI75M1A2tKUQC?si=abc123", "track/4uLU6hMCjMI75M1A2tKUQC", 152],
    ["intl-ja/track/4uLU6hMCjMI75M1A2tKUQC", "track/4uLU6hMCjMI75M1A2tKUQC", 152],
    ["episode/512ojhOuo1ktJprKbVcKyQ", "episode/512ojhOuo1ktJprKbVcKyQ", 152],
    ["album/1DFixLWuPkv3KT3TnV35m3", "album/1DFixLWuPkv3KT3TnV35m3", 352],
    ["playlist/37i9dQZF1DXcBWIGoYBM5M", "playlist/37i9dQZF1DXcBWIGoYBM5M", 352],
    ["show/4rOoJ6Egrf8K2IrywzwOMk", "show/4rOoJ6Egrf8K2IrywzwOMk", 352],
    ["intl-pt/artist/0OdUWJ0sBjDrqHygGUXeCF", "artist/0OdUWJ0sBjDrqHygGUXeCF", 352],
  ])("Spotify %s", (path, embedPath, height) => {
    expect(parseEmbed(`https://open.spotify.com/${path}`)).toMatchObject({
      provider: "spotify",
      src: `https://open.spotify.com/embed/${embedPath}`,
      size: { height },
    });
  });

  it.each([
    ["jp/album/first-love/1440857781", "jp/album/first-love/1440857781", 450],
    ["jp/album/first-love/1440857781?i=1440857786&l=en", "jp/album/first-love/1440857781?i=1440857786", 175],
    ["us/album/1440857781", "us/album/1440857781", 450],
    ["jp/song/automatic/1440857786", "jp/song/automatic/1440857786", 175],
    ["jp/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb", "jp/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb", 450],
    ["jp/playlist/mine/pl.u-76oNk4ksvbK1x", "jp/playlist/mine/pl.u-76oNk4ksvbK1x", 450],
    ["jp/album/初恋/1440857781", `jp/album/${encodeURIComponent("初恋")}/1440857781`, 450],
  ])("Apple Music %s", (path, embedPath, height) => {
    expect(parseEmbed(`https://music.apple.com/${path}`)).toMatchObject({
      provider: "appleMusic",
      src: `https://embed.music.apple.com/${embedPath}`,
      size: { height },
    });
  });

  it.each([
    ["https://soundcloud.com/forss/flickermood?si=abc&utm_source=clipboard", "https://soundcloud.com/forss/flickermood", 166],
    ["https://m.soundcloud.com/forss/flickermood/", "https://soundcloud.com/forss/flickermood", 166],
    ["https://soundcloud.com/forss/sets/soulhack", "https://soundcloud.com/forss/sets/soulhack", 450],
  ])("SoundCloud %s", (url, page, height) => {
    expect(parseEmbed(url)).toMatchObject({ provider: "soundcloud", src: scPlayer(page), size: { height } });
  });

  it.each([
    "",
    "dQw4w9WgXcQ",
    "youtube.com/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)",
    "javascript://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "data:text/html,<script>alert(1)</script>",
    "ftp://youtu.be/dQw4w9WgXcQ",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://evilyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com@evil.example/watch?v=dQw4w9WgXcQ",
    "https://evil.example/?u=https://youtu.be/dQw4w9WgXcQ",
    "https://open.spotify.com.evil.example/track/4uLU6hMCjMI75M1A2tKUQC",
    "https://www.youtube.com/",
    "https://www.youtube.com/@channel",
    "https://www.youtube.com/playlist?list=PL0123456789",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ%22%3E",
    "https://www.youtube.com/embed/videoseries?list=PL0123456789",
    "https://www.youtube.com/embed/live_stream?channel=UC0123456789",
    "https://youtu.be/dQw4w9WgXcQ/extra",
    "https://music.youtube.com/shorts/dQw4w9WgXcQ",
    "https://open.spotify.com/user/someone",
    "https://open.spotify.com/track/short",
    "https://open.spotify.com/constructor/4uLU6hMCjMI75M1A2tKUQC",
    "https://spotify.link/abc123",
    "https://music.apple.com/jp/artist/utada-hikaru/18756224",
    "https://music.apple.com/jp/album/first-love",
    "https://music.apple.com/album/first-love/1440857781",
    "https://music.apple.com/jp/playlist/mine/1440857781",
    "https://soundcloud.com/forss",
    "https://soundcloud.com/forss/sets",
    "https://soundcloud.com/forss/likes",
    "https://soundcloud.com/discover/sets/charts-top",
    "https://on.soundcloud.com/abc123",
    "https://instagram.com.evil.example/someone",
    "https://www.instagram.com/",
    "https://www.instagram.com/explore/",
    "https://www.instagram.com/Accounts/",
    "https://www.instagram.com/developer/",
    "https://www.instagram.com/reels/",
    "https://www.instagram.com/explore/p/fA9uwTtkSN/",
    "https://www.instagram.com/stories/someone/123456789/",
    "https://www.instagram.com/share/p/abcdefgh",
    "https://www.instagram.com/p/",
    "https://www.instagram.com/p/fA9uwTtkSN/extra",
    "https://www.instagram.com/someone/tagged/",
    "https://www.instagram.com/some%22one/",
  ])("%j は埋め込まない", (url) => {
    expect(parseEmbed(url)).toBeNull();
  });
});

describe("Instagram が伝える高さ", () => {
  const message = (type: string, details: unknown) => JSON.stringify({ type, details });
  it.each([
    [message("MEASURE", { height: 428.5 }), 429],
    [message("MEASURE", { height: 1e9 }), 3000],
    [message("MEASURE", { height: 0 }), null],
    [message("MEASURE", { height: "500" }), null],
    [message("MEASURE", null), null],
    [message("LOADING", { height: 500 }), null],
    ["null", null],
    ["not json", null],
    [{ type: "MEASURE", details: { height: 500 } }, null],
  ])("%j は %s", (data, height) => {
    expect(measuredHeight(data)).toBe(height);
  });
});

describe("埋め込みブロックの検証", () => {
  const errorsOf = (url: string) => Block.safeParse({ kind: "embed", id: "e", url }).error?.issues.map((issue) => issue.message) ?? [];

  it("対応するサービスの URL を受け付ける", () => {
    expect(errorsOf("https://youtu.be/dQw4w9WgXcQ")).toEqual([]);
  });

  it("対応していない URL には対応サービスを伝える", () => {
    expect(errorsOf("https://example.com/video")).toEqual(["YouTube、Spotify、Apple Music、SoundCloud、Instagram の URL を入力してください"]);
  });

  it.each([
    ["javascript:alert(1)", "http(s) の URL のみ指定できます"],
    ["", "URL の形式で入力してください"],
  ])("%j は 1 つの理由で拒む", (url, message) => {
    expect(errorsOf(url)).toEqual([message]);
  });
});

describe("埋め込みの保存と公開ページ", () => {
  let auth: Record<string, string> = {};

  const urls = [
    "https://youtu.be/dQw4w9WgXcQ?t=43",
    "https://open.spotify.com/intl-ja/track/4uLU6hMCjMI75M1A2tKUQC",
    "https://music.apple.com/jp/album/first-love/1440857781",
    "https://soundcloud.com/forss/flickermood",
  ];
  const blocks = urls.map((url, i) => ({ kind: "embed", id: `e${i}`, url: ` ${url} ` }));

  const save = (content: unknown[]) => {
    const form = new FormData();
    form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks: content, sns: [], removeAvatar: false }));
    return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
  };
  const storedBlocks = async () => {
    const row = await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>();
    return (JSON.parse(row!.sections) as { type: string; blocks?: unknown[] }[]).find((s) => s.type === "blocks")?.blocks;
  };

  beforeEach(async () => {
    await resetDb();
    auth = await identityHeaders("owner");
    await get("/admin", auth);
  });

  it("入力した URL だけを保存する", async () => {
    expect((await save(blocks)).status).toBe(200);
    expect(await storedBlocks()).toEqual(urls.map((url, i) => ({ kind: "embed", id: `e${i}`, url })));
  });

  it("対応していない URL は保存せず、その欄にエラーを出す", async () => {
    await save(blocks);
    const before = await storedBlocks();
    const res = await save([blocks[0], { kind: "embed", id: "bad", url: "https://vimeo.com/1" }]);
    expect(await res.text()).toContain("YouTube、Spotify、Apple Music、SoundCloud、Instagram の URL を入力してください");
    expect(await storedBlocks()).toEqual(before);
  });

  it.each(THEME_KEYS)("%s は各サービスのプレーヤーを順に描画し、クリック計測を付けない", async (themeKey) => {
    await save(blocks);
    const { id } = (await env.DB.prepare("SELECT id FROM studios").first<{ id: string }>())!;
    await saveThemeSettings(createDb(env.DB), id, { themeKey, settings: {} });
    await purgePublicPage(`${base}/`);
    const html = await (await get("/")).text();
    const frames = [...html.matchAll(/<iframe [^>]*>/g)].map(([tag]) => tag);
    expect(frames.map((tag) => tag.match(/ src="([^"]*)"/)![1]!.replaceAll("&amp;", "&"))).toEqual([
      `${YT}?start=43`,
      "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC",
      "https://embed.music.apple.com/jp/album/first-love/1440857781",
      scPlayer("https://soundcloud.com/forss/flickermood"),
    ]);
    expect(frames.map((tag) => tag.match(/ title="([^"]*)"/)![1])).toEqual(["YouTube", "Spotify", "Apple Music", "SoundCloud"]);
    for (const tag of frames) {
      expect(tag).toContain('loading="lazy"');
      expect(tag).toMatch(/referrerpolicy="strict-origin-when-cross-origin"/i);
      expect(tag).not.toContain("data-stat");
    }
    expect(frames[0]).toContain('allow="encrypted-media; picture-in-picture; fullscreen"');
    expect(frames[0]).toContain('style="aspect-ratio:16 / 9"');
    expect(frames[1]).toContain('style="height:152px"');
  });

  it("アクセス画面のクリック数の表に埋め込みを出さない", async () => {
    await save([...blocks, { kind: "link", id: "l", label: "ブログ", url: "https://example.com/blog" }]);
    const html = await (await get("/admin/stats", auth)).text();
    const table = html.slice(html.indexOf("<tbody"), html.indexOf("</tbody>"));
    expect(table).toContain("ブログ");
    expect(table.match(/<tr/g)).toHaveLength(1);
  });
});
