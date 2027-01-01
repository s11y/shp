import { DateRangeField, type DateRange } from "@shp/ui/date-time";
import { FlashProvider, rejected, saved } from "@shp/ui/flash";
import { useUnsaved } from "@shp/ui/unsaved";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import AdminTracking from "../../app/routes/admin.tracking";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
const render = async (node: React.ReactNode) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(node));
};
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => act(async () => $(selector).click());
const canSave = () => !$<HTMLButtonElement>('button[type="submit"]').disabled;
const type = (name: string, value: string) =>
  act(async () => {
    const input = $<HTMLInputElement>(`[name="${name}"]`);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("外部計測の保存ボタン", () => {
  let stored: { googleAnalyticsId?: string };
  let answer: () => Promise<ReturnType<typeof saved> | ReturnType<typeof rejected>>;
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: (props) => <FlashProvider><AdminTracking {...(props as any)} /></FlashProvider>,
      HydrateFallback: () => null,
      loader: () => stored,
      action: () => answer(),
    },
  ]);
  const open = () => {
    stored = { googleAnalyticsId: "G-AAAA" };
    answer = async () => saved();
    return render(<Stub />);
  };

  it("変更したときだけ押せて、元の値に戻すと押せなくなる", async () => {
    await open();
    expect(canSave()).toBe(false);
    await type("googleAnalyticsId", "G-BBBB");
    expect(canSave()).toBe(true);
    await type("googleAnalyticsId", "G-AAAA");
    expect(canSave()).toBe(false);
    await click('input[name="utm"]');
    expect(canSave()).toBe(true);
    await click('input[name="utm"]');
    expect(canSave()).toBe(false);
  });

  it("保存できると押せなくなり、断られたら押せるまま残る", async () => {
    await open();
    await type("googleAnalyticsId", " G-AAAA ");
    await click('button[type="submit"]');
    expect(canSave()).toBe(false);
    answer = async () => rejected({ googleAnalyticsId: ["形式が違います"] });
    await type("googleAnalyticsId", "x");
    await click('button[type="submit"]');
    expect(canSave()).toBe(true);
  });

  it("保存の途中で書き足した分は、保存後も未保存のまま", async () => {
    await open();
    let finish!: () => void;
    answer = () => new Promise((resolve) => (finish = () => resolve(saved())));
    await type("googleAnalyticsId", "G-BBBB");
    await click('button[type="submit"]');
    await type("googleAnalyticsId", "G-CCCC");
    await act(async () => finish());
    expect(canSave()).toBe(true);
    await type("googleAnalyticsId", "G-BBBB");
    expect(canSave()).toBe(false);
  });
});

it("隠れた入力欄に書く部品の変更にも気づく", async () => {
  function Period() {
    const [form, setForm] = useState<HTMLFormElement | null>(null);
    const [period, setPeriod] = useState<DateRange>({ start: "2027-01-10" });
    return (
      <form ref={setForm}>
        <DateRangeField names={{ start: "from", end: "to" }} label="期間" value={period} onChange={setPeriod} now="2027-01-01" />
        <button type="submit" disabled={!useUnsaved(form)}>保存する</button>
      </form>
    );
  }
  await render(<Period />);
  expect(canSave()).toBe(false);
  await click("#from");
  await click('[data-day="2027-01-12"]');
  expect(canSave()).toBe(true);
});
