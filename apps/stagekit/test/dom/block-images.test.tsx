import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saved } from "@shp/ui/flash";
import AdminPage from "../../app/routes/admin._index";
import Index from "../../app/routes/_index";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;

const KEY = "blocks/00000000-0000-0000-0000-000000000000.png";
const initial = {
  displayName: "Hana",
  bio: "",
  textColor: undefined,
  blocks: [
    { kind: "link", id: "blog", label: "ブログ", url: "https://example.com/blog" },
    { kind: "link", id: "shop", label: "ショップ", url: "https://example.com/shop", image: { layout: "card" } },
  ],
  sns: [],
  removeAvatar: false,
};
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <AdminPage {...(props as any)} />,
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: { shop: { key: KEY, layout: "card" } }, initial, theme: DEFAULT_THEME }),
    action: () => saved(),
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const row = (id: string) => `[data-row="${id}"]`;
const dirty = () => $("header").textContent!.includes("未保存の変更があります");
const payloadImage = (id: string) =>
  (JSON.parse($<HTMLInputElement>('input[name="payload"]').value).blocks as { id: string; image?: unknown }[]).find((b) => b.id === id)!.image;
const previewImage = (id: string) => document.querySelector(`section[aria-label='プレビュー'] [data-stat="link:${id}"] img`);
const uploads = () => [...document.querySelectorAll<HTMLInputElement>("input[type=file][hidden]")].map((i) => `${i.name} ${i.files![0]!.name}`);
const layout = (value: string) => `${row("blog")} input[type=radio][value="${value}"], ${row("shop")} input[type=radio][value="${value}"]`;

// What the file chooser does: the input gets the file and reports a change.
async function choose(id: string, name: string) {
  const input = $<HTMLInputElement>(`${row(id)} input[type=file]`);
  const transfer = new DataTransfer();
  transfer.items.add(new File(["x"], name, { type: "image/png" }));
  await act(async () => {
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const revoke = vi.spyOn(URL, "revokeObjectURL");

beforeEach(async () => {
  revoke.mockClear();
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Stub initialEntries={["/admin"]} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("画像付きボタンの編集", () => {
  it("画像を選ぶと行とプレビューに出て、閉じてもそのブロックの欄で送る", async () => {
    await click(`${row("blog")} [data-edit]`);
    await click(`${row("blog")} [data-add="options"]`);
    await click(`${row("blog")} [data-add-item="image"]`);
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
    await choose("blog", "photo.png");

    const url = previewImage("blog")!.getAttribute("src")!;
    expect(url).toMatch(/^blob:/);
    expect(payloadImage("blog")).toEqual({ layout: "thumb" });
    expect(uploads()).toEqual(["blockImage.blog photo.png"]);
    expect(dirty()).toBe(true);

    await click(layout("card"));
    expect(payloadImage("blog")).toEqual({ layout: "card" });
    expect(previewImage("blog")!.getAttribute("width")).toBe("640");

    await click(`${row("blog")} [data-edit]`);
    expect($(`${row("blog")} img`).getAttribute("src")).toBe(url);
    expect(uploads()).toEqual(["blockImage.blog photo.png"]);
  });

  it("選び直すと前の URL を解放し、削除すると画像なしに戻る", async () => {
    await click(`${row("blog")} [data-edit]`);
    await click(`${row("blog")} [data-add="options"]`);
    await click(`${row("blog")} [data-add-item="image"]`);
    await choose("blog", "first.png");
    const first = previewImage("blog")!.getAttribute("src");
    await choose("blog", "second.png");
    expect(revoke).toHaveBeenCalledWith(first);
    expect(uploads()).toEqual(["blockImage.blog second.png"]);

    await click('[aria-label="ブログの画像を削除"]');
    expect(uploads()).toEqual([]);
    expect(payloadImage("blog")).toBeUndefined();
    expect(previewImage("blog")).toBeNull();
    expect(dirty()).toBe(false);
  });

  it("保存済みの画像は、削除して元に戻せ、差し替えを取り消すと保存済みに戻る", async () => {
    await click(`${row("shop")} [data-edit]`);
    expect(previewImage("shop")!.getAttribute("src")).toBe(`/media/${KEY}`);

    await click('[aria-label="ショップの画像を削除"]');
    expect(payloadImage("shop")).toBeUndefined();
    expect(previewImage("shop")).toBeNull();
    expect(dirty()).toBe(true);
    // Closing the row keeps the way back.
    await click(`${row("shop")} [data-edit]`);
    await click(`${row("shop")} [data-edit]`);
    await click('[aria-label="ショップの画像を元に戻す"]');
    expect(payloadImage("shop")).toEqual({ layout: "card" });
    expect(dirty()).toBe(false);

    await choose("shop", "new.png");
    expect(previewImage("shop")!.getAttribute("src")).toMatch(/^blob:/);
    expect(dirty()).toBe(true);
    await click('[aria-label="ショップの画像を削除"]');
    expect(previewImage("shop")!.getAttribute("src")).toBe(`/media/${KEY}`);
    expect(dirty()).toBe(false);
  });

  it("ブロックを削除すると、選んだ画像も送らない", async () => {
    await click(`${row("blog")} [data-edit]`);
    await click(`${row("blog")} [data-add="options"]`);
    await click(`${row("blog")} [data-add-item="image"]`);
    await choose("blog", "photo.png");
    await click('[aria-label="ブログを削除"]');
    await click("dialog[open] .ui-button-destroy");
    expect(uploads()).toEqual([]);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("画面を離れると URL を解放する", async () => {
    await click(`${row("blog")} [data-edit]`);
    await click(`${row("blog")} [data-add="options"]`);
    await click(`${row("blog")} [data-add-item="image"]`);
    await choose("blog", "photo.png");
    const url = previewImage("blog")!.getAttribute("src");
    act(() => root.unmount());
    expect(revoke).toHaveBeenCalledWith(url);
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });
});

describe("画像付きボタンのクリック", () => {
  it("画像の上のクリックもそのリンクのクリックとして送る", async () => {
    const sendBeacon = vi.fn<(url: string, body: string) => boolean>(() => true);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { sendBeacon }));
    act(() => root.unmount());
    document.body.innerHTML = "";
    root = createRoot(document.body.appendChild(document.createElement("div")));
    const sections = [{ type: "blocks", blocks: [{ kind: "link", id: "shop", label: "ショップ", url: "https://example.com/shop", image: { key: KEY, layout: "card" } }] }];
    await act(async () => root.render(<Index {...({ loaderData: { sections, theme: DEFAULT_THEME } } as any)} />));
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    event.preventDefault();
    $('a[data-stat="link:shop"] img').dispatchEvent(event);
    expect(sendBeacon.mock.calls).toEqual([["/api/click", "link:shop"]]);
    vi.unstubAllGlobals();
  });
});
