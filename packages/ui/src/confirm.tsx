import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "./index.tsx";

type AlertDialogProps = {
  title: string;
  /** The button that goes ahead. */
  action: ReactNode;
  /** For when "キャンセル" could be read as the action itself. */
  dismiss?: string;
  /** What will be lost. */
  children?: ReactNode;
};

/** Asks before something that cannot be undone, for as long as it is rendered. `onClose` also hears of the Escape key. */
export function AlertDialog({ onClose, title, action, dismiss = "キャンセル", children }: AlertDialogProps & { onClose: () => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onClose={onClose} role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={children ? `${id}-text` : undefined} className="ui-dialog">
      <h2 id={`${id}-title`} className="ui-card-title">{title}</h2>
      {children && <p id={`${id}-text`} className="ui-dialog-text">{children}</p>}
      <div className="ui-dialog-foot">
        {/* First, so that it has the focus when the dialog opens. */}
        <Button onClick={() => dialog.current?.close()}>{dismiss}</Button>
        {action}
      </div>
    </dialog>
  );
}

/** An `AlertDialog` with the control that opens it. */
export function ConfirmDialog({ trigger, ...rest }: AlertDialogProps & { trigger: (open: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {trigger(() => setOpen(true))}
      {open && <AlertDialog onClose={() => setOpen(false)} {...rest} />}
    </>
  );
}
