import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmbedFrame } from "../../app/themes/embed-frame";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const INSTAGRAM = "https://www.instagram.com";
let root: Root;
const show = (...names: string[]) => act(() => root.render(names.map((name, i) => <EmbedFrame key={i} url={`${INSTAGRAM}/${name}/`} className="" />)));
const frames = () => [...document.querySelectorAll("iframe")];
const srcs = () => frames().map((frame) => frame.getAttribute("src"));
const heights = () => [...document.querySelectorAll<HTMLElement>(".sk-embed-measured")].map((box) => box.style.height);
const tell = (source: Window | null, origin: string, height: number) =>
  act(() => void window.dispatchEvent(new MessageEvent("message", { source, origin, data: JSON.stringify({ type: "MEASURE", details: { height } }) })));

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("Instagram の埋め込み", () => {
  it("自分の iframe が伝えた高さにだけ合わせる", () => {
    show("one", "two");
    const [first, second] = frames();
    // happy-dom gives an iframe it does not load no window.
    for (const frame of frames()) Object.defineProperty(frame, "contentWindow", { value: Object.create(window) });
    expect(heights()).toEqual(["430px", "430px"]);
    tell(second!.contentWindow, INSTAGRAM, 600);
    expect(heights()).toEqual(["430px", "600px"]);
    tell(first!.contentWindow, "https://evil.example", 900);
    tell(window, INSTAGRAM, 900);
    tell(null, INSTAGRAM, 900);
    expect(heights()).toEqual(["430px", "600px"]);
  });

  it("サーバーの HTML では場所だけを取り、高さを聞ける状態になってから読み込む", () => {
    const html = renderToString(<EmbedFrame url={`${INSTAGRAM}/one/`} className="" />);
    expect(html).toContain("height:430px");
    expect(html).not.toContain("<iframe");
    show("one");
    expect(srcs()).toEqual([`${INSTAGRAM}/one/embed/`]);
  });

  it("入力が止まるまで読み直さない", () => {
    show("o");
    show("on");
    show("one");
    expect(srcs()).toEqual([`${INSTAGRAM}/o/embed/`]);
    act(() => vi.advanceTimersByTime(1000));
    expect(srcs()).toEqual([`${INSTAGRAM}/one/embed/`]);
  });
});
