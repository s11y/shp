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

const key = (n: number) => `blocks/00000000-0000-0000-0000-00000000000${n}.png`;
const initial = {
  displayName: "Hana",
  bio: "",
  textColor: undefined,
  blocks: [{ kind: "slides", id: "g", slides: [{ id: "a" }, { id: "b", url: "https://example.com/b" }] }],
  sns: [],
  removeAvatar: false,
};
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <AdminPage {...(props as any)} />,
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: { a: { key: key(1) }, b: { key: key(2) } }, initial, theme: DEFAULT_THEME }),
    action: () => saved(),
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const row = '[data-row="g"]';
const dirty = () => $("header").textContent!.includes("未保存の変更があります");
type Draft = { id: string; slides: { id: string; url?: string; openInBrowser?: boolean }[] };
const payload = () => JSON.parse($<HTMLInputElement>('input[name="payload"]').value).blocks as Draft[];
const slideIds = () => payload()[0]!.slides.map((s) => s.id);
const preview = () => [...document.querySelectorAll("section[aria-label='プレビュー'] .sk-slides img")].map((img) => img.getAttribute("src")!);
const uploads = () => [...document.querySelectorAll<HTMLInputElement>("input[type=file][hidden]")].map((i) => [i.name, i.files![0]!.name]);
const file = (name: string, type = "image/png") => new File(["x"], name, { type });
const transferOf = (files: File[]) => {
  const transfer = new DataTransfer();
  for (const f of files) transfer.items.add(f);
  return transfer;
};

// What the file chooser does: the input gets the files and reports a change.
async function choose(selector: string, files: File[]) {
  const input = $<HTMLInputElement>(selector);
  await act(async () => {
    Object.defineProperty(input, "files", { configurable: true, value: transferOf(files).files });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function drop(selector: string, files: File[]) {
  await act(async () => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transferOf(files) });
    $(selector).dispatchEvent(event);
  });
}
async function type(selector: string, value: string) {
  const field = $<HTMLInputElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!;
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const tileInput = "input[type=file][multiple]";
const tile = '[aria-label="スライドの画像を追加"]';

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

describe("画像スライドの編集", () => {
  it("閉じた行は先頭の画像と枚数を出す", () => {
    expect($(`${row} img`).getAttribute("src")).toBe(`/media/${key(1)}`);
    expect($(row).textContent).toContain("2 枚");
    expect(dirty()).toBe(false);
  });

  it("追加メニューから作り、まとめて選んだ画像とドロップした画像がスライドになってプレビューに出る", async () => {
    await click('[data-add="blocks"]');
    await click('[data-add-item="slides"]');
    const added = () => payload()[1]!;
    const newRow = `[data-row="${added().id}"]`;
    expect(document.activeElement).toBe($(`${newRow} ${tile}`));

    await choose(`${newRow} ${tileInput}`, [file("1.png"), file("2.png")]);
    await drop(`${newRow} ${tile}`, [file("3.png"), file("note.pdf", "application/pdf")]);

    const ids = added().slides.map((s) => s.id);
    expect(ids).toHaveLength(3);
    expect(uploads()).toEqual(ids.map((id, i) => [`blockImage.${id}`, `${i + 1}.png`]));
    expect(preview().slice(2)).toHaveLength(3);
    for (const src of preview().slice(2)) expect(src).toMatch(/^blob:/);
    expect(dirty()).toBe(true);
  });

  it("10 枚を超える分は受け取らず、追加のタイルを隠す", async () => {
    await click(`${row} [data-edit]`);
    await choose(tileInput, Array.from({ length: 12 }, (_, i) => file(`${i}.png`)));
    expect(slideIds()).toHaveLength(10);
    expect(uploads()).toHaveLength(8);
    expect(document.querySelector(tile)).toBeNull();
  });

  it("左右のボタンで並べ替えると、送信内容とプレビューの順が変わり、戻すと未保存の表示が消える", async () => {
    await click(`${row} [data-edit]`);
    await click('[aria-label="スライド 1を右へ"]');
    expect(slideIds()).toEqual(["b", "a"]);
    expect(preview()).toEqual([`/media/${key(2)}`, `/media/${key(1)}`]);
    // Focus follows the slide, on the button that can still move it.
    expect(document.activeElement!.getAttribute("aria-label")).toBe("スライド 2を左へ");
    expect(dirty()).toBe(true);

    await click('[aria-label="スライド 2を左へ"]');
    expect(slideIds()).toEqual(["a", "b"]);
    expect(dirty()).toBe(false);
  });

  it("URL を入れるとリンクになり、そのときだけ外部ブラウザを選べる。消すと元に戻る", async () => {
    await click(`${row} [data-edit]`);
    const field = '[id="blocks.0.slides.0.url"]';
    expect(document.querySelector('[name="blocks.0.slides.0.openInBrowser"]')).toBeNull();

    await type(field, "https://example.com/a");
    await click('[name="blocks.0.slides.0.openInBrowser"]');
    expect(payload()[0]!.slides[0]).toEqual({ id: "a", url: "https://example.com/a", openInBrowser: true });
    expect($("section[aria-label='プレビュー'] [data-stat='link:a']").getAttribute("href")).toBe("https://example.com/a");

    await type(field, "");
    expect(document.querySelector("section[aria-label='プレビュー'] [data-stat='link:a']")).toBeNull();
    expect(dirty()).toBe(false);
  });

  it("画像を差し替えて取り消すと保存済みに戻り、削除するとスライドがなくなる", async () => {
    await click(`${row} [data-edit]`);
    await choose(`${row} [data-slide="a"] input[type=file]`, [file("new.png")]);
    expect(uploads()).toEqual([["blockImage.a", "new.png"]]);
    expect(preview()[0]).toMatch(/^blob:/);

    await click('[aria-label="スライド 1を削除"]');
    expect(uploads()).toEqual([]);
    expect(slideIds()).toEqual(["a", "b"]);
    expect(preview()[0]).toBe(`/media/${key(1)}`);

    await click('[aria-label="スライド 1を削除"]');
    expect(slideIds()).toEqual(["b"]);
    expect(preview()).toEqual([`/media/${key(2)}`]);
    expect(dirty()).toBe(true);
  });

  it("追加したスライドやブロックを消すと、選んだ画像を送らず URL を解放する", async () => {
    await click(`${row} [data-edit]`);
    await choose(tileInput, [file("3.png"), file("4.png")]);
    const [third] = preview().slice(2);

    await click('[aria-label="スライド 3を削除"]');
    expect(revoke).toHaveBeenCalledWith(third);
    expect(uploads().map(([, name]) => name)).toEqual(["4.png"]);

    await click(`${row} [aria-label="画像スライド 1を削除"]`);
    await click("dialog[open] .ui-button-destroy");
    expect(uploads()).toEqual([]);
    expect(revoke).toHaveBeenCalledTimes(2);
  });
});

describe("公開ページのスライド", () => {
  const sections = [
    {
      type: "blocks",
      blocks: [{ kind: "slides", id: "g", slides: [{ id: "a", image: { key: key(1) }, url: "https://example.com/a" }, { id: "b", image: { key: key(2) } }, { id: "c", image: { key: key(3) } }] }],
    },
  ];
  async function renderPublic() {
    act(() => root.unmount());
    document.body.innerHTML = "";
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => root.render(<Index {...({ loaderData: { sections, theme: DEFAULT_THEME } } as any)} />));
  }
  const current = () => [...document.querySelectorAll(".sk-slides-dots button")].findIndex((dot) => dot.hasAttribute("aria-current"));

  it("横に動かすと点の位置が追い、点を押すとそのスライドへ送る", async () => {
    await renderPublic();
    expect($(".sk-slides").hasAttribute("data-ready")).toBe(true);
    expect(current()).toBe(0);

    const track = $(".sk-slides-track");
    Object.defineProperties(track, { scrollWidth: { value: 900 }, clientWidth: { value: 300 } });
    for (const [left, dot] of [[300, 1], [600, 2], [0, 0]] as const) {
      await act(async () => {
        track.scrollLeft = left;
        track.dispatchEvent(new Event("scroll"));
      });
      expect(current()).toBe(dot);
    }

    const scrolled: Element[] = [];
    for (const item of track.children) item.scrollIntoView = () => void scrolled.push(item);
    await click('[aria-label="スライド 3 を表示"]');
    expect(scrolled).toEqual([track.children[2]]);
  });

  it("リンク付きスライドの画像のクリックだけを送る", async () => {
    const sendBeacon = vi.fn<(url: string, body: string) => boolean>(() => true);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { sendBeacon }));
    await renderPublic();
    for (const img of document.querySelectorAll(".sk-slide img")) {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true });
      event.preventDefault();
      img.dispatchEvent(event);
    }
    await click(".sk-slides-dots button");
    expect(sendBeacon.mock.calls).toEqual([["/api/click", "link:a"]]);
    vi.unstubAllGlobals();
  });
});
