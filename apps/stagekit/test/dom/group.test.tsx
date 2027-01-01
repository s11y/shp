import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FlashProvider, rejected, saved } from "@shp/ui/flash";
import AdminPage from "../../app/routes/admin._index";
import { DEFAULT_THEME } from "../../src/domain/theme";
import { withoutEntry } from "../../src/domain/section";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const link = (id: string, more: object = {}) => ({ kind: "link", id, label: id.toUpperCase(), url: `https://example.com/${id}`, ...more });
let root: Root;
let blocks: any[];
let sent: any;
let errors: Record<string, string[]> | null;
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <FlashProvider><AdminPage {...(props as any)} /></FlashProvider>,
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial: { displayName: "Hana", bio: "", blocks, sns: [], removeAvatar: false }, theme: DEFAULT_THEME }),
    action: async ({ request }) => {
      const form = await request.formData();
      if (form.has("remove")) {
        blocks = (withoutEntry([{ type: "blocks", blocks }], JSON.parse(String(form.get("remove")))) as any)[0].blocks;
        return saved();
      }
      const payload = JSON.parse(String(form.get("payload")));
      sent = payload.blocks;
      if (errors) return { ...rejected(errors), values: payload };
      blocks = payload.blocks;
      return saved();
    },
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const row = (id: string, inner: string) => `[data-row="${id}"] ${inner}`;
// The rows in order. A link inside a group is marked.
const rows = () => [...document.querySelectorAll("[data-row]")].map((el) => `${el.parentElement!.closest("li") ? "-" : ""}${el.getAttribute("data-row")}`);
const focused = () => document.activeElement!.closest("[data-row]")?.getAttribute("data-row");
const move = (id: string, dir: "up" | "down") => click(row(id, `[data-move="${dir}"]`));
const menu = async (id: string, item: string) => {
  await click(row(id, "[data-edit]"));
  await click(row(id, '[data-add="options"]'));
  await click(`[data-add-item="${item}"]`);
};

beforeEach(async () => {
  errors = null;
  blocks = [link("a"), { kind: "heading", id: "h", text: "H" }, { kind: "group", id: "g", title: "ショップ", layout: "list", links: [link("b"), link("c")] }, link("d")];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={["/admin"]} />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("グループの編集", () => {
  it("▲▼でリンクがグループに入り、端から出る。フォーカスは動かしたリンクに残る", async () => {
    expect(rows()).toEqual(["a", "h", "g", "-b", "-c", "d"]);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      await move("d", "up");
      expect(focused()).toBe("d");
      seen.push(rows().join(" "));
    }
    expect(seen).toEqual(["a h g -b -c -d", "a h g -b -d -c", "a h g -d -b -c", "a h d g -b -c"]);
    await move("d", "down");
    expect(rows()).toEqual(["a", "h", "g", "-d", "-b", "-c"]);
  });

  it("リンク以外は、グループに入らずに越える", async () => {
    await move("h", "down");
    expect(rows()).toEqual(["a", "g", "-b", "-c", "h", "d"]);
  });

  it("メニューで、離れたグループに入れて、出せる", async () => {
    await menu("a", "into-g");
    expect(rows()).toEqual(["h", "g", "-b", "-c", "-a", "d"]);
    expect(focused()).toBe("a");
    await menu("a", "out");
    expect(rows()).toEqual(["h", "g", "-b", "-c", "a", "d"]);
  });

  it("グループにリンクを追加して、そのまま入力できる", async () => {
    await click('[data-add-link="g"]');
    const added = focused()!;
    expect(rows()).toEqual(["a", "h", "g", "-b", "-c", `-${added}`, "d"]);
    await click('button[type="submit"]');
    expect(sent[2].links.map(({ id }: any) => id)).toEqual(["b", "c", added]);
  });

  it("グループを削除すると、リンクは一覧に戻り、未保存の変更は残らない", async () => {
    await click(row("g", "[data-edit]"));
    await click(row("g", ".ui-button-danger"));
    expect($("dialog[open]").textContent).toContain("中のリンクは消えずに、一覧に戻ります。");
    await click("dialog[open] .ui-button-destroy");
    expect(rows()).toEqual(["a", "h", "b", "c", "d"]);
    expect(focused()).toBe("b");
    expect($<HTMLButtonElement>('header button[type="submit"]').disabled).toBe(true);
  });

  it("保存済みの最後のリンクを消すと、グループも一緒に消え、未保存の変更は残らない", async () => {
    for (const id of ["b", "c"]) {
      await click(row(id, "[data-edit]"));
      await click(row(id, ".ui-button-danger"));
      await click("dialog[open] .ui-button-destroy");
    }
    expect(rows()).toEqual(["a", "h", "d"]);
    expect($<HTMLButtonElement>('header button[type="submit"]').disabled).toBe(true);
  });

  it("入力前のリンクを固定しても、プレビューに空のボタンは出ない", async () => {
    await click('[data-add-link="g"]');
    const added = focused()!;
    await click(row(added, '[data-add="options"]'));
    await click('[data-add-item="pinned"]');
    expect(document.querySelectorAll('a[href=""]')).toHaveLength(0);
    expect(document.querySelectorAll(".sk-pinned")).toHaveLength(0);
  });

  it("中のリンクのエラーは、そのリンクの行だけを開く", async () => {
    errors = { "blocks.2.links.1.url": ["だめな URL"] };
    await move("d", "up");
    await click('button[type="submit"]');
    expect($(row("c", '[id="blocks.2.links.1.url-error"]')).textContent).toContain("だめな URL");
    expect($(row("g", "[data-edit]")).getAttribute("aria-expanded")).toBe("false");
    expect($(row("b", "[data-edit]")).getAttribute("aria-expanded")).toBe("false");
  });
});
