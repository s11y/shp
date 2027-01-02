import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreviewFrame } from "../../app/components/preview";
import Index from "../../app/routes/_index";
import type { Section } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const sections: Section[] = [
  { type: "blocks", blocks: [{ kind: "heading", id: "h", text: "読みもの" }, { kind: "link", id: "blog", label: "ブログ", url: "https://example.com/blog" }] },
  { type: "sns", accounts: [{ platform: "x", url: "https://x.com/hana" }] },
];

let root: Root;
const sendBeacon = vi.fn<(url: string, body: string) => boolean>(() => true);

async function render(node: React.ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(node));
}

const publicPage = (address: string | null = null) => <Index {...({ loaderData: { address, sections, theme: DEFAULT_THEME, tracking: {} } } as any)} />;

// Cancelled, so that happy-dom does not follow the link.
function press(selector: string, type: "click" | "auxclick", button: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button });
  event.preventDefault();
  document.querySelector(selector)!.dispatchEvent(event);
}

beforeEach(() => {
  sendBeacon.mockClear();
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { sendBeacon }));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("クリックの送信", () => {
  it("公開ページはリンクと SNS（中のアイコンも）のクリックと中クリックを送る", async () => {
    await render(publicPage());
    press('a[href="https://example.com/blog"]', "click", 0);
    press('a[href="https://x.com/hana"] svg', "click", 0);
    press('a[href="https://example.com/blog"]', "auxclick", 1);
    expect(sendBeacon.mock.calls).toEqual([
      ["/api/click", "link:blog"],
      ["/api/click", "sns:x"],
      ["/api/click", "link:blog"],
    ]);
  });

  it("名前のあるページは、その名前を付けて送る", async () => {
    await render(publicPage("hana"));
    press('a[href="https://example.com/blog"]', "click", 0);
    expect(sendBeacon.mock.calls).toEqual([["/api/click/hana", "link:blog"]]);
  });

  it("右クリックとリンクの外のクリックは送らない", async () => {
    await render(publicPage());
    press('a[href="https://example.com/blog"]', "auxclick", 2);
    press("h2", "click", 0);
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it("管理画面のプレビューは送らない", async () => {
    await render(<PreviewFrame theme={DEFAULT_THEME} sections={sections} />);
    press('a[href="https://example.com/blog"]', "click", 0);
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
