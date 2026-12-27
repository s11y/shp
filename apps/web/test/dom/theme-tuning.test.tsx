import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import AdminTheme from "../../app/routes/admin.theme";
import { FlashProvider } from "../../app/admin/flash";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
const Stub = createRoutesStub([
  {
    path: "/admin/theme",
    Component: (props) => (
      <FlashProvider>
        <AdminTheme {...(props as any)} />
      </FlashProvider>
    ),
    HydrateFallback: () => null,
    loader: () => ({ sections: [], theme: DEFAULT_THEME }),
    action: () => ({ ok: false, errors: { background: ["画像が大きすぎます"] } }),
  },
]);

const row = (title: string) => [...document.querySelectorAll("details")].find((d) => d.querySelector("summary")!.textContent!.startsWith(title))!;
const summary = (title: string) => row(title).querySelector("summary")!.textContent;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const radio = (name: string, value: string) => document.querySelector(`input[name="${name}"][value="${value}"]`)!;
const resetButton = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "フォントとボタンを標準に戻す");

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={["/admin/theme"]} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("テーマの細かい設定", () => {
  it("はじめは畳まれ、いまの値だけを示す", () => {
    expect(["フォント", "ボタン", "背景画像"].map((title) => row(title).open)).toEqual([false, false, false]);
    expect(summary("フォント")).toBe("フォントテーマの標準");
    expect(summary("ボタン")).toBe("ボタンテーマの標準");
    expect(summary("背景画像")).toBe("背景画像なし");
    expect(resetButton()).toBeUndefined();
  });

  it("選んだ値を行に示し、まとめて標準に戻せる", async () => {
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

  it("エラーのある設定は開いて示す", async () => {
    await click(document.querySelector('button[type="submit"]')!);
    expect(row("背景画像").open).toBe(true);
    expect(row("背景画像").textContent).toContain("画像が大きすぎます");
    expect(row("フォント").open).toBe(false);
  });
});
