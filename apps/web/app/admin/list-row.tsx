import { useLayoutEffect, useRef, type ReactNode } from "react";
import { focusRing, secondaryButton } from "./ui";

export const iconButton = `${secondaryButton} size-9 min-h-9 px-0`;
export const deleteButton = `${iconButton} border-[#f0c4bd] text-[#B42A16] hover:bg-[#fdf1ef]`;

// Stroke icons drawn at 18px; the button's aria-label names the action.
export function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" className="size-[18px] shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
export const PENCIL = "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z";
export const PLUS = "M12 5v14M5 12h14";
export const TRASH = "M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5";

const arrow = `h-6 w-8 cursor-pointer rounded text-[#555555] disabled:cursor-not-allowed disabled:text-[#b3b3b3] ${focusRing}`;

// Reordering, opening and closing change the DOM under the focused element. The returned function names
// where focus goes once that has rendered: the first selector that matches something focusable.
export function useFocusAfterRender() {
  const wanted = useRef<string[] | null>(null);
  useLayoutEffect(() => {
    const selectors = wanted.current;
    if (!selectors) return;
    wanted.current = null;
    for (const selector of selectors) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el && !(el instanceof HTMLButtonElement && el.disabled)) {
        el.focus();
        return;
      }
    }
  });
  return (selectors: string[]) => {
    wanted.current = selectors;
  };
}

type Props = {
  id: string;
  name: string;
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  expanded: boolean;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onToggle: () => void;
  onRemove: () => void;
  children: ReactNode;
};

// One entry of an editable list. Collapsed it is a single row; expanded it shows its fields.
export function ListRow({ id, name, leading, title, subtitle, expanded, index, count, onMove, onToggle, onRemove, children }: Props) {
  if (expanded) {
    return (
      <li data-row={id} className="flex flex-col gap-4 rounded-[10px] border-[1.5px] border-[#111111] bg-[#fafafa] p-4">
        {children}
        <div className="flex justify-between border-t border-[#e5e5e5] pt-3">
          <button type="button" onClick={onRemove} aria-label={`${name}を削除`} title="削除" className={deleteButton}>
            <Icon d={TRASH} />
          </button>
          <button type="button" data-edit onClick={onToggle} aria-expanded="true" aria-label={`${name}の編集を閉じる`} className={`${secondaryButton} min-h-8 px-3`}>
            閉じる
          </button>
        </div>
      </li>
    );
  }
  return (
    <li data-row={id} className="flex items-center gap-2.5 rounded-[10px] border border-[#e5e5e5] p-2.5">
      <div className="flex flex-col">
        <button type="button" data-move="up" className={arrow} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={`${name}を上へ`}>
          ▲
        </button>
        <button type="button" data-move="down" className={arrow} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={`${name}を下へ`}>
          ▼
        </button>
      </div>
      {leading}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-semibold">{title}</span>
        {subtitle ? <span className="truncate text-xs text-[#666666]">{subtitle}</span> : null}
      </div>
      <button type="button" data-edit onClick={onToggle} aria-expanded="false" aria-label={`${name}を編集`} title="編集" className={`${iconButton} text-[#333333]`}>
        <Icon d={PENCIL} />
      </button>
    </li>
  );
}
