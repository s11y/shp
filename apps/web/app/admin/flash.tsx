import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { focusRing } from "./ui";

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
      <p role="status" className="sr-only">
        {shown?.kind === "success" ? message : null}
      </p>
      <p role="alert" className="sr-only">
        {shown?.kind === "error" ? message : null}
      </p>
      {shown ? <Toast key={shown.seq} flash={shown} onClose={() => setShown(null)} /> : null}
    </ShowFlash>
  );
}

// Bottom of the screen (right on desktop), clear of the save button in the page header.
function Toast({ flash, onClose }: { flash: Flash; onClose: () => void }) {
  const tone = flash.kind === "success" ? "border-[#111111] bg-[#111111] text-white" : "border-[#C2341F] bg-[#FDF1EE] text-[#B42A16]";
  return (
    <div
      data-flash={flash.kind}
      className={`fixed inset-x-4 z-50 mx-auto flex max-w-100 items-center gap-2 rounded-lg border py-1.5 pr-1.5 pl-4 text-[13px] font-semibold shadow-lg md:right-6 md:left-auto md:mx-0 motion-safe:transition motion-safe:duration-200 motion-safe:starting:opacity-0 bottom-4 md:bottom-6 ${tone}`}
    >
      <span aria-hidden="true" className="min-w-0 flex-1 py-1">
        {flash.text}
      </span>
      <button type="button" onClick={onClose} aria-label="通知を閉じる" className={`size-8 shrink-0 cursor-pointer rounded-md text-base hover:opacity-70 ${focusRing} focus-visible:outline-current`}>
        ×
      </button>
    </div>
  );
}
