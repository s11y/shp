import { useId, useRef, type ReactNode } from "react";
import { Button } from "./index.tsx";

/**
 * Asks before something that cannot be undone. `trigger` is the control that opens it, and `action` the button that
 * goes ahead. `children` says what will be lost.
 */
export function ConfirmDialog({ title, trigger, action, children }: { title: string; trigger: (open: () => void) => ReactNode; action: ReactNode; children: ReactNode }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      {trigger(() => dialog.current?.showModal())}
      <dialog ref={dialog} role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`} className="ui-dialog">
        <h2 id={`${id}-title`} className="ui-card-title">{title}</h2>
        <p id={`${id}-text`} className="ui-dialog-text">{children}</p>
        <div className="ui-dialog-foot">
          {/* First, so that it has the focus when the dialog opens. */}
          <Button onClick={() => dialog.current?.close()}>キャンセル</Button>
          {action}
        </div>
      </dialog>
    </>
  );
}
