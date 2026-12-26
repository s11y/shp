import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import AdminPage from "../../app/routes/admin._index";
import { DEFAULT_THEME, type ThemeChoice } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;

const initial = {
  displayName: "Hana",
  bio: "",
  textColor: undefined,
  blocks: [{ kind: "link", id: "blog", label: "ブログ", url: "https://example.com/blog" }],
  sns: [],
  removeAvatar: false,
};
// A test that needs other button settings sets this and mounts again.
let theme: ThemeChoice = DEFAULT_THEME;
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <AdminPage {...(props as any)} />,
    HydrateFallback: () => null,
    loader: () => ({ avatarKey: null, images: {}, initial, theme }),
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
// React listens for the native input event and compares against the value it last saw.
async function type(selector: string, value: string) {
  const field = $<HTMLInputElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!;
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function add(kind: string) {
  await click('[data-add="blocks"]');
  await click(`[data-kind="${kind}"]`);
}
const preview = () => [...$("section[aria-label='プレビュー'] .sk-soft-blocks").children].map((el) => `${el.tagName} ${el.textContent}`);
const rows = () => [...$("section[aria-labelledby='h-blocks'] ol").children].map((li) => li.getAttribute("data-row"));
const dirty = () => $("header").textContent!.includes("未保存の変更があります");
const payload = () => JSON.parse($<HTMLInputElement>('input[name="payload"]').value).blocks;

async function mount() {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Stub initialEntries={["/admin"]} />));
}
function unmount() {
  act(() => root.unmount());
  document.body.innerHTML = "";
}

beforeEach(mount);

afterEach(() => {
  unmount();
  theme = DEFAULT_THEME;
});

describe("コンテンツの編集", () => {
  it("追加する種類を選ぶと、入力欄が開き、入力がプレビューにすぐ出る", async () => {
    await add("heading");
    expect(document.querySelector("[data-kind]")).toBeNull();
    expect(document.activeElement!.id).toBe("blocks.1.text");
    // Nothing typed yet, so nothing to draw.
    expect(preview()).toEqual(["A ブログ"]);
    await type('[id="blocks.1.text"]', "お知らせ");

    await add("text");
    expect(document.activeElement!.tagName).toBe("TEXTAREA");
    await type('[id="blocks.2.text"]', "1 行目\n2 行目");

    expect(preview()).toEqual(["A ブログ", "H2 お知らせ", "P 1 行目\n2 行目"]);
    expect(payload().map((b: { kind: string }) => b.kind)).toEqual(["link", "heading", "text"]);
    expect(dirty()).toBe(true);
  });

  it("並べ替えと削除がプレビューと送信内容に反映され、元に戻すと未保存の表示が消える", async () => {
    await add("heading");
    await type('[id="blocks.1.text"]', "お知らせ");
    const id = rows()[1]!;
    await click(`[data-row="${id}"] [data-edit]`);
    await click(`[data-row="${id}"] [data-move="up"]`);
    expect(rows()).toEqual([id, "blog"]);
    expect(preview()).toEqual(["H2 お知らせ", "A ブログ"]);
    expect($(`[data-row="${id}"]`).textContent).toContain("お知らせ");

    await click(`[data-row="${id}"] [data-edit]`);
    await click(`[data-row="${id}"] [aria-label="お知らせを削除"]`);
    expect(preview()).toEqual(["A ブログ"]);
    expect(dirty()).toBe(false);
  });

  it("埋め込みは URL を入れるとプレビューにプレーヤーが出て、閉じた行にサービス名と URL が出る", async () => {
    await add("embed");
    const frame = () => document.querySelector("section[aria-label='プレビュー'] iframe");
    await type('[id="blocks.1.url"]', "https://example.com/video");
    expect(frame()).toBeNull();
    await type('[id="blocks.1.url"]', "https://youtu.be/dQw4w9WgXcQ");
    expect(frame()!.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");

    const id = rows()[1]!;
    await click(`[data-row="${id}"] [data-edit]`);
    expect($(`[data-row="${id}"]`).textContent).toContain("YouTubehttps://youtu.be/dQw4w9WgXcQ");
  });

  it("Escape と外側の操作で選択肢を閉じる", async () => {
    await click('[data-add="blocks"]');
    expect(document.querySelectorAll("[data-kind]")).toHaveLength(5);
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector("[data-kind]")).toBeNull();
    expect(document.activeElement).toBe($('[data-add="blocks"]'));

    await click('[data-add="blocks"]');
    await act(async () => void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(document.querySelector("[data-kind]")).toBeNull();
  });
});

describe("リンクの文字の色", () => {
  const choice = (group: "ボタンの色" | "文字の色") => $(`[role="group"][aria-label="ブログの${group}"]`);
  // Opens the panel from the color's circle, unless it is open, and types the code.
  async function pick(group: "ボタンの色" | "文字の色", color: string) {
    const circle = choice(group).querySelector("button")!;
    if (circle.getAttribute("aria-expanded") === "false") await act(async () => circle.click());
    const code = `[aria-label="ブログの${group} カラーコード"]`;
    await act(async () => $(code).focus());
    await type(code, color);
    await act(async () => $(code).blur());
  }
  const textChoice = () => choice("文字の色");
  const defaultSwatch = () => textChoice().querySelector("button")!.getAttribute("aria-label");
  const warning = () => textChoice().querySelector('[role="status"]')?.textContent;
  const previewStyle = () => $("section[aria-label='プレビュー'] a").getAttribute("style");
  const open = () => click('[data-row="blog"] [data-edit]');

  it("ボタンの色と別に選べて、プレビューと送信内容にすぐ出て、標準に戻すと消える", async () => {
    await open();
    expect(defaultSwatch()).toBe("ブログの文字の色 #3b2f2a");
    await pick("ボタンの色", "#b4533a");
    // The default is what the page would pick to read on this button.
    expect(defaultSwatch()).toBe("ブログの文字の色 #ffffff");
    await pick("文字の色", "#111111");
    expect(payload()[0]).toMatchObject({ color: "#b4533a", textColor: "#111111" });
    expect(previewStyle()).toContain("--sk-link-text: #111111");

    await click('[aria-label="ブログの文字の色 標準に戻す"]');
    expect(defaultSwatch()).toBe("ブログの文字の色 #ffffff");
    expect(payload()[0]).not.toHaveProperty("textColor");
    expect(previewStyle()).not.toContain("--sk-link-text");

    await pick("文字の色", "#111111");
    await click('[data-row="blog"] [data-edit]');
    expect($('[data-row="blog"] [role="img"]').getAttribute("aria-label")).toBe("リンク 色 #b4533a 文字の色 #111111");
  });

  it("ボタンの色に近い文字の色は読みにくいと知らせる", async () => {
    await open();
    await pick("ボタンの色", "#b4533a");
    expect(warning()).toBeUndefined();
    await pick("文字の色", "#5b7f6b");
    expect(warning()).toBe("文字の色がボタンの色に近く、読みにくくなります");
    // The same text reads on a white button.
    await pick("ボタンの色", "#ffffff");
    expect(warning()).toBeUndefined();
  });

  it("枠線だけのボタンは、ボタンの色ではなくページの背景と比べる", async () => {
    unmount();
    theme = { themeKey: "soft", settings: { buttonFill: "outline" } };
    await mount();
    await open();
    await pick("ボタンの色", "#b4533a");
    await pick("文字の色", "#111111");
    expect(warning()).toBeUndefined();
    await pick("文字の色", "#ffffff");
    expect(warning()).toBe("文字の色が背景に近く、読みにくくなります");
  });
});
