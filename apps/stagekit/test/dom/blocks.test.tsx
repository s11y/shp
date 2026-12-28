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
  blocks: [{ kind: "link", id: "blog", label: "ブログ", url: "https://example.com/blog" }] as object[],
  sns: [],
  removeAvatar: false,
};
// A test that needs other button settings or blocks sets these and mounts again.
let theme: ThemeChoice = DEFAULT_THEME;
let blocks = initial.blocks;
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <AdminPage {...(props as any)} />,
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial: { ...initial, blocks }, theme }),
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
  blocks = initial.blocks;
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
  const open = async () => {
    await click('[data-row="blog"] [data-edit]');
    await click('[data-row="blog"] [data-add-option="colors"]');
  };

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

describe("リンクの追加の設定", () => {
  const link = (id: string, rest: object = {}) => ({ kind: "link", id, label: id, url: `https://example.com/${id}`, ...rest });
  const edit = (id: string) => click(`[data-row="${id}"] [data-edit]`);
  const addable = (id: string) => [...document.querySelectorAll(`[data-row="${id}"] [data-add-option]`)].map((b) => b.textContent);
  const shareButton = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "全ボタンに適用");
  const colors = () => payload().map((b: { color?: string; textColor?: string }) => [b.color, b.textColor]);
  async function mountWith(next: object[]) {
    unmount();
    blocks = next;
    await mount();
  }

  it("使っていない設定は追加のボタンになり、使っている設定ははじめから出る", async () => {
    await mountWith([link("plain"), link("full", { color: "#b4533a", openInBrowser: true })]);
    await edit("plain");
    expect(addable("plain")).toEqual(["画像", "色", "外部ブラウザで開く"]);
    expect(document.querySelector('[data-row="plain"] :is([type="file"], [type="checkbox"], [aria-expanded="false"])')).toBeNull();

    await edit("full");
    expect(addable("full")).toEqual(["画像"]);
    expect($('[aria-label="fullのボタンの色 #b4533a"]')).not.toBeNull();
    expect($<HTMLInputElement>('[data-row="full"] [type="checkbox"]').checked).toBe(true);
  });

  it("外部ブラウザで開くは押すと有効になり、外しても欄は残る", async () => {
    await edit("blog");
    await click('[data-add-option="openInBrowser"]');
    expect(payload()[0].openInBrowser).toBe(true);
    expect(document.activeElement).toBe($('[data-row="blog"] [type="checkbox"]'));
    await click('[data-row="blog"] [type="checkbox"]');
    expect(payload()[0]).not.toHaveProperty("openInBrowser");
    expect(addable("blog")).toEqual(["画像", "色"]);
    expect(dirty()).toBe(false);
  });

  it("色をすべてのリンクに使い、リンク以外は変えない", async () => {
    await mountWith([link("a", { color: "#b4533a", textColor: "#ffffff" }), { kind: "heading", id: "h", text: "見出し" }, link("b", { color: "#0b2545" }), link("c")]);
    await edit("a");
    await act(async () => shareButton()!.click());
    expect(colors()).toEqual([["#b4533a", "#ffffff"], [undefined, undefined], ["#b4533a", "#ffffff"], ["#b4533a", "#ffffff"]]);
    // Nothing is left to change.
    expect(shareButton()).toBeUndefined();
    expect(document.activeElement).toBe($('[aria-label="aのボタンの色 #b4533a"]'));
  });

  it("標準の色もすべてのリンクに使え、リンクが 1 つなら出さない", async () => {
    await edit("blog");
    await click('[data-add-option="colors"]');
    expect(shareButton()).toBeUndefined();

    await mountWith([link("a"), link("b", { color: "#0b2545", textColor: "#ffffff" })]);
    await edit("a");
    await click('[data-add-option="colors"]');
    await act(async () => shareButton()!.click());
    expect(colors()).toEqual([[undefined, undefined], [undefined, undefined]]);
  });
});

describe("表示期間", () => {
  const link = (id: string, rest: object = {}) => ({ kind: "link", id, label: id, url: `https://example.com/${id}`, ...rest });
  const edit = (id: string) => click(`[data-row="${id}"] [data-edit]`);
  const chip = (id: string) => $(`[data-row="${id}"]`).textContent!.replace(id, "").replace(`https://example.com/${id}`, "").replace("▲▼", "");
  const input = (field: "showFrom" | "showUntil") => $<HTMLInputElement>(`[id="blocks.0.${field}"]`);
  const clear = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "表示期間を消す")!;
  async function mountWith(next: object[]) {
    unmount();
    blocks = next;
    await mount();
  }

  it("ボタンで入力欄を出し、入力は送信内容に入り、消すと元に戻る", async () => {
    await edit("blog");
    expect(document.querySelector('input[type="datetime-local"]')).toBeNull();
    await click("[data-add-schedule]");
    expect(document.activeElement).toBe(input("showFrom"));
    expect($('[aria-label="ブログの表示期間"]').textContent).toContain("日本標準時の時刻です");
    expect(dirty()).toBe(false);

    await type('[id="blocks.0.showFrom"]', "2027-01-10T20:00");
    await type('[id="blocks.0.showUntil"]', "2027-01-20T23:59");
    expect(payload()[0]).toMatchObject({ showFrom: "2027-01-10T20:00", showUntil: "2027-01-20T23:59" });
    expect(dirty()).toBe(true);

    await type('[id="blocks.0.showFrom"]', "");
    expect(payload()[0]).not.toHaveProperty("showFrom");

    await act(async () => clear().click());
    expect(payload()[0]).not.toHaveProperty("showUntil");
    expect(document.querySelector('input[type="datetime-local"]')).toBeNull();
    expect(document.activeElement).toBe($("[data-add-schedule]"));
    expect(dirty()).toBe(false);
  });

  it("期間があればはじめから開いていて、消すと未保存になる", async () => {
    await mountWith([link("a", { showUntil: "2027-01-20T23:59" })]);
    await edit("a");
    expect(input("showUntil").value).toBe("2027-01-20T23:59");
    expect(input("showFrom").value).toBe("");
    await act(async () => clear().click());
    expect(dirty()).toBe(true);
  });

  // happy-dom never reports a half typed date, so the input is told to.
  it("日付だけで時刻がない入力があるうちは、行を閉じず保存もしない", async () => {
    let saves = 0;
    unmount();
    const container = document.body.appendChild(document.createElement("div"));
    const Saving = createRoutesStub([
      {
        path: "/admin",
        Component: (props) => <AdminPage {...(props as any)} />,
        HydrateFallback: () => null,
        loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial, theme }),
        action: () => {
          saves++;
          return null;
        },
      },
    ]);
    root = createRoot(container);
    await act(async () => root.render(<Saving initialEntries={["/admin"]} />));
    await edit("blog");
    await click("[data-add-schedule]");
    await type('[id="blocks.0.showUntil"]', "2027-01-20T23:59");
    let badInput = true;
    Object.defineProperty(input("showFrom"), "validity", { get: () => ({ badInput }) });
    const submit = () => act(async () => $<HTMLFormElement>("form").requestSubmit());
    await submit();
    expect(saves).toBe(0);
    // Closing the row would drop the half typed date, and with it the reason not to save.
    await edit("blog");
    expect(input("showFrom")).not.toBeNull();
    badInput = false;
    await submit();
    expect(saves).toBe(1);
  });

  it.each([
    ["これから", { showFrom: "2027-01-10T20:00" }, "1/10 20:00 から"],
    ["終了日時のある表示中", { showFrom: "2026-12-01T00:00", showUntil: "2027-01-20T23:59" }, "1/20 23:59 まで"],
    ["年をまたぐ終了", { showUntil: "2028-03-05T09:05" }, "2028/3/5 09:05 まで"],
    ["終了", { showUntil: "2027-01-01T00:00" }, "終了"],
    ["終了日時のない表示中", { showFrom: "2026-12-01T00:00" }, ""],
  ])("閉じた行は%sを示し、プレビューには出し続ける", async (_, period, label) => {
    await mountWith([link("a", period)]);
    expect(chip("a")).toBe(label);
    expect(preview()).toEqual(["A a"]);
  });

  it("副題のない種類にも、外部で開くと並べても示す", async () => {
    await mountWith([
      { kind: "heading", id: "h", text: "見出し", showUntil: "2026-12-01T00:00" },
      link("a", { openInBrowser: true, showUntil: "2026-12-01T00:00" }),
    ]);
    expect($('[data-row="h"]').textContent).toContain("見出し終了");
    expect($('[data-row="a"]').textContent).toContain("終了外部で開くhttps://example.com/a");
  });
});
