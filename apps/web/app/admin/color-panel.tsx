import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { focusRing, inputClass } from "./ui";

// Hue in degrees, saturation and value (brightness) in percent.
type Hsv = { h: number; s: number; v: number };

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  const sector = range === 0 ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: sector * 60, s: max === 0 ? 0 : (range / max) * 100, v: max * 100 };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    const value = (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

const COLUMNS = 12;
// A row of grays, then every hue from dark to pale.
const GRID: readonly string[] = [
  ...Array.from({ length: COLUMNS }, (_, i) => hsvToHex({ h: 0, s: 0, v: 100 - (i * 100) / (COLUMNS - 1) })),
  ...[
    { s: 100, v: 35 },
    { s: 95, v: 52 },
    { s: 88, v: 70 },
    { s: 82, v: 86 },
    { s: 72, v: 97 },
    { s: 50, v: 100 },
    { s: 32, v: 100 },
    { s: 16, v: 100 },
  ].flatMap((shade) => Array.from({ length: COLUMNS }, (_, i) => hsvToHex({ h: (i * 360) / COLUMNS, ...shade }))),
];
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS };

// Ready-made colors. The grid is one tab stop, and the arrow keys move inside it.
function ColorGrid({ name, hex, onPick }: { name: string; hex: string; onPick: (color: string) => void }) {
  const [stop, setStop] = useState(() => Math.max(0, GRID.indexOf(hex)));
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    event.currentTarget.querySelectorAll("button")[stop + step]?.focus();
  };
  return (
    <div role="group" aria-label={`${name} 一覧`} onKeyDown={move} className="grid grid-cols-12 overflow-hidden rounded-md border border-[#e5e5e5]">
      {GRID.map((color, i) => (
        <button
          key={color}
          type="button"
          aria-label={`${name} 一覧 ${color}`}
          aria-pressed={color === hex}
          tabIndex={i === stop ? 0 : -1}
          onFocus={() => setStop(i)}
          onClick={() => onPick(color)}
          style={{ background: color }}
          // Marked inside the cell: its neighbors touch it. White and black, so it shows on every color.
          className="aspect-square cursor-pointer outline-none focus-visible:shadow-[inset_0_0_0_2px_#111111,inset_0_0_0_4px_#ffffff] aria-pressed:shadow-[inset_0_0_0_2px_#111111,inset_0_0_0_4px_#ffffff]"
        />
      ))}
    </div>
  );
}

const MODES = [
  ["grid", "一覧"],
  ["free", "自由に選ぶ"],
] as const;

// A typed color code as #rrggbb. The # may be missing, and full-width characters count.
function parseCode(text: string): string | null {
  const digits = text.normalize("NFKC").trim().replace(/^#/, "").toLowerCase();
  return /^[0-9a-f]{6}$/.test(digits) ? `#${digits}` : null;
}

const percent = (part: number, whole: number) => Math.min(100, Math.max(0, (part / whole) * 100));

type Props = { id: string; name: string; color: string; onChange: (color: string) => void; children?: ReactNode };

// Picks any color, from a grid or freely by strength and hue, or by its code. `color` is #rrggbb.
// The children are notes on the color.
export function ColorPanel({ id, name, color, onChange, children }: Props) {
  const hex = color.toLowerCase();
  const [mode, setMode] = useState<(typeof MODES)[number][0]>("grid");
  // Grays have no hue and black has no saturation, so what was picked is kept while it still makes this color.
  const [picked, setPicked] = useState<Hsv>(() => hexToHsv(hex));
  const hsv = hsvToHex(picked) === hex ? picked : hexToHsv(hex);
  // What is in the code field while it is being typed.
  const [draft, setDraft] = useState<string | null>(null);

  const pick = (change: Partial<Hsv>) => {
    const next = { ...hsv, ...change };
    setPicked(next);
    setDraft(null);
    if (hsvToHex(next) !== hex) onChange(hsvToHex(next));
  };
  const pickAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    pick({ s: percent(event.clientX - box.left, box.width), v: 100 - percent(event.clientY - box.top, box.height) });
  };

  return (
    <div id={id} className="mt-1.5 flex w-full max-w-80 flex-col gap-3 rounded-lg border border-[#e5e5e5] bg-white p-3">
      <div role="group" aria-label={`${name} 選び方`} className="flex gap-1 rounded-lg bg-[#eeeeee] p-1">
        {MODES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => setMode(key)}
            className={`min-h-8 flex-1 cursor-pointer rounded-md text-[13px] font-semibold text-[#555555] aria-pressed:bg-white aria-pressed:text-[#111111] aria-pressed:shadow-sm ${focusRing}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "grid" ? (
        <ColorGrid name={name} hex={hex} onPick={(next) => pick(hexToHsv(next))} />
      ) : (
        <>
          <div
            data-area
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              pickAt(event);
            }}
            onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && pickAt(event)}
            style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
            className="relative h-36 cursor-crosshair touch-none rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#111111]"
          >
            {/* The area for the keyboard and assistive technology. */}
            {(
              [
                ["s", "鮮やかさ"],
                ["v", "明るさ"],
              ] as const
            ).map(([key, label]) => (
              <input
                key={key}
                type="range"
                aria-label={`${name} ${label}`}
                value={Math.round(hsv[key])}
                onChange={(e) => pick({ [key]: Number(e.target.value) })}
                className="pointer-events-none sr-only"
              />
            ))}
            <span
              style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%`, background: hex }}
              className="pointer-events-none absolute size-5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#111111]"
            />
          </div>
          <input
            type="range"
            min={0}
            max={359}
            aria-label={`${name} 色あい`}
            value={Math.round(hsv.h) % 360}
            onChange={(e) => pick({ h: Number(e.target.value) })}
            style={{ color: `hsl(${hsv.h} 100% 50%)` }}
            className="hue-slider"
          />
        </>
      )}
      <label className="flex items-center gap-3 text-[13px] whitespace-nowrap text-[#555555]">
        カラーコード
        <input
          type="text"
          aria-label={`${name} カラーコード`}
          autoComplete="off"
          spellCheck={false}
          value={draft ?? hex}
          onChange={(e) => {
            setDraft(e.target.value);
            const code = parseCode(e.target.value);
            if (code && code !== hex) onChange(code);
          }}
          // Anything that is not a color goes back to the current one.
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            // Enter would save the whole screen.
            if (e.key !== "Enter") return;
            e.preventDefault();
            setDraft(null);
          }}
          className={`${inputClass} min-w-0 tabular-nums`}
        />
      </label>
      {children}
    </div>
  );
}
