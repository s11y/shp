import { useState, type PointerEvent } from "react";
import { inputClass } from "./ui";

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

// A typed color code as #rrggbb. The # may be missing, and full-width characters count.
function parseCode(text: string): string | null {
  const digits = text.normalize("NFKC").trim().replace(/^#/, "").toLowerCase();
  return /^[0-9a-f]{6}$/.test(digits) ? `#${digits}` : null;
}

const percent = (part: number, whole: number) => Math.min(100, Math.max(0, (part / whole) * 100));

// Picks any color: an area for its strength, a strip for its hue, and its code. `color` is #rrggbb.
export function ColorPanel({ id, name, color, onChange }: { id: string; name: string; color: string; onChange: (color: string) => void }) {
  const hex = color.toLowerCase();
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
    <div id={id} className="mt-1.5 flex w-full max-w-72 flex-col gap-3 rounded-lg border border-[#e5e5e5] bg-white p-3">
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
    </div>
  );
}
