import { useEffect, useId, useRef, useState } from "react";
import { ColorPanel } from "./color-panel";
import { Icon } from "./list-row";
import { errorText, focusRing, textButton } from "./ui";

const ALERT = "M12 4L2.5 20h19ZM12 10v4.5M12 17.2v.1";

type Props = {
  label: string;
  // Tells this choice apart from the others on the screen, for assistive technology.
  name: string;
  // Unset is the theme's default.
  color?: string;
  // How an unset color looks. Picking it clears the color.
  defaultColor: string;
  warning?: string;
  errors?: string[];
  onChange: (color: string | undefined) => void;
};

export function ColorField({ label, name, color, defaultColor, warning, errors, onChange }: Props) {
  const errorId = useId();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const swatch = useRef<HTMLButtonElement>(null);
  const shown = color ?? defaultColor;

  useEffect(() => {
    if (!open) return;
    const outside = (target: EventTarget | null) => !field.current!.contains(target as Node);
    // A drag that starts in the panel and ends outside it also ends in a click out there.
    let pressedOutside = true;
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = outside(event.target);
    };
    // On click, not on press: closing moves what is below the panel, which would then miss the click.
    const onClick = (event: MouseEvent) => {
      if (pressedOutside && outside(event.target)) setOpen(false);
      pressedOutside = true;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // Pressing a blank part of the panel leaves the focus on the body.
      if (event.key !== "Escape" || event.isComposing || (outside(event.target) && event.target !== document.body)) return;
      setOpen(false);
      swatch.current!.focus();
    };
    // Captured, so the target is still in the page when it is checked.
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const notice = warning ? (
    <p role="status" className="m-0 flex items-start gap-1.5 text-xs text-[#8A5300]">
      <Icon d={ALERT} />
      {warning}
    </p>
  ) : null;
  return (
    // The label and the swatch share a line, and everything after them takes a full one.
    // The label's width keeps the swatches of stacked fields in one column.
    <div
      ref={field}
      role="group"
      aria-label={name}
      aria-describedby={errors ? errorId : undefined}
      className="grid grid-cols-[minmax(4.5rem,auto)_1fr] items-center gap-x-3 gap-y-1.5 [&>:nth-child(n+3)]:col-span-full"
    >
      <span aria-hidden="true" className="text-[13px] font-semibold">
        {label}
      </span>
      <button
        ref={swatch}
        type="button"
        aria-label={`${name} ${shown}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        style={{ background: shown }}
        className={`size-9 cursor-pointer rounded-full border border-[#e5e5e5] ring-2 ring-[#111111] ring-offset-2 ${focusRing}`}
      />
      {open ? (
        <ColorPanel id={panelId} name={name} color={shown} onChange={(next) => onChange(next === defaultColor.toLowerCase() ? undefined : next)}>
          {notice}
          {color === undefined ? null : (
            <button
              type="button"
              aria-label={`${name} 標準に戻す`}
              onClick={() => {
                onChange(undefined);
                // This button goes away with the color.
                swatch.current!.focus();
              }}
              className={`${textButton} self-start`}
            >
              標準に戻す
            </button>
          )}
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
