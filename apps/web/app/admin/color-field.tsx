import { useId, useState } from "react";
import { readableOn } from "../themes/color";
import { ColorPanel } from "./color-panel";
import { Icon } from "./list-row";
import { ColorSwatch, errorText, focusRing } from "./ui";

const DROPPER = "M13 6l5 5M11 8l5 5M12.5 9.5L5 17v2.5h2.5L15 12M14.5 7.5l2.3-2.3a1.8 1.8 0 0 1 2.5 2.5L17 10";
const ALERT = "M12 4L2.5 20h19ZM12 10v4.5M12 17.2v.1";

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
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const custom = color !== undefined && ![defaultColor, ...presets].some((preset) => preset.toLowerCase() === color.toLowerCase());
  const notice = warning ? (
    <p role="status" className="m-0 flex items-start gap-1.5 text-xs text-[#8A5300]">
      <Icon d={ALERT} />
      {warning}
    </p>
  ) : null;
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
        <button
          type="button"
          aria-label={`${name} ほかの色`}
          title="ほかの色"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen(!open)}
          style={custom ? { background: color, color: readableOn(color) } : undefined}
          className={`flex size-9 cursor-pointer items-center justify-center rounded-full border ${custom ? "border-[#e5e5e5] ring-2 ring-[#111111] ring-offset-2" : "border-[#d4d4d4] bg-white text-[#333333] hover:bg-[#f5f5f5] aria-expanded:bg-[#eeeeee]"} ${focusRing}`}
        >
          <Icon d={DROPPER} />
        </button>
      </div>
      {open ? (
        <ColorPanel
          id={panelId}
          name={name}
          color={color ?? defaultColor}
          onChange={(next) => onChange(next === defaultColor.toLowerCase() ? undefined : next)}
        >
          {notice}
        </ColorPanel>
      ) : (
        notice
      )}
      {errors ? (
        <p id={errorId} className={`m-0 ${errorText}`}>
          {errors.join(" ")}
        </p>
      ) : null}
    </div>
  );
}
