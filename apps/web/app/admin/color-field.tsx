import { useId } from "react";
import { ColorSwatch, errorText } from "./ui";

// The color of one link in the link list, so that it shows without opening the row.
export function LinkColorMark({ color }: { color: string }) {
  return <span role="img" aria-label={`色 ${color}`} title={color} style={{ background: color }} className="size-4 shrink-0 rounded-full border border-black/15" />;
}

const RAINBOW = "conic-gradient(#f44336, #ffeb3b, #4caf50, #00bcd4, #3f51b5, #e91e63, #f44336)";

type Props = {
  label: string;
  // Tells this choice apart from the others on the screen, for assistive technology.
  name: string;
  // Unset is the theme's default.
  color?: string;
  // How an unset color looks. It is the first choice, selected while unset; picking it clears the color.
  defaultColor: string;
  presets: readonly string[];
  warning?: string;
  errors?: string[];
  onChange: (color: string | undefined) => void;
};

export function ColorField({ label, name, color, defaultColor, presets, warning, errors, onChange }: Props) {
  const errorId = useId();
  const custom = color !== undefined && ![defaultColor, ...presets].some((preset) => preset.toLowerCase() === color.toLowerCase());
  return (
    <div role="group" aria-label={name} aria-describedby={errors ? errorId : undefined} className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="text-[13px] font-semibold">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <ColorSwatch color={defaultColor} label={`${name} ${defaultColor}`} selected={!color} onSelect={() => onChange(undefined)} />
        {presets
          .filter((preset) => preset.toLowerCase() !== defaultColor.toLowerCase())
          .map((preset) => (
            <ColorSwatch
              key={preset}
              color={preset}
              label={`${name} ${preset}`}
              selected={color?.toLowerCase() === preset.toLowerCase()}
              onSelect={() => onChange(preset)}
            />
          ))}
        <label
          title="ほかの色"
          style={{ background: custom ? color : RAINBOW }}
          className={`size-9 cursor-pointer rounded-full border border-[#e5e5e5] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#111111] ${custom ? "ring-2 ring-[#111111] ring-offset-2" : ""}`}
        >
          <input
            type="color"
            aria-label={`${name} ほかの色`}
            value={color ?? defaultColor}
            onChange={(e) => onChange(e.target.value)}
            className="sr-only"
          />
        </label>
      </div>
      {warning ? (
        <p role="status" className="m-0 text-xs text-[#8A5300]">
          {warning}
        </p>
      ) : null}
      {errors ? (
        <p id={errorId} className={`m-0 ${errorText}`}>
          {errors.join(" ")}
        </p>
      ) : null}
    </div>
  );
}
