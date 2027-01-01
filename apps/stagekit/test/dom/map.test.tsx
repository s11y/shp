import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapView } from "../../app/themes/map";
import { mapEmbedUrl } from "../../src/domain/map";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
const show = (query: string) => act(() => root.render(<MapView block={{ kind: "map", id: "m", query }} className="" />));
const src = () => document.querySelector("iframe")!.getAttribute("src");

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("入力中の地図", () => {
  it("入力が止まるまで読み直さず、住所の文字だけがすぐ変わる", () => {
    show("東京");
    for (const query of ["東京駅", "東京駅前"]) {
      act(() => vi.advanceTimersByTime(500));
      show(query);
    }
    expect(document.querySelector("strong")!.textContent).toBe("東京駅前");
    expect(src()).toBe(mapEmbedUrl("東京"));
    const before = document.querySelector("iframe");
    act(() => vi.advanceTimersByTime(1000));
    expect(src()).toBe(mapEmbedUrl("東京駅前"));
    // A changed src on the same iframe would add an entry to the browser's history.
    expect(document.querySelector("iframe")).not.toBe(before);
  });
});
