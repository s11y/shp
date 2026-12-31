import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Button, Icon } from "./index";

export type AddMenuItem = { id: string; label: string; icon: string; onSelect: () => void };

type TriggerProps = { ref: Ref<HTMLButtonElement>; "aria-expanded": boolean; onClick: () => void };

/** A button that opens the things that can be added, each an icon over its name. `align` is where the panel lines up with the button. */
export function AddMenu({ items, align = "start", trigger }: { items: AddMenuItem[]; align?: "start" | "center" | "end"; trigger: (props: TriggerProps) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const first = root.current!.querySelector<HTMLElement>("[data-add-item]")!;
    first.focus();
    // Focus brings only the first item into view.
    first.parentElement!.scrollIntoView({ block: "nearest" });
    // Not on blur alone: Safari does not focus a clicked button, so a blur can precede the click on a choice.
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div
      ref={root}
      className="ui-add-menu"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {trigger({ ref: button, "aria-expanded": open, onClick: () => setOpen(!open) })}
      {open ? (
        <div className={`ui-add-panel ui-add-panel-${align}`}>
          {items.map(({ id, label, icon, onSelect }) => (
            <Button
              variant="bare"
              key={id}
              data-add-item={id}
              className="ui-add-item"
              onClick={() => {
                setOpen(false);
                onSelect();
              }}
            >
              <Icon d={icon} />
              {label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
