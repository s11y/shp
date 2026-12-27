import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createDb, createPage, createStudio, getHomePage, getPage, getThemeSettings, savePageSections, saveThemeSettings } from "../src/db/repo";
import type { Section } from "../src/domain/section";
import { DEFAULT_THEME } from "../src/domain/theme";
import themeMigrationSql from "../migrations/0001_theme_key_and_accent.sql?raw";
import highlightMigrationSql from "../migrations/0003_highlight_first_link.sql?raw";
import perLinkColorSql from "../migrations/0004_per_link_color.sql?raw";
import dropThemeLookSql from "../migrations/0005_drop_theme_look.sql?raw";
import blocksSectionSql from "../migrations/0008_blocks_section.sql?raw";
import seedSql from "../seed/seed.sql?raw";

const db = createDb(env.DB);

const sections: Section[] = [
  { type: "profile", avatarKey: "avatars/a.png", displayName: "A", bio: "こんにちは" },
  { type: "blocks", blocks: [{ kind: "link", id: "1", label: "Site", url: "https://example.com/a?x=1", color: "#0b2545" }] },
  { type: "sns", accounts: [{ platform: "x", url: "https://x.com/a" }, { platform: "line", url: "https://line.me/R/ti/p/@a" }] },
];

let n = 0;
const newStudio = () => createStudio(db, { handle: `studio-${++n}-${crypto.randomUUID().slice(0, 8)}`, name: `Studio ${n}` });

describe("sections validation on write", () => {
  const invalid: [string, unknown][] = [
    ["未知の type", [{ type: "video", url: "https://example.com" }]],
    ["リンクの url が URL でない", [{ type: "blocks", blocks: [{ kind: "link", id: "1", label: "x", url: "not a url" }] }]],
    ["sns の url が URL でない", [{ type: "sns", accounts: [{ platform: "x", url: "nope" }] }]],
    ["javascript: スキームの url", [{ type: "blocks", blocks: [{ kind: "link", id: "1", label: "x", url: "javascript:alert(1)" }] }]],
    ["未知の kind", [{ type: "blocks", blocks: [{ kind: "video", id: "1" }] }]],
    ["ブロック画像でないキー", [{ type: "blocks", blocks: [{ kind: "link", id: "1", label: "x", url: "https://example.com", image: { key: "avatars/00000000-0000-0000-0000-000000000000.png", layout: "thumb" } }] }]],
    ["未知の画像レイアウト", [{ type: "blocks", blocks: [{ kind: "link", id: "1", label: "x", url: "https://example.com", image: { key: "blocks/00000000-0000-0000-0000-000000000000.png", layout: "wide" } }] }]],
    ["空の見出し", [{ type: "blocks", blocks: [{ kind: "heading", id: "1", text: "" }] }]],
    ["101 文字の見出し", [{ type: "blocks", blocks: [{ kind: "heading", id: "1", text: "a".repeat(101) }] }]],
    ["空のテキスト", [{ type: "blocks", blocks: [{ kind: "text", id: "1", text: "" }] }]],
    ["1001 文字のテキスト", [{ type: "blocks", blocks: [{ kind: "text", id: "1", text: "a".repeat(1001) }] }]],
    ["未知の SNS プラットフォーム", [{ type: "sns", accounts: [{ platform: "myspace", url: "https://example.com" }] }]],
  ];

  it.each(invalid)("createPage は %s を拒否し、何も保存しない", async (_name, bad) => {
    const studio = await newStudio();
    await expect(createPage(db, studio.id, { title: "t", sections: bad as Section[] })).rejects.toThrow();
    expect(await getHomePage(db, studio.id)).toBeNull();
  });

  it.each(invalid)("savePageSections は %s を拒否し、保存済みの値を変えない", async (_name, bad) => {
    const studio = await newStudio();
    await createPage(db, studio.id, { title: "t", sections });
    await expect(savePageSections(db, studio.id, "", bad as Section[])).rejects.toThrow();
    expect((await getHomePage(db, studio.id))?.sections).toEqual(sections);
  });
});

describe("validation on read", () => {
  it("DB に壊れた sections が入っていれば読み出しで失敗する", async () => {
    const studio = await newStudio();
    await env.DB.prepare("INSERT INTO pages (id, studio_id, slug, title, sections) VALUES (?, ?, '', 't', ?)")
      .bind(crypto.randomUUID(), studio.id, JSON.stringify([{ type: "unknown" }]))
      .run();
    await expect(getHomePage(db, studio.id)).rejects.toThrow();
  });
});

describe("studio scoping", () => {
  it("スタジオ A の studioId ではスタジオ B のページを取得できない", async () => {
    const [a, b] = [await newStudio(), await newStudio()];
    await createPage(db, b.id, { title: "B のトップ", sections });
    expect(await getHomePage(db, a.id)).toBeNull();
    expect(await getPage(db, a.id, "")).toBeNull();
    expect((await getHomePage(db, b.id))?.title).toBe("B のトップ");
  });

  it("スタジオ A の studioId ではスタジオ B のページを更新できない", async () => {
    const [a, b] = [await newStudio(), await newStudio()];
    await createPage(db, b.id, { title: "B", sections: [] });
    expect(await savePageSections(db, a.id, "", sections)).toBeNull();
    expect((await getHomePage(db, b.id))?.sections).toEqual([]);
  });

  it("テーマ設定もスタジオごとに分かれる", async () => {
    const [a, b] = [await newStudio(), await newStudio()];
    await saveThemeSettings(db, b.id, { themeKey: "pop", settings: {} });
    expect(await getThemeSettings(db, a.id)).toBeNull();
    expect(await getThemeSettings(db, b.id)).toEqual({ studioId: b.id, themeKey: "pop", settings: {} });
  });

  it("不正なテーマ設定は書き込みで拒否される", async () => {
    const studio = await newStudio();
    await expect(
      saveThemeSettings(db, studio.id, { themeKey: "default" as "soft", settings: DEFAULT_THEME.settings }),
    ).rejects.toThrow();
    expect(await getThemeSettings(db, studio.id)).toBeNull();
  });
});

describe("背景画像の設定", () => {
  const key = `backgrounds/${crypto.randomUUID()}.webp`;
  const choice = (background?: { key: string; dim: number }) => ({
    themeKey: "soft" as const,
    settings: { background },
  });

  it("背景ありでも、背景のない旧形式の行でも読み出せる", async () => {
    const studio = await newStudio();
    await saveThemeSettings(db, studio.id, choice({ key, dim: 80 }));
    expect((await getThemeSettings(db, studio.id))?.settings).toEqual({ background: { key, dim: 80 } });
    await env.DB.prepare("UPDATE themes_settings SET settings = ? WHERE studio_id = ?")
      .bind("{}", studio.id)
      .run();
    expect((await getThemeSettings(db, studio.id))?.settings).toEqual({});
  });

  it.each([
    ["アバターのキー", { key: `avatars/${crypto.randomUUID()}.png`, dim: 30 }],
    ["パスを抜けるキー", { key: "backgrounds/../secret.png", dim: 30 }],
    ["外部 URL", { key: "https://example.com/a.png", dim: 30 }],
    ["81 の暗さ", { key, dim: 81 }],
    ["負の暗さ", { key, dim: -1 }],
    ["小数の暗さ", { key, dim: 1.5 }],
  ])("%s は書き込みで拒否する", async (_name, background) => {
    const studio = await newStudio();
    await expect(saveThemeSettings(db, studio.id, choice(background))).rejects.toThrow();
    expect(await getThemeSettings(db, studio.id)).toBeNull();
  });
});

describe("フォントの設定", () => {
  it("知らないフォントは書き込みで拒否し、フォント指定のない行は読み出せる", async () => {
    const studio = await newStudio();
    await expect(
      saveThemeSettings(db, studio.id, { themeKey: "soft", settings: { font: "comic-sans" as "klee-one" } }),
    ).rejects.toThrow();
    expect(await getThemeSettings(db, studio.id)).toBeNull();
    await saveThemeSettings(db, studio.id, { themeKey: "soft", settings: {} });
    expect((await getThemeSettings(db, studio.id))?.settings).toEqual({});
  });
});

describe("ボタンの設定", () => {
  it("知らない形と塗りは書き込みで拒否し、指定のない行と指定のある行は読み出せる", async () => {
    const studio = await newStudio();
    for (const settings of [{ buttonShape: "circle" as "pill" }, { buttonFill: "gradient" as "solid" }]) {
      await expect(saveThemeSettings(db, studio.id, { themeKey: "soft", settings })).rejects.toThrow();
    }
    expect(await getThemeSettings(db, studio.id)).toBeNull();
    await saveThemeSettings(db, studio.id, { themeKey: "soft", settings: {} });
    expect((await getThemeSettings(db, studio.id))?.settings).toEqual({});
    await saveThemeSettings(db, studio.id, { themeKey: "soft", settings: { buttonShape: "rounded", buttonFill: "shadow" } });
    expect((await getThemeSettings(db, studio.id))?.settings).toEqual({ buttonShape: "rounded", buttonFill: "shadow" });
  });
});

describe("リンクの色の検証", () => {
  const item = { id: "1", label: "x", url: "https://example.com" };
  const badColors = ["red", "#fff", "#12345g", "#000000;x:y"];

  it.each(["color", "textColor"])("リンクの %s が #rrggbb でなければ書き込みで拒否する", async (field) => {
    const studio = await newStudio();
    for (const color of badColors) {
      const bad: Section[] = [{ type: "blocks", blocks: [{ kind: "link", ...item, [field]: color }] }];
      await expect(createPage(db, studio.id, { title: "t", sections: bad })).rejects.toThrow();
    }
    expect(await getHomePage(db, studio.id)).toBeNull();
  });
});

describe("先頭リンクの移行 (0003)", () => {
  const link = (id: string, extra: object = {}) => ({ id, label: id, url: `https://example.com/${id}`, ...extra });
  const insert = async (sections: unknown) => {
    const studio = await newStudio();
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO pages (id, studio_id, slug, title, sections) VALUES (?, ?, '', 't', ?)")
      .bind(id, studio.id, JSON.stringify(sections))
      .run();
    return async () =>
      (await env.DB.prepare("SELECT sections FROM pages WHERE id = ?").bind(id).first<{ sections: string }>())!.sections;
  };
  const migrate = () => env.DB.prepare(highlightMigrationSql).run();
  const profile = { type: "profile", avatarKey: null, displayName: "は\"な", bio: "1\n2" };
  const sns = { type: "sns", accounts: [{ platform: "x", url: "https://x.com/a" }] };

  it("links セクションごとに先頭のリンクだけを highlight: true にし、順序と他の値は変えない", async () => {
    const read = await insert([
      profile,
      { type: "links", items: [link("a"), link("b")] },
      sns,
      { type: "links", items: [link("c"), link("d")] },
    ]);
    await migrate();
    expect(JSON.parse(await read())).toEqual([
      profile,
      { type: "links", items: [link("a", { highlight: true }), link("b")] },
      sns,
      { type: "links", items: [link("c", { highlight: true }), link("d")] },
    ]);
  });

  it.each([
    ["links セクションがない", [profile, sns]],
    ["リンクが 0 件", [profile, { type: "links", items: [] }]],
    ["sections が空", []],
    ["highlight を指定済み", [{ type: "links", items: [link("a", { highlight: false }), link("b")] }]],
  ])("%s ページは 1 バイトも変えない", async (_name, sections) => {
    const read = await insert(sections);
    await migrate();
    expect(await read()).toBe(JSON.stringify(sections));
  });
});

describe("リンクごとの色への移行 (0004)", () => {
  const link = (id: string, extra: object = {}) => ({ id, label: id, url: `https://example.com/${id}`, ...extra });
  const profile = { type: "profile", avatarKey: null, displayName: "は\"な", bio: "1\n2" };
  const sns = { type: "sns", accounts: [{ platform: "x", url: "https://x.com/a" }] };
  const links = (...items: object[]) => ({ type: "links", items });

  const insert = async (theme: { themeKey: string; settings: object } | null, sections: unknown) => {
    const studio = await newStudio();
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO pages (id, studio_id, slug, title, sections) VALUES (?, ?, '', 't', ?)")
      .bind(id, studio.id, JSON.stringify(sections))
      .run();
    if (theme) {
      await env.DB.prepare("INSERT INTO themes_settings (studio_id, theme_key, settings) VALUES (?, ?, ?)")
        .bind(studio.id, theme.themeKey, JSON.stringify(theme.settings))
        .run();
    }
    const column = async (sql: string, key: string) =>
      (await env.DB.prepare(sql).bind(key).first<{ v: string }>())?.v;
    return {
      sections: () => column("SELECT sections AS v FROM pages WHERE id = ?", id),
      settings: () => column("SELECT settings AS v FROM themes_settings WHERE studio_id = ?", studio.id),
    };
  };
  const migrate = () =>
    env.DB.batch(perLinkColorSql.split("--> statement-breakpoint").map((s) => env.DB.prepare(s)));
  const before = [profile, links(link("a", { highlight: false }), link("b", { highlight: true })), sns];

  it.each([
    ["soft はアクセント色", "soft", { accent: "#123abc" }, "#123abc"],
    ["soft で色を指定済みならその色", "soft", { accent: "#123abc", highlightColor: "#0b2545" }, "#0b2545"],
    ["pop は青", "pop", { accent: "#ffe14d" }, "#2f5fe0"],
    ["pop で色を指定済みならその色", "pop", { accent: "#ffe14d", highlightColor: "#0b2545" }, "#0b2545"],
    ["editorial は色なし", "editorial", { accent: "#123abc", linkColor: "#fff1a8" }, undefined],
    ["editorial で色を指定済みならその色", "editorial", { accent: "#123abc", highlightColor: "#0b2545" }, "#0b2545"],
  ])("目立たせたリンクの色: %s", async (_name, themeKey, settings, color) => {
    const row = await insert({ themeKey, settings }, before);
    await migrate();
    expect(JSON.parse((await row.sections())!)).toEqual([
      profile,
      links(link("a"), link("b", color ? { color } : {})),
      sns,
    ]);
    const { highlightColor: _, ...kept } = settings as Record<string, string>;
    expect(JSON.parse((await row.settings())!)).toEqual(kept);
  });

  it("複数の links セクションを直し、テーマ設定の行がなければ soft の既定色を使う", async () => {
    const row = await insert(null, [links(link("a", { highlight: true })), links(), links(link("b", { highlight: true }))]);
    await migrate();
    expect(JSON.parse((await row.sections())!)).toEqual([
      links(link("a", { color: "#B4533A" })),
      links(),
      links(link("b", { color: "#B4533A" })),
    ]);
  });

  it.each([
    ["links セクションがない", [profile, sns]],
    ["リンクが 0 件", [profile, links()]],
    ["sections が空", []],
    ["highlight のないリンクだけ", [links(link("a"), link("b", { color: "#000000" }))]],
  ])("%s ページと設定は 1 バイトも変えない", async (_name, sections) => {
    const settings = { accent: "#123abc", linkColor: "#fff1a8" };
    const row = await insert({ themeKey: "soft", settings }, sections);
    await migrate();
    expect(await row.sections()).toBe(JSON.stringify(sections));
    expect(await row.settings()).toBe(JSON.stringify(settings));
  });

  it("2 回実行しても結果は変わらない", async () => {
    const row = await insert({ themeKey: "pop", settings: { accent: "#ffe14d", highlightColor: "#0b2545" } }, before);
    await migrate();
    const once = [await row.sections(), await row.settings()];
    await migrate();
    expect([await row.sections(), await row.settings()]).toEqual(once);
  });
});

describe("テーマの見た目の設定をなくす移行 (0005)", () => {
  const link = (id: string, extra: object = {}) => ({ id, label: id, url: `https://example.com/${id}`, ...extra });
  const profile = { type: "profile", avatarKey: null, displayName: "は\"な", bio: "1\n2" };
  const sns = { type: "sns", accounts: [{ platform: "x", url: "https://x.com/a" }] };
  const links = (...items: object[]) => ({ type: "links", items });
  const background = { key: `backgrounds/${crypto.randomUUID()}.webp`, dim: 45 };
  const original = [profile, links(link("a"), link("b", { color: "#000000" })), sns, links(), links(link("c"))];

  const insert = async (settings: object | null, sections: unknown = original) => {
    const studio = await newStudio();
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO pages (id, studio_id, slug, title, sections) VALUES (?, ?, '', 't', ?)")
      .bind(id, studio.id, JSON.stringify(sections))
      .run();
    if (settings) {
      await env.DB.prepare("INSERT INTO themes_settings (studio_id, theme_key, settings) VALUES (?, 'editorial', ?)")
        .bind(studio.id, JSON.stringify(settings))
        .run();
    }
    const column = async (sql: string, key: string) =>
      (await env.DB.prepare(sql).bind(key).first<{ v: string }>())?.v;
    return {
      sections: () => column("SELECT sections AS v FROM pages WHERE id = ?", id),
      settings: () => column("SELECT settings AS v FROM themes_settings WHERE studio_id = ?", studio.id),
    };
  };
  const migrate = () =>
    env.DB.batch(dropThemeLookSql.split("--> statement-breakpoint").map((s) => env.DB.prepare(s)));

  it("色のないリンクに linkColor を入れ、設定は背景だけを残す", async () => {
    const row = await insert({ accent: "#123abc", linkColor: "#fff1a8", profileBox: "card", background });
    await migrate();
    expect(JSON.parse((await row.sections())!)).toEqual([
      profile,
      links(link("a", { color: "#fff1a8" }), link("b", { color: "#000000" })),
      sns,
      links(),
      links(link("c", { color: "#fff1a8" })),
    ]);
    expect(JSON.parse((await row.settings())!)).toEqual({ background });
  });

  it.each([
    ["linkColor がない", { accent: "#123abc", profileBox: "none" }, {}],
    ["設定の行がない", null, undefined],
  ])("%s ページは 1 バイトも変えない", async (_name, settings, kept) => {
    const row = await insert(settings);
    await migrate();
    expect(await row.sections()).toBe(JSON.stringify(original));
    const stored = await row.settings();
    expect(stored && JSON.parse(stored)).toEqual(kept);
  });

  it("2 回実行しても結果は変わらない", async () => {
    const row = await insert({ accent: "#123abc", linkColor: "#fff1a8" });
    await migrate();
    const once = [await row.sections(), await row.settings()];
    await migrate();
    expect([await row.sections(), await row.settings()]).toEqual(once);
  });
});

describe("ブロックへの移行 (0008)", () => {
  const link = (id: string, extra: object = {}) => ({ id, label: id, url: `https://example.com/${id}`, ...extra });
  const linkBlock = (id: string, extra: object = {}) => ({ kind: "link", ...link(id, extra) });
  const profile = { type: "profile", avatarKey: null, displayName: "は\"な", bio: "1\n2" };
  const sns = { type: "sns", accounts: [{ platform: "x", url: "https://x.com/a" }] };
  const links = (...items: object[]) => ({ type: "links", items });
  const blocks = (...items: object[]) => ({ type: "blocks", blocks: items });

  const insert = async (sections: unknown) => {
    const studio = await newStudio();
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO pages (id, studio_id, slug, title, sections) VALUES (?, ?, '', 't', ?)")
      .bind(id, studio.id, JSON.stringify(sections))
      .run();
    return {
      studioId: studio.id,
      stored: async () =>
        (await env.DB.prepare("SELECT sections FROM pages WHERE id = ?").bind(id).first<{ sections: string }>())!.sections,
    };
  };
  const migrate = () => env.DB.prepare(blocksSectionSql).run();

  it("links セクションを同じ順序の blocks セクションにし、他の値は変えず、読み出せる", async () => {
    const full = { color: "#0b2545", openInBrowser: true };
    const row = await insert([profile, links(link("b", full), link("a")), sns, links()]);
    await migrate();
    const expected = [profile, blocks(linkBlock("b", full), linkBlock("a")), sns, blocks()];
    expect(JSON.parse(await row.stored())).toStrictEqual(expected);
    expect((await getHomePage(db, row.studioId))?.sections).toEqual(expected);
  });

  it.each([
    ["links セクションがない", [profile, sns]],
    ["sections が空", []],
    ["移行済み", [profile, blocks(linkBlock("a"), { kind: "heading", id: "h", text: "見出し" }), sns]],
  ])("%s ページは 1 バイトも変えない", async (_name, sections) => {
    const row = await insert(sections);
    await migrate();
    expect(await row.stored()).toBe(JSON.stringify(sections));
  });
});

describe("round trip", () => {
  it("保存した sections を読み出すと同じ値が返る", async () => {
    const studio = await newStudio();
    const created = await createPage(db, studio.id, { title: "トップ", sections });
    expect(created.sections).toEqual(sections);
    expect((await getHomePage(db, studio.id))?.sections).toEqual(sections);

    const updated: Section[] = [...sections].reverse();
    await savePageSections(db, studio.id, "", updated);
    expect((await getHomePage(db, studio.id))?.sections).toEqual(updated);
  });
});

describe("seed", () => {
  it("seed.sql を適用すると、検証を通るトップページとテーマができ、再実行しても変わらない", async () => {
    const statements = seedSql.split("\n").filter((l) => l.trim() && !l.startsWith("--"));
    for (let i = 0; i < 2; i++) await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
    const page = await getHomePage(db, "seed-studio");
    expect(page?.sections.map((s) => s.type)).toEqual(["profile", "blocks", "sns"]);
    expect((await getThemeSettings(db, "seed-studio"))?.themeKey).toBe("soft");
  });
});

describe("テーマ設定の移行 (0001)", () => {
  const runMigration = () =>
    env.DB.batch(themeMigrationSql.split("--> statement-breakpoint").map((s) => env.DB.prepare(s)));
  const insertTheme = async (studioId: string, themeKey: string, settings: unknown) => {
    await env.DB.prepare("INSERT INTO themes_settings (studio_id, theme_key, settings) VALUES (?, ?, ?)")
      .bind(studioId, themeKey, JSON.stringify(settings))
      .run();
  };
  const storedTheme = async (studioId: string) => {
    const row = await env.DB.prepare("SELECT theme_key, settings FROM themes_settings WHERE studio_id = ?")
      .bind(studioId)
      .first<{ theme_key: string; settings: string }>();
    return { themeKey: row!.theme_key, settings: JSON.parse(row!.settings) };
  };

  it("旧形式 ({colors, font}) の行を soft と {accent} に変換する", async () => {
    const studio = await newStudio();
    await insertTheme(studio.id, "default", {
      colors: { background: "#ffffff", foreground: "#111111", accent: "#2563eb" },
      font: "serif",
    });
    await runMigration();
    expect(await storedTheme(studio.id)).toEqual({
      themeKey: "soft",
      settings: { accent: "#2563eb" },
    });
  });

  it("旧 accent が #rrggbb でなければ soft の既定色にする", async () => {
    const studio = await newStudio();
    await insertTheme(studio.id, "default", { colors: { accent: "blue" }, font: "sans" });
    await runMigration();
    expect((await storedTheme(studio.id)).settings).toEqual({ accent: "#B4533A" });
  });

  it("新形式の行は変えず、行がなくても失敗しない", async () => {
    await runMigration();
    const studio = await newStudio();
    await insertTheme(studio.id, "pop", { accent: "#a8e6cf" });
    await runMigration();
    expect(await storedTheme(studio.id)).toEqual({ themeKey: "pop", settings: { accent: "#a8e6cf" } });
  });
});
