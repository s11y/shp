import { Button, ICONS, IconButton, Row, RowFoot, RowMain } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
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
  // Each is absent where there is no way further.
  onUp?: () => void;
  onDown?: () => void;
  onToggle: () => void;
  removal: Removal;
  children: ReactNode;
};

export type Removal = {
  // Whether the entry is on the public page, which it then leaves at once.
  stored: boolean;
  // While a save or another removal is on its way.
  disabled: boolean;
  // What is special about removing this one.
  note?: string;
  onConfirm: () => void;
};

// One entry of an editable list. Collapsed it is a single row; expanded it shows its fields.
export function ListRow({ id, name, leading, title, subtitle, expanded, onUp, onDown, onToggle, removal, children }: Props) {
  if (expanded) {
    return (
      <Row open data-row={id}>
        {children}
        <RowFoot>
          <ConfirmDialog
            title={`「${name}」を削除しますか？`}
            trigger={(ask) => <IconButton icon={ICONS.trash} variant="danger" disabled={removal.disabled} onClick={ask} label={`${name}を削除`} title="削除" />}
            action={
              <Button
                variant="destroy"
                disabled={removal.disabled}
                onClick={(event) => {
                  event.currentTarget.closest("dialog")!.close();
                  removal.onConfirm();
                }}
              >
                削除する
              </Button>
            }
          >
            {removal.note}
            {removal.stored ? "公開ページからもすぐに消えます。元に戻せません。" : "まだ保存していない内容です。元に戻せません。"}
          </ConfirmDialog>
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
        <Button variant="bare" data-move="up" className={arrow} disabled={!onUp} onClick={onUp} aria-label={`${name}を上へ`}>
          ▲
        </Button>
        <Button variant="bare" data-move="down" className={arrow} disabled={!onDown} onClick={onDown} aria-label={`${name}を下へ`}>
          ▼
        </Button>
      </div>
      {leading}
      <RowMain title={title} sub={subtitle} truncate />
      <IconButton icon={ICONS.pencil} data-edit onClick={onToggle} aria-expanded="false" label={`${name}を編集`} title="編集" />
    </Row>
  );
}
