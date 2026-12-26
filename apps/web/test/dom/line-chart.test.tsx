import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axisTicks, LineChart } from "../../app/admin/line-chart";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let plot: HTMLElement;

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(<LineChart points={[{ label: "12/24", value: 0 }, { label: "12/25", value: 1234 }, { label: "今日", value: 7 }]} />),
  );
  plot = document.querySelector("[data-plot]")!;
  vi.spyOn(plot, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 200, 100));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const point = (type: string, clientX: number, pointerType = "mouse") =>
  act(async () => plot.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, pointerType })));
const tooltip = () => document.querySelector("[data-tooltip]")?.textContent;

describe("折れ線グラフ", () => {
  it("ポインターに一番近い日の値を出し、マウスが離れたら消す", async () => {
    expect(tooltip()).toBeUndefined();
    await point("pointermove", 230);
    expect(tooltip()).toBe("1,23412/25");
    await point("pointermove", 299);
    expect(tooltip()).toBe("7今日");
    await point("pointerout", 400);
    expect(tooltip()).toBeUndefined();
  });

  it("タップした値は指を離しても残る", async () => {
    await point("pointerdown", 200, "touch");
    await point("pointerout", 200, "touch");
    expect(tooltip()).toBe("1,23412/25");
  });
});

describe("axisTicks", () => {
  it.each([
    [0, [0, 1]],
    [1, [0, 1]],
    [3, [0, 1, 2, 3]],
    [7, [0, 2, 4, 6, 8]],
    [1234, [0, 500, 1000, 1500]],
  ])("最大 %i の目盛りは切りのよい整数で、最大値を含む", (max, ticks) => {
    expect(axisTicks(max)).toEqual(ticks);
  });
});
