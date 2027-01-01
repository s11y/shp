import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saved } from "@shp/ui/flash";
import AdminPage from "../../app/routes/admin._index";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
const key = "blocks/00000000-0000-0000-0000-000000000001.png";
const initial = {
  cover: { text: "ようこそ", linkId: "l" },
  displayName: "Hana",
  bio: "",
  blocks: [{ kind: "link", id: "l", label: "予約する", url: "https://example.com/l" }],
  sns: [],
  removeAvatar: false,
};
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <AdminPage {...(props as any)} />,
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: { cover: { key } }, initial, theme: DEFAULT_THEME }),
    action: () => saved(),
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const dirty = () => $("header").textContent!.includes("未保存の変更があります");
const payload = () => JSON.parse($<HTMLInputElement>('input[name="payload"]').value);
const cover = () => $("section[aria-label='プレビュー'] .sk-cover");
const uploads = () => [...document.querySelectorAll<HTMLInputElement>("input[type=file][hidden]")].map((i) => i.name);
async function choose(selector: string, names: string[]) {
  const transfer = new DataTransfer();
  for (const name of names) transfer.items.add(new File(["x"], name, { type: "image/png" }));
  await act(async () => {
    Object.defineProperty($(selector), "files", { configurable: true, value: transfer.files });
    $(selector).dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={["/admin"]} />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("トップ写真の編集", () => {
  it("写真を消すと欄ごと消え、元に戻すと文とボタンも戻る", async () => {
    expect(cover().textContent).toContain("ようこそ");
    expect(cover().querySelector("a")!.getAttribute("href")).toBe("https://example.com/l");
    await click('[aria-label="トップ写真を削除"]');
    expect(cover()).toBeNull();
    expect(payload().cover).toBeUndefined();
    expect(document.querySelector('[name="cover.text"]')).toBeNull();
    await click('[aria-label="トップ写真を元に戻す"]');
    expect(payload().cover).toEqual(initial.cover);
    expect(dirty()).toBe(false);
  });

  it("選んだ写真がプレビューに出て、送信される", async () => {
    await choose('[id="cover.image"]', ["new.png"]);
    expect(uploads()).toEqual(["blockImage.cover"]);
    expect(cover().querySelector("img")!.getAttribute("src")).toMatch(/^blob:/);
    expect(dirty()).toBe(true);
  });

  it("ボタンにしたリンクを消すと、写真からもなくなる", async () => {
    await click('[data-row="l"] [data-edit]');
    await click('[aria-label="予約するを削除"]');
    await click("dialog[open] .ui-button-destroy");
    expect(cover().querySelector("a")).toBeNull();
    expect($<HTMLInputElement>('[name="cover.linkId"]').value).toBe("");
  });
});

describe("写真ギャラリーの編集", () => {
  it("追加メニューから作り、選んだ写真を 20 枚まで受け取ってプレビューに出す", async () => {
    await click('[data-add="blocks"]');
    await click('[data-add-item="gallery"]');
    await choose("input[type=file][multiple]", Array.from({ length: 22 }, (_, i) => `${i}.png`));
    expect(payload().blocks[1].slides).toHaveLength(20);
    expect(document.querySelectorAll("section[aria-label='プレビュー'] .sk-gallery img")).toHaveLength(20);
    expect(document.querySelector('[aria-label="ギャラリーの写真を追加"]')).toBeNull();
    await click('[aria-label="写真 1を右へ"]');
    expect(document.activeElement!.getAttribute("aria-label")).toBe("写真 2を右へ");
  });
});
