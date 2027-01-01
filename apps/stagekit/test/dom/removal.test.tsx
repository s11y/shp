import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FlashProvider, rejected, saved } from "@shp/ui/flash";
import AdminPage from "../../app/routes/admin._index";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let sent: unknown[];
let refuse: boolean;
// What the server holds.
let blocks: { kind: string; id: string; text: string }[];
let sns: { platform: string; url: string }[];
const Stub = createRoutesStub([
  {
    path: "/admin",
    Component: (props) => <FlashProvider><AdminPage {...(props as any)} /></FlashProvider>,
    HydrateFallback: () => null,
    loader: () => ({ clock: { now: "2027-01-01T00:00", zoneName: "日本標準時" }, avatarKey: null, images: {}, initial: { displayName: "Hana", bio: "", blocks, sns, removeAvatar: false }, theme: DEFAULT_THEME }),
    action: async ({ request }) => {
      const form = await request.formData();
      if (!form.has("remove")) {
        ({ blocks, sns } = JSON.parse(String(form.get("payload"))));
        return saved();
      }
      const entry = JSON.parse(String(form.get("remove")));
      sent.push(entry);
      if (refuse) return rejected({ form: ["公開ページが見つかりません"] });
      if (entry.block) blocks = blocks.filter(({ id }) => id !== entry.block);
      else sns = sns.filter(({ url }) => url !== entry.sns.url);
      return saved();
    },
  },
]);

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const type = (selector: string, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call($(selector), value);
    $(selector).dispatchEvent(new Event("input", { bubbles: true }));
  });
const rows = (section: string) => [...document.querySelectorAll(`section[aria-labelledby="${section}"] [data-row]`)].map((row) => row.getAttribute("data-row"));
const canSave = () => !$<HTMLButtonElement>('header button[type="submit"]').disabled;
const openRow = (id: string) => click(`[data-row="${id}"] [data-edit]`);
const ask = (id: string) => click(`[data-row="${id}"] .ui-button-danger`);
const confirm = () => click("dialog[open] .ui-button-destroy");

beforeEach(async () => {
  sent = [];
  refuse = false;
  blocks = [{ kind: "heading", id: "a", text: "A" }, { kind: "heading", id: "b", text: "B" }];
  sns = [{ platform: "x", url: "https://x.com/one" }, { platform: "x", url: "https://x.com/two" }];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Stub initialEntries={["/admin"]} />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("コンテンツの削除", () => {
  it("確認で断ると何も消さず、認めるとすぐ公開ページから消す", async () => {
    await openRow("a");
    await ask("a");
    expect($("dialog[open]").textContent).toContain("公開ページからもすぐに消えます");
    await click("dialog[open] button:not(.ui-button-destroy)");
    expect([rows("h-blocks"), sent]).toEqual([["a", "b"], []]);

    await ask("a");
    await confirm();
    expect([rows("h-blocks"), sent]).toEqual([["b"], [{ block: "a" }]]);
    expect(canSave()).toBe(false);
  });

  it("ほかの編集は送らず、未保存のまま残す", async () => {
    await type("#displayName", "New");
    await openRow("a");
    await ask("a");
    await confirm();
    expect(rows("h-blocks")).toEqual(["b"]);
    expect($<HTMLInputElement>("#displayName").value).toBe("New");
    expect(canSave()).toBe(true);
  });

  it("消せなかったら、画面にも残す", async () => {
    refuse = true;
    await openRow("a");
    await ask("a");
    await confirm();
    expect(rows("h-blocks")).toEqual(["a", "b"]);
    expect($("[data-flash]").textContent).toContain("公開ページが見つかりません");
  });

  it("まだ保存していないものは、確認のあと画面からだけ消す", async () => {
    await click('[data-add="blocks"]');
    await click('[data-add-item="heading"]');
    const added = rows("h-blocks")[2]!;
    await ask(added);
    expect($("dialog[open]").textContent).toContain("まだ保存していない内容です");
    await confirm();
    expect([rows("h-blocks"), sent, canSave()]).toEqual([["a", "b"], [], false]);
  });
});

describe("SNS の削除", () => {
  it("並べ替えや書き換えの途中でも、保存済みの内容で消すものを選ぶ", async () => {
    await click('[data-row="sns-0"] [data-move="down"]');
    await openRow("sns-0");
    await type('[name="sns.1.url"]', "https://x.com/edited");
    await ask("sns-0");
    await confirm();
    expect(sent).toEqual([{ sns: { platform: "x", url: "https://x.com/one" } }]);
    expect([rows("h-sns"), canSave()]).toEqual([["sns-1"], false]);
  });

  it("並べ替えて保存したあとも、押した行のものを消す", async () => {
    await click('[data-row="sns-0"] [data-move="down"]');
    await click('header button[type="submit"]');
    await openRow("sns-0");
    await ask("sns-0");
    await confirm();
    expect(sent).toEqual([{ sns: { platform: "x", url: "https://x.com/one" } }]);
    await openRow("sns-1");
    await ask("sns-1");
    await confirm();
    expect(sent[1]).toEqual({ sns: { platform: "x", url: "https://x.com/two" } });
    expect(rows("h-sns")).toEqual([]);
  });
});
