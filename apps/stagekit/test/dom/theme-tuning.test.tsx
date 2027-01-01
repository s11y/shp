import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import AdminPage from "../../app/routes/admin._index";
import { FlashProvider } from "@shp/ui/flash";
import { DEFAULT_THEME, type ThemeChoice } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let theme: ThemeChoice;
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => (
      <FlashProvider>
        <AdminPage {...(props as any)} />
      </FlashProvider>
    ),
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial: { displayName: "", bio: "", blocks: [], sns: [], removeAvatar: false }, theme }),
    action: () => ({ ok: false, errors: { background: ["画像が大きすぎます"] } }),
  },
]);

const row = (title: string) => [...document.querySelectorAll("details")].find((d) => d.querySelector("summary")!.textContent!.startsWith(title))!;
const summary = (title: string) => row(title).querySelector("summary")!.textContent;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const radio = (name: string, value: string) => document.querySelector(`input[name="${name}"][value="${value}"]`)!;
const resetButton = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "初期設定に戻す");

const open = async (saved: ThemeChoice) => {
  theme = saved;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={["/admin?tab=design"]} />));
};

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("テーマの細かい設定", () => {
  it("はじめは畳まれ、いまの値だけを示す", async () => {
    await open(DEFAULT_THEME);
    expect(["フォント", "ボタン", "背景画像"].map((title) => row(title).open)).toEqual([false, false, false]);
    expect(summary("フォント")).toBe("フォントテーマの標準");
    expect(summary("ボタン")).toBe("ボタンテーマの標準");
    expect(summary("背景画像")).toBe("背景画像なし");
    expect(resetButton()).toBeUndefined();
  });

  it("選んだ値を行に示し、まとめて初期設定に戻せる", async () => {
    await open(DEFAULT_THEME);
    await click(radio("font", "klee-one"));
    await click(radio("buttonShape", "square"));
    await click(radio("buttonFill", "outline"));
    expect(summary("フォント")).toBe("フォント手書き");
    expect(summary("ボタン")).toBe("ボタン四角・枠線だけ");

    await click(resetButton()!);
    expect(summary("フォント")).toBe("フォントテーマの標準");
    expect(summary("ボタン")).toBe("ボタンテーマの標準");
    const sent = new FormData(document.querySelector("form")!);
    expect(["font", "buttonShape", "buttonFill"].map((name) => sent.get(name))).toEqual(["", "", ""]);
  });

  it("保存済みの背景画像も初期設定に戻す。テーマは変えない", async () => {
    const key = "backgrounds/00000000-0000-0000-0000-000000000000.png";
    await open({ themeKey: "pop", settings: { background: { key, dim: 30 } } });
    expect(summary("背景画像")).toBe("背景画像あり");

    await click(resetButton()!);
    expect(summary("背景画像")).toBe("背景画像なし");
    expect(resetButton()).toBeUndefined();
    const sent = new FormData(document.querySelector("form")!);
    expect([sent.get("themeKey"), sent.get("removeBackground")]).toEqual(["pop", "1"]);
  });

  it("エラーのある設定は開いて示す", async () => {
    await open(DEFAULT_THEME);
    await click(radio("themeKey", "pop"));
    await click(document.querySelector('button[type="submit"]')!);
    expect(row("背景画像").open).toBe(true);
    expect(row("背景画像").textContent).toContain("画像が大きすぎます");
    expect(row("フォント").open).toBe(false);
  });
});
