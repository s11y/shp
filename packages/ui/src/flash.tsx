import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./index.tsx";

// The result of an operator action, told once. Actions build it with `saved` or `rejected`.
export type Flash = { kind: "success" | "error"; text: string };

export type FieldErrors = Record<string, string[]>;

export const saved = () => ({
  ok: true as const,
  errors: {} as FieldErrors,
  flash: { kind: "success", text: "保存しました" } as Flash,
});

// `errors.form` is about no single field, so the toast says it. The others show next to their inputs.
export const rejected = (errors: FieldErrors) => ({
  ok: false as const,
  errors,
  flash: { kind: "error", text: errors.form?.join(" ") ?? "入力内容を確認してください。" } as Flash,
});

export const SUCCESS_MS = 3500;

const ShowFlash = createContext<(flash: Flash | null) => void>(() => {});

// A screen hands its action's flash to the layout. Leaving the screen takes the toast with it.
export function useFlash(flash: Flash | undefined) {
  const show = useContext(ShowFlash);
  useEffect(() => {
    if (flash) show(flash);
  }, [flash]);
  useEffect(() => () => show(null), []);
}

export function FlashProvider({ children }: { children: ReactNode }) {
  // The number makes a repeated message a new toast: announced again, with a fresh timer.
  const [shown, setShown] = useState<(Flash & { seq: number }) | null>(null);
  const seq = useRef(0);
  const show = useCallback((flash: Flash | null) => setShown(flash && { ...flash, seq: ++seq.current }), []);

  useEffect(() => {
    if (shown?.kind !== "success") return;
    const timer = setTimeout(() => setShown(null), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const message = shown ? <span key={shown.seq}>{shown.text}</span> : null;
  return (
    <ShowFlash value={show}>
      {children}
      {/* Always mounted: screen readers only announce changes inside a live region that already exists. */}
      <p role="status" className="ui-sr-only">
        {shown?.kind === "success" ? message : null}
      </p>
      <p role="alert" className="ui-sr-only">
        {shown?.kind === "error" ? message : null}
      </p>
      {shown ? <Toast key={shown.seq} flash={shown} onClose={() => setShown(null)} /> : null}
    </ShowFlash>
  );
}

// Bottom of the screen (right on desktop), clear of the save button in the page header.
function Toast({ flash, onClose }: { flash: Flash; onClose: () => void }) {
  return (
    <div data-flash={flash.kind} className={flash.kind === "error" ? "ui-toast ui-toast-error" : "ui-toast"}>
      <span aria-hidden="true">{flash.text}</span>
      <Button variant="bare" onClick={onClose} aria-label="通知を閉じる">×</Button>
    </div>
  );
}
