import { useState, type PointerEvent } from "react";

// Whole numbers from 0 to at or above `max`, in even steps of 1, 2 or 5 times a power of ten.
export function axisTicks(max: number): number[] {
  const rough = Math.max(1, max / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

// One series over consecutive days, oldest first. It shows values only on hover or tap,
// so the screen that uses it must also list them as text.
export function LineChart({ points }: { points: { label: string; value: number }[] }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = axisTicks(Math.max(...points.map((p) => p.value)));
  const top = ticks.at(-1)!;
  const last = points.length - 1;
  // Percentages of the plot, so the chart fits any width without measuring it.
  const x = (i: number) => (i / last) * 100;
  const y = (value: number) => 100 - (value / top) * 100;
  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  // Counted back from the last point, so that it always has a label.
  const labelEvery = Math.ceil(points.length / 7);
  const marked = active ?? last;

  const select = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    setActive(Math.round(Math.min(1, Math.max(0, ratio)) * last));
  };

  return (
    <div aria-hidden="true" className="flex gap-3 pt-2 pr-2 text-xs text-soft tabular-nums">
      <div className="flex h-48 flex-col-reverse justify-between text-right">
        {ticks.map((tick) => (
          <span key={tick} className="flex h-0 items-center justify-end">
            {tick.toLocaleString("ja-JP")}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          data-plot
          className="relative h-48 touch-pan-y"
          onPointerDown={select}
          onPointerMove={select}
          // A tap also ends with a leave, and its value should stay up.
          onPointerLeave={(event) => event.pointerType === "mouse" && setActive(null)}
        >
          {/* Widens the pointer area, so that all of the first and last dots react. */}
          <div className="absolute inset-y-0 -inset-x-2" />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {ticks.map((tick) => (
              <line key={tick} x1="0" x2="100" y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--ui-edge)" : "var(--ui-fill)"} vectorEffect="non-scaling-stroke" />
            ))}
            {active !== null && <line x1={x(active)} x2={x(active)} y1="0" y2="100" stroke="var(--ui-faint)" vectorEffect="non-scaling-stroke" />}
            <polygon points={`0,100 ${line} 100,100`} fill="var(--ui-ink)" fillOpacity="0.08" />
            <polyline points={line} fill="none" stroke="var(--ui-ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <span
            className="absolute size-2 -translate-1/2 rounded-full bg-ink ring-2 ring-white"
            style={{ left: `${x(marked)}%`, top: `${y(points[marked]!.value)}%` }}
          />
          {active !== null && (
            <div
              data-tooltip
              className="pointer-events-none absolute top-0 flex items-baseline gap-2 rounded-lg border border-edge bg-white px-2.5 py-1.5 whitespace-nowrap shadow-sm"
              // Shifted by its own share of the width, so it stays inside the plot at both ends.
              style={{ left: `${x(active)}%`, transform: `translateX(-${x(active)}%)` }}
            >
              <strong className="text-sm text-ink">{points[active]!.value.toLocaleString("ja-JP")}</strong>
              <span>{points[active]!.label}</span>
            </div>
          )}
        </div>
        <div className="relative mt-2 h-4">
          {points.map(({ label }, i) =>
            (last - i) % labelEvery === 0 ? (
              <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(i)}%` }}>
                {label}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </div>
  );
}
