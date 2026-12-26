import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ColorField } from "../../app/admin/color-field";
import { hexToHsv, hsvToHex } from "../../app/admin/color-panel";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let color: string | undefined;
const submit = vi.fn((event: React.FormEvent) => event.preventDefault());

function Screen() {
  const [value, setValue] = useState<string>();
  color = value;
  return (
    <form onSubmit={submit}>
      <ColorField label="色" name="色" color={value} defaultColor="#FFFFFF" presets={["#B4533A"]} warning={value === "#ffff00" ? "読みにくい" : undefined} onChange={setValue} />
    </form>
  );
}

const $ = <T extends HTMLElement = HTMLElement>(label: string) => document.querySelector<T>(`[aria-label="${label}"]`)!;
const click = (label: string) => act(async () => $(label).click());
async function type(label: string, value: string) {
  const field = $<HTMLInputElement>(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const code = () => $<HTMLInputElement>("色 カラーコード").value;

beforeEach(async () => {
  submit.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Screen />));
  await click("色 ほかの色");
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("ほかの色のパネル", () => {
  it("ボタンで開閉し、選んだ色見本の色から始まる", async () => {
    await click("色 #B4533A");
    expect(code()).toBe("#b4533a");
    await click("色 ほかの色");
    expect($("色 カラーコード")).toBeNull();
    expect(color).toBe("#B4533A");
  });

  it.each(["#1f4e79", "1F4E79", "＃１ｆ４ｅ７９"])("カラーコード %s を受け付ける", async (text) => {
    await type("色 カラーコード", text);
    expect(color).toBe("#1f4e79");
  });

  it("打ちかけのコードでは色を変えず、Enter で今の色に戻し、画面を保存しない", async () => {
    await click("色 #B4533A");
    await type("色 カラーコード", "#12");
    expect(color).toBe("#B4533A");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    await act(async () => $("色 カラーコード").dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    expect(code()).toBe("#b4533a");
  });

  const mode = (label: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!.click());

  it("一覧から選んだ色を、自由に選ぶ側で調整できる", async () => {
    await click("色 一覧 #590000");
    expect(color).toBe("#590000");
    expect($("色 一覧 #590000").getAttribute("aria-pressed")).toBe("true");
    await mode("自由に選ぶ");
    await type("色 明るさ", "100");
    expect(color).toBe("#ff0000");
  });

  it("一覧は矢印キーで上下左右に動き、端では止まる", async () => {
    const press = (key: string) => act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    const first = $("色 一覧 #ffffff");
    await act(async () => first.focus());
    await press("ArrowUp");
    expect(document.activeElement).toBe(first);
    await press("ArrowDown");
    expect(document.activeElement).toBe($("色 一覧 #590000"));
    await press("ArrowRight");
    await press("ArrowUp");
    expect(document.activeElement).toBe($("色 一覧 #e8e8e8"));
  });

  it("白のまま選んだ色あいを、鮮やかさを上げるときに使う", async () => {
    await mode("自由に選ぶ");
    await type("色 色あい", "240");
    expect(color).toBeUndefined();
    await type("色 鮮やかさ", "100");
    expect(color).toBe("#0000ff");
  });

  it("警告は、パネルが開いていればその中に、閉じていれば外に出る", async () => {
    const warning = () => document.querySelector('[role="status"]')!;
    const panel = $("色 ほかの色").getAttribute("aria-controls")!;
    await type("色 カラーコード", "#ffff00");
    expect(document.getElementById(panel)!.contains(warning())).toBe(true);
    await click("色 ほかの色");
    expect(warning().textContent).toBe("読みにくい");
  });

  it("標準と同じ色にすると、標準に戻る", async () => {
    await type("色 カラーコード", "#1f4e79");
    await type("色 カラーコード", "#ffffff");
    expect(color).toBeUndefined();
    expect($("色 #FFFFFF").getAttribute("aria-pressed")).toBe("true");
  });
});

it.each(["#000000", "#ffffff", "#808080", "#ff0000", "#b4533a", "#5b7f6b", "#6a5fa8", "#010203", "#fe00fd"])("%s は HSV を通しても変わらない", (hex) => {
  expect(hsvToHex(hexToHsv(hex))).toBe(hex);
});
