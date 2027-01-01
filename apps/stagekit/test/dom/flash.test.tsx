import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rejected, saved, SUCCESS_MS } from "@shp/ui/flash";
import AdminLayout from "../../app/routes/admin";
import AdminPage from "../../app/routes/admin._index";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let results: (ReturnType<typeof saved> | ReturnType<typeof rejected>)[];

// The real layout and editor; only the server side of the action is stubbed.
const layout = { studioName: "Studio", operator: { name: "Hana", email: "hana@example.com" } };
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: () => <AdminLayout {...({ loaderData: layout } as any)} />,
    children: [
      { path: "stats", Component: () => <p>stats</p> },
      {
        index: true,
        Component: (props) => <AdminPage {...(props as any)} />,
        HydrateFallback: () => null,
        loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial: { displayName: "", bio: "", blocks: [], sns: [], removeAvatar: false }, theme: DEFAULT_THEME }),
        action: () => results.shift()!,
      },
    ],
  },
]);

const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const click = async (selector: string) => {
  await act(async () => document.querySelector<HTMLElement>(selector)!.click());
  await tick();
};
const save = async () => {
  await click('input[name="themeKey"][value="pop"]');
  await click('main button[type="submit"]');
};
const toast = () => document.querySelector("[data-flash]");
const live = (role: "status" | "alert") => document.querySelector(`main > p[role="${role}"]`)!.textContent;

beforeEach(async () => {
  vi.useFakeTimers();
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Stub initialEntries={["/admin?tab=design"]} />));
  await tick();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("フラッシュの表示", () => {
  it("保存に成功すると読み上げ付きのトーストを出し、しばらくすると消える", async () => {
    results = [saved()];
    expect(toast()).toBeNull();
    await save();
    expect(toast()!.textContent).toContain("保存しました");
    expect(live("status")).toContain("保存しました");
    expect(document.body.textContent!.match(/保存しました/g)).toHaveLength(2); // the toast and its live region
    await tick(SUCCESS_MS);
    expect(toast()).toBeNull();
    expect(live("status")).toBe("");
  });

  it("エラーは閉じるまで残る", async () => {
    results = [rejected({ themeKey: ["テーマを選んでください"] })];
    await save();
    await tick(60_000);
    expect(live("alert")).toBe("入力内容を確認してください。");
    expect(document.body.textContent).toContain("テーマを選んでください");
    await click('button[aria-label="通知を閉じる"]');
    expect(toast()).toBeNull();
  });

  it("続けて保存すると、消えるまでの時間を数え直す", async () => {
    results = [saved(), saved()];
    await save();
    await tick(SUCCESS_MS - 500);
    await save();
    await tick(SUCCESS_MS - 500);
    expect(toast()).not.toBeNull();
  });

  it("別の画面へ移ると消える", async () => {
    results = [rejected({})];
    await save();
    await click('a[href="/admin/stats"]');
    await click("dialog[open] .ui-button-primary, dialog[open] .ui-button-destroy");
    expect(document.body.textContent).toContain("stats");
    expect(toast()).toBeNull();
  });
});

describe("デザインの未保存の表示", () => {
  it("変更すると出て保存でき、元に戻すと消えて保存できなくなる", async () => {
    const button = document.querySelector<HTMLButtonElement>('main button[type="submit"]')!;
    const hint = () => document.querySelector("main header")!.textContent!.includes("未保存の変更があります");
    expect([hint(), button.disabled]).toEqual([false, true]);
    await click('input[name="themeKey"]:not(:checked)');
    expect([hint(), button.disabled]).toEqual([true, false]);
    await click(`input[name="themeKey"][value="${DEFAULT_THEME.themeKey}"]`);
    expect([hint(), button.disabled]).toEqual([false, true]);
  });
});
