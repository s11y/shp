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
async function addOption(option: string) {
  await click('[data-add="options"]');
  await click(`[data-add-item="${option}"]`);
}
async function add(kind: string) {
  await click('[data-add="blocks"]');
  await click(`[data-add-item="${kind}"]`);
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
    expect(document.querySelector("[data-add-item]")).toBeNull();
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
    await click("dialog[open] .ui-button-destroy");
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
    expect(document.querySelectorAll("[data-add-item]")).toHaveLength(10);
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector("[data-add-item]")).toBeNull();
    expect(document.activeElement).toBe($('[data-add="blocks"]'));

    await click('[data-add="blocks"]');
    await act(async () => void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(document.querySelector("[data-add-item]")).toBeNull();
  });
});

describe("空のとき", () => {
  const card = (id: string) => $(`section[aria-labelledby="${id}"]`);
  const addButtons = (section: string) => document.querySelectorAll(`[data-add="${section}"]`);

  it("コンテンツは空の表示から種類を選んで追加でき、最後の 1 件を消すと空の表示に戻る", async () => {
    unmount();
    blocks = [];
    await mount();
    expect(card("h-blocks").textContent).toContain("コンテンツはまだありません");
    expect(addButtons("blocks")).toHaveLength(1);

    await add("heading");
    expect(card("h-blocks").textContent).not.toContain("コンテンツはまだありません");
    expect(document.activeElement!.id).toBe("blocks.0.text");
    expect(addButtons("blocks")).toHaveLength(1);

    await click('[aria-label="見出し 1を削除"]');
    await click("dialog[open] .ui-button-destroy");
    expect(card("h-blocks").textContent).toContain("コンテンツはまだありません");
    expect(document.activeElement).toBe($('[data-add="blocks"]'));
    expect(dirty()).toBe(false);
  });

  it("SNS は空の表示から追加でき、最後の 1 件を消すと空の表示に戻る", async () => {
    expect(card("h-sns").textContent).toContain("SNS アカウントはまだありません");
    expect(addButtons("sns")).toHaveLength(1);

    await click('[data-add="sns"]');
    expect(card("h-sns").textContent).not.toContain("SNS アカウントはまだありません");
    expect(document.activeElement!.id).toBe("sns.0.url");
    expect(addButtons("sns")).toHaveLength(1);

    await click('section[aria-labelledby="h-sns"] [title="削除"]');
    await click("dialog[open] .ui-button-destroy");
    expect(card("h-sns").textContent).toContain("SNS アカウントはまだありません");
    expect(document.activeElement).toBe($('[data-add="sns"]'));
    expect(dirty()).toBe(false);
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
    await addOption("colors");
  };

  it("ボタンの色と別に選べて、プレビューと送信内容にすぐ出て、初期状態に戻すと消える", async () => {
    await open();
    expect(defaultSwatch()).toBe("ブログの文字の色 #3b2f2a");
    await pick("ボタンの色", "#b4533a");
    // The default is what the page would pick to read on this button.
    expect(defaultSwatch()).toBe("ブログの文字の色 #ffffff");
    await pick("文字の色", "#111111");
    expect(payload()[0]).toMatchObject({ color: "#b4533a", textColor: "#111111" });
    expect(previewStyle()).toContain("--sk-link-text: #111111");

    await click('[aria-label="ブログの文字の色 初期状態に戻す"]');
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
  // Opens the menu, reads it and closes it.
  const addable = async (id: string) => {
    await click(`[data-row="${id}"] [data-add="options"]`);
    const labels = [...document.querySelectorAll(`[data-row="${id}"] [data-add-item]`)].map((b) => b.textContent);
    await click(`[data-row="${id}"] [data-add="options"]`);
    return labels;
  };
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
    expect(await addable("plain")).toEqual(["アイコン", "画像", "色", "画面下に固定", "外部ブラウザで開く", "表示期間"]);
    expect(document.querySelector('[data-row="plain"] :is([type="file"], [type="checkbox"], [aria-haspopup])')).toBeNull();

    await edit("full");
    expect(await addable("full")).toEqual(["アイコン", "画像", "画面下に固定", "表示期間"]);
    expect($('[aria-label="fullのボタンの色 #b4533a"]')).not.toBeNull();
    expect($<HTMLInputElement>('[data-row="full"] [type="checkbox"]').checked).toBe(true);
  });

  it("アイコンを選ぶと、プレビュー、送信内容、閉じた行に出て、なしに戻すと消える", async () => {
    const tile = (name: string) => `[role="group"][aria-label="ブログのアイコン"] [aria-label="${name}"]`;
    const previewIcon = () => document.querySelector("section[aria-label='プレビュー'] .sk-soft-link svg");
    const rowIcon = () => $('[data-row="blog"] [role="img"] svg').innerHTML;
    const linkIcon = rowIcon();
    await edit("blog");
    await addOption("icon");
    expect(document.activeElement).toBe($(tile("なし")));
    expect(previewIcon()).toBeNull();

    await click(tile("Instagram"));
    expect(payload()[0].icon).toBe("instagram");
    expect(previewIcon()!.innerHTML).toBe($(`${tile("Instagram")} svg`).innerHTML);
    expect($(tile("Instagram")).getAttribute("aria-pressed")).toBe("true");
    await edit("blog");
    expect(rowIcon()).toBe(previewIcon()!.innerHTML);

    await edit("blog");
    await click(tile("なし"));
    expect(payload()[0]).not.toHaveProperty("icon");
    expect(previewIcon()).toBeNull();
    await edit("blog");
    expect(rowIcon()).toBe(linkIcon);
  });

  it("外部ブラウザで開くは押すと有効になり、外しても欄は残る", async () => {
    await edit("blog");
    await addOption("openInBrowser");
    expect(payload()[0].openInBrowser).toBe(true);
    expect(document.activeElement).toBe($('[data-row="blog"] [type="checkbox"]'));
    await click('[data-row="blog"] [type="checkbox"]');
    expect(payload()[0]).not.toHaveProperty("openInBrowser");
    expect(await addable("blog")).toEqual(["アイコン", "画像", "色", "画面下に固定", "表示期間"]);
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
    await addOption("colors");
    expect(shareButton()).toBeUndefined();

    await mountWith([link("a"), link("b", { color: "#0b2545", textColor: "#ffffff" })]);
    await edit("a");
    await addOption("colors");
    await act(async () => shareButton()!.click());
    expect(colors()).toEqual([[undefined, undefined], [undefined, undefined]]);
  });
});

describe("予約の動線", () => {
  const bar = () => $("section[aria-label='プレビュー'] nav.sk-pinned");

  it("画面下に固定は押すとプレビューの下に出て、外すと消える", async () => {
    await click('[data-row="blog"] [data-edit]');
    await addOption("pinned");
    expect(bar().textContent).toBe("ブログ");
    expect(payload()[0].pinned).toBe(true);
    await click('[name="blocks.0.pinned"]');
    expect(bar()).toBeNull();
    expect(payload()[0]).not.toHaveProperty("pinned");
  });

  it("電話番号を入れると電話のリンクになり、外部ブラウザで開くは選べない", async () => {
    await click('[data-row="blog"] [data-edit]');
    await click('[data-add="options"]');
    expect($('[data-add-item="openInBrowser"]')).not.toBeNull();
    await type('[name="blocks.0.url"]', "03-1234-5678");
    expect($("section[aria-label='プレビュー'] .sk-soft-blocks a").getAttribute("href")).toBe("tel:0312345678");
    expect($('[data-add-item="openInBrowser"]')).toBeNull();
  });

  it.each([["使える", false], ["拒まれる", true]])("コピーボタンは、クリップボードが%sときも本文だけをコピーする", async (_, refused) => {
    const copied: string[] = [];
    const clipboard = { writeText: async (text: string) => (refused ? Promise.reject(new Error("denied")) : void copied.push(text)) };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
    document.execCommand = () => Boolean(copied.push(String(getSelection())));
    await add("text");
    await type('[name="blocks.1.text"]', "① お名前：\n② ご希望日時：");
    await click('[name="blocks.1.copyable"]');
    await click("section[aria-label='プレビュー'] .sk-copyable button");
    expect(copied).toEqual(["① お名前：\n② ご希望日時："]);
    expect($("section[aria-label='プレビュー'] .sk-copyable button").textContent).toBe("コピーしました");
  });
});

describe("表示期間", () => {
  const link = (id: string, rest: object = {}) => ({ kind: "link", id, label: id, url: `https://example.com/${id}`, ...rest });
  const edit = (id: string) => click(`[data-row="${id}"] [data-edit]`);
  const chip = (id: string) => $(`[data-row="${id}"]`).textContent!.replace(id, "").replace(`https://example.com/${id}`, "").replace("▲▼", "");
  const control = (field: "showFrom" | "showUntil") => $<HTMLButtonElement>(`[id="blocks.0.${field}"]`);
  const panel = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const day = (label: string) => $<HTMLButtonElement>(`[role="dialog"] [aria-label^="${label}("]`);
  const month = () => panel()!.querySelector("strong")!.textContent;
  // Typed as an input: the Worker's types clash with HTMLSelectElement.
  const time = (unit: "時" | "分") => $<HTMLInputElement>(`[role="dialog"] [aria-label="${unit}"]`);
  const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
  const clear = () => button("表示期間を消す");
  const press = (key: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  const turn = (to: "前の月" | "次の月") => click(`[role="dialog"] [aria-label="${to}"]`);
  const pickDay = (label: string) => act(async () => day(label).click());
  async function pickTime(unit: "時" | "分", value: string) {
    await act(async () => {
      time(unit).value = value;
      time(unit).dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  async function mountWith(next: object[]) {
    unmount();
    blocks = next;
    await mount();
  }

  it("ボタンで入力欄を出し、日と時刻を選ぶと送信内容に入り、消すと元に戻る", async () => {
    await edit("blog");
    expect(control("showFrom")).toBeNull();
    await addOption("schedule");
    expect(document.activeElement).toBe(control("showFrom"));
    expect(control("showFrom").textContent).toBe("指定なし");
    expect($('[aria-label="ブログの表示期間"]').textContent).toContain("日本標準時の時刻です");
    expect(dirty()).toBe(false);

    await act(async () => control("showFrom").click());
    expect(month()).toBe("2027年1月");
    // Today.
    expect(document.activeElement).toBe(day("1/1"));
    expect(day("1/1").getAttribute("aria-current")).toBe("date");
    expect(time("時").disabled).toBe(true);
    expect(button("指定なしにする")).toBeUndefined();

    await pickDay("1/10");
    expect(payload()[0].showFrom).toBe("2027-01-10T00:00");
    await pickTime("時", "20");
    await pickTime("分", "07");
    expect(payload()[0].showFrom).toBe("2027-01-10T20:07");
    expect(control("showFrom").textContent).toBe("2027/1/10（日）20:07");
    // Another day keeps the time.
    await pickDay("1/11");
    expect(payload()[0].showFrom).toBe("2027-01-11T20:07");
    expect(dirty()).toBe(true);
    await act(async () => button("完了").click());
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(control("showFrom"));

    await act(async () => control("showUntil").click());
    await pickDay("1/20");
    expect(payload()[0].showUntil).toBe("2027-01-20T23:59");
    await act(async () => button("指定なしにする").click());
    expect(payload()[0]).not.toHaveProperty("showUntil");
    expect(control("showUntil").textContent).toBe("指定なし");
    expect(document.activeElement).toBe(day("1/20"));
    expect(time("分").disabled).toBe(true);

    await act(async () => clear().click());
    expect(payload()[0]).not.toHaveProperty("showFrom");
    expect(control("showFrom")).toBeNull();
    expect(document.activeElement).toBe($('[data-add="options"]'));
    expect(dirty()).toBe(false);
  });

  it("期間があればはじめから開いていて、消すと未保存になる", async () => {
    await mountWith([link("a", { showUntil: "2027-01-20T23:59" })]);
    await edit("a");
    expect(control("showUntil").textContent).toBe("2027/1/20（水）23:59");
    expect(control("showFrom").textContent).toBe("指定なし");
    await act(async () => clear().click());
    expect(dirty()).toBe(true);
  });

  it("選んでいる日の月を開き、Escape と外側の操作で閉じる", async () => {
    await mountWith([link("a", { showFrom: "2027-03-05T09:05" })]);
    await edit("a");
    await act(async () => control("showFrom").click());
    expect(month()).toBe("2027年3月");
    expect(document.activeElement).toBe(day("3/5"));
    expect(day("3/5").getAttribute("aria-pressed")).toBe("true");
    expect([time("時").value, time("分").value]).toEqual(["09", "05"]);
    await press("Escape");
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(control("showFrom"));

    await act(async () => control("showFrom").click());
    // The click outside still does what it was aimed at.
    await act(async () => {
      $('[id="blocks.0.label"]').dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      control("showUntil").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      control("showUntil").click();
    });
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(panel()!.getAttribute("aria-label")).toBe("表示終了を選ぶ");
  });

  it("表示終了は表示開始より前の日を選べず、矢印キーもそこで止まる", async () => {
    await mountWith([link("a", { showFrom: "2027-01-10T20:00" })]);
    await edit("a");
    await act(async () => control("showUntil").click());
    expect(document.activeElement).toBe(day("1/10"));
    expect(day("1/9").disabled).toBe(true);
    expect(day("1/10").disabled).toBe(false);
    expect($<HTMLButtonElement>('[role="dialog"] [aria-label="前の月"]').disabled).toBe(true);
    await press("ArrowLeft");
    expect(document.activeElement).toBe(day("1/10"));
    await press("ArrowUp");
    expect(document.activeElement).toBe(day("1/10"));
    await press("ArrowDown");
    expect(document.activeElement).toBe(day("1/17"));
  });

  it("矢印キーは月をまたいで日と週を移り、Tab で止まる日は 1 つ", async () => {
    await mountWith([link("a", { showFrom: "2027-01-31T00:00" })]);
    await edit("a");
    await act(async () => control("showFrom").click());
    await press("ArrowRight");
    expect(month()).toBe("2027年2月");
    expect(document.activeElement).toBe(day("2/1"));
    await press("ArrowUp");
    expect(month()).toBe("2027年1月");
    expect(document.activeElement).toBe(day("1/25"));
    await press("ArrowDown");
    expect(document.activeElement).toBe(day("2/1"));
    expect(panel()!.querySelectorAll('[data-day][tabindex="0"]')).toHaveLength(1);
    // Looking around picks nothing.
    expect(payload()[0].showFrom).toBe("2027-01-31T00:00");
  });

  it("うるう年の 2 月と、12 月から 1 月への移動", async () => {
    await mountWith([link("a", { showFrom: "2027-12-31T10:00" })]);
    await edit("a");
    await act(async () => control("showFrom").click());
    await turn("次の月");
    expect(month()).toBe("2028年1月");
    await turn("次の月");
    expect(month()).toBe("2028年2月");
    expect(panel()!.querySelectorAll("[data-day]")).toHaveLength(29);
    await pickDay("2/29");
    expect(control("showFrom").textContent).toBe("2028/2/29（火）10:00");
    await turn("前の月");
    await turn("前の月");
    expect(month()).toBe("2027年12月");
    day("12/31").focus();
    await press("ArrowRight");
    expect(month()).toBe("2028年1月");
    expect(document.activeElement).toBe(day("1/1"));
    await press("ArrowLeft");
    expect(month()).toBe("2027年12月");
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
