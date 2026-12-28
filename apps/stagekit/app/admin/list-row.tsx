import { Button, ICONS, IconButton, Row, RowFoot, RowMain } from "@shp/ui";
import { useLayoutEffect, useRef, type ReactNode } from "react";

const arrow = "h-6 w-8 rounded text-soft disabled:text-faint";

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
      <Row open data-row={id}>
        {children}
        <RowFoot>
          <IconButton icon={ICONS.trash} variant="danger" onClick={onRemove} label={`${name}を削除`} title="削除" />
          <Button data-edit onClick={onToggle} aria-expanded="true" aria-label={`${name}の編集を閉じる`}>
            閉じる
          </Button>
        </RowFoot>
      </Row>
    );
  }
  return (
    <Row data-row={id}>
      <div className="flex flex-col">
        <Button variant="bare" data-move="up" className={arrow} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={`${name}を上へ`}>
          ▲
        </Button>
        <Button variant="bare" data-move="down" className={arrow} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={`${name}を下へ`}>
          ▼
        </Button>
      </div>
      {leading}
      <RowMain title={title} sub={subtitle} truncate />
      <IconButton icon={ICONS.pencil} data-edit onClick={onToggle} aria-expanded="false" label={`${name}を編集`} title="編集" />
    </Row>
  );
}
