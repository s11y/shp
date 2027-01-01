import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, Link } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FlashProvider, rejected, saved } from "@shp/ui/flash";
import AdminPage from "../../app/routes/admin._index";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let posted: FormData;
let result: ReturnType<typeof saved> | ReturnType<typeof rejected>;
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => (
      <FlashProvider>
        <AdminPage {...(props as any)} />
        <Link to="/admin/stats">アクセス</Link>
      </FlashProvider>
    ),
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial: { displayName: "Hana", bio: "", blocks: [], sns: [], removeAvatar: false }, theme: DEFAULT_THEME }),
    action: async ({ request }) => {
      posted = await request.formData();
      return result;
    },
  },
  { path: "/admin/stats", Component: () => <p>stats</p> },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const name = () => $<HTMLInputElement>("#displayName");
async function typeName(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(name(), value);
    name().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const openTab = () => $('[role="tab"][aria-selected="true"]').id;
const shownPanels = () => [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter((panel) => !panel.hidden).map((panel) => panel.id);

async function open(url: string) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={[url]} />));
}
beforeEach(() => open("/admin"));
const close = () => {
  act(() => root.unmount());
  document.body.innerHTML = "";
};
afterEach(close);

describe("編集画面のタブ", () => {
  it("内容から始まり、URL で指定するとデザインから始まる", async () => {
    expect([openTab(), shownPanels()]).toEqual(["tab-content", ["panel-content"]]);
    close();
    await open("/admin?tab=design");
    expect([openTab(), shownPanels()]).toEqual(["tab-design", ["panel-design"]]);
  });

  it("矢印キーで切り替わり、フォーカスも移る", async () => {
    $("#tab-content").focus();
    await act(async () => $("#tab-content").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect([openTab(), document.activeElement!.id]).toEqual(["tab-design", "tab-design"]);
  });

  it("タブを移っても入力が残り、1 回の保存で両方を送る", async () => {
    await typeName("New");
    await click("#tab-design");
    await click('input[name="themeKey"][value="pop"]');
    expect($("section[aria-label='プレビュー'] .sk-pop").textContent).toContain("New");
    await click("#tab-content");
    expect(name().value).toBe("New");

    result = saved();
    await click('button[type="submit"]');
    expect([JSON.parse(String(posted.get("payload"))).displayName, posted.get("themeKey")]).toEqual(["New", "pop"]);
  });

  it("保存できないと、エラーのあるタブを開く", async () => {
    await typeName("New");
    result = rejected({ background: ["画像が大きすぎます"] });
    await click('button[type="submit"]');
    expect(openTab()).toBe("tab-design");
    expect($("#tab-design").textContent).toContain("エラーあり");
    result = rejected({ displayName: ["長すぎます"] });
    await click('button[type="submit"]');
    expect(openTab()).toBe("tab-content");
  });

  it("両方にエラーがあれば、いまのタブに留まる", async () => {
    await typeName("New");
    await click("#tab-design");
    result = rejected({ displayName: ["長すぎます"], background: ["画像が大きすぎます"] });
    await click('button[type="submit"]');
    expect(openTab()).toBe("tab-design");
    expect($("#tab-content").textContent).toContain("エラーあり");
  });
});

describe("未保存のまま離れるとき", () => {
  it("再読み込みやタブを閉じるときは、ブラウザに確認を出させない", async () => {
    await typeName("New");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  });

  it("変更がなければ確認しない", async () => {
    await click('a[href="/admin/stats"]');
    expect(document.body.textContent).toBe("stats");
  });

  it("確認で断ると入力を残して留まり、認めると移る", async () => {
    const answer = (label: string) => act(async () => [...$("dialog[open]").querySelectorAll("button")].find((button) => button.textContent === label)!.click());
    await typeName("New");
    await click('a[href="/admin/stats"]');
    expect($("dialog[open]").textContent).toContain("未保存の変更があります");
    await answer("キャンセル");
    expect($("dialog[open]")).toBeNull();
    expect(name().value).toBe("New");
    await click('a[href="/admin/stats"]');
    await answer("移動する");
    expect(document.body.textContent).toBe("stats");
  });
});
