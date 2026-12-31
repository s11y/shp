import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import AdminPage from "../../app/routes/admin._index";
import { MAX_FAQ_ITEMS } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let items: { id: string; question: string; answer: string }[];

const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <AdminPage {...(props as any)} />,
    HydrateFallback: () => null,
    loader: () => ({
      clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" },
      avatarKey: null,
      images: {},
      initial: { displayName: "Hana", bio: "", blocks: [{ kind: "faq", id: "f", items }], sns: [], removeAvatar: false },
      theme: DEFAULT_THEME,
    }),
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const label = (name: string) => `[aria-label="${name}"]`;
const ids = () => JSON.parse($<HTMLInputElement>('input[name="payload"]').value).blocks[0].items.map((item: { id: string }) => item.id);
const preview = () => [...document.querySelectorAll("section[aria-label='プレビュー'] summary")].map((el) => el.textContent);

async function type(selector: string, value: string) {
  const field = $<HTMLInputElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!;
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function open() {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={["/admin"]} />));
  await click('[data-row="f"] [data-edit]');
}

beforeEach(async () => {
  items = [
    { id: "a", question: "送料は？", answer: "無料です" },
    { id: "b", question: "返品は？", answer: "7 日以内" },
  ];
  await open();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("よくある質問の編集", () => {
  it("質問を足すと、その入力欄に移り、入力がプレビューに出る", async () => {
    await click('[data-add="faq"]');
    expect(document.activeElement!.id).toBe("blocks.0.items.2.question");
    // Nothing typed yet, so no empty box.
    expect(preview()).toEqual(["送料は？", "返品は？"]);
    await type('[id="blocks.0.items.2.question"]', "予約は？");
    expect(preview()).toEqual(["送料は？", "返品は？", "予約は？"]);
  });

  it("並べ替えると送る順とプレビューが変わり、フォーカスが動かした質問に残る", async () => {
    await click(label("質問 1を下へ"));
    expect(ids()).toEqual(["b", "a"]);
    expect(preview()).toEqual(["返品は？", "送料は？"]);
    // It is last now, so only its up button is left to focus.
    expect(document.activeElement!.getAttribute("aria-label")).toBe("質問 2を上へ");
  });

  it("質問を消すと隣の質問に、最後の 1 問なら追加ボタンにフォーカスが移る", async () => {
    await click(label("質問 1を削除"));
    expect(ids()).toEqual(["b"]);
    expect(document.activeElement!.id).toBe("blocks.0.items.0.question");
    await click(label("質問 1を削除"));
    expect(ids()).toEqual([]);
    expect(document.activeElement!.getAttribute("data-add")).toBe("faq");
    // An open row without a question has no input to start with.
    await click('[data-row="f"] [data-edit]');
    await click('[data-row="f"] [data-edit]');
    expect(document.activeElement!.getAttribute("data-add")).toBe("faq");
  });

  it("上限まで足すと追加ボタンが消える", async () => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    items = Array.from({ length: MAX_FAQ_ITEMS - 1 }, (_, i) => ({ id: `${i}`, question: "q", answer: "a" }));
    await open();
    await click('[data-add="faq"]');
    expect(ids()).toHaveLength(MAX_FAQ_ITEMS);
    expect(document.querySelector('[data-add="faq"]')).toBeNull();
  });
});
