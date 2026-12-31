import { Button, FieldError, Icon, ICONS } from "./index.tsx";
import { useEffect, useId, useRef, useState } from "react";
import { ColorPanel } from "./color-panel.tsx";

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
    <p role="status" className="ui-color-warning">
      <Icon d={ICONS.alert} />
      {warning}
    </p>
  ) : null;
  return (
    <div
      ref={field}
      role="group"
      aria-label={name}
      aria-describedby={errors ? errorId : undefined}
      className="ui-color"
    >
      <span aria-hidden="true" className="ui-label">
        {label}
      </span>
      <Button
        variant="bare"
        ref={swatch}
        aria-label={`${name} ${shown}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        style={{ background: shown }}
        className="ui-color-swatch"
      />
      {open ? (
        <ColorPanel id={panelId} name={name} color={shown} onChange={(next) => onChange(next === defaultColor.toLowerCase() ? undefined : next)}>
          {notice}
          {color === undefined ? null : (
            <Button
              variant="text"
              aria-label={`${name} 初期状態に戻す`}
              onClick={() => {
                onChange(undefined);
                // This button goes away with the color.
                swatch.current!.focus();
              }}
              className="ui-color-reset"
            >
              初期状態に戻す
            </Button>
          )}
        </ColorPanel>
      ) : (
        notice
      )}
      <FieldError id={errorId} errors={errors} />
    </div>
  );
}
