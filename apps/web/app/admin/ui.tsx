import type { ReactNode } from "react";

export const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]";
const button = `inline-flex cursor-pointer items-center justify-center rounded-lg text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`;

export const primaryButton = `${button} min-h-10 border-0 bg-[#111111] px-5 text-sm text-white hover:bg-[#333]`;
export const secondaryButton = `${button} min-h-9 border border-[#d4d4d4] bg-white px-3.5 hover:bg-[#f5f5f5]`;
export const textButton = `inline-flex min-h-8 cursor-pointer items-center rounded-lg px-2.5 text-[13px] text-[#555555] hover:bg-[#eeeeee] ${focusRing}`;
export const inputClass =
  "min-h-10 w-full rounded-lg border border-[#d4d4d4] bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#111111] aria-[invalid=true]:border-[#C2341F]";
export const errorText = "text-xs text-[#B42A16]";

export function StudioMark() {
  return (
    <div
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111111] text-sm font-bold text-white"
    >
      S
    </div>
  );
}

export function Card({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-xl border border-[#e5e5e5] bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="m-0 text-[15px] font-bold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// The top of an edit screen: its name, whether something is unsaved, and the button that saves it.
// Render it inside the screen's form.
export function PageHeader({ title, dirty, saving, disabled }: { title: string; dirty: boolean; saving: boolean; disabled: boolean }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="m-0 text-[22px] font-bold">{title}</h1>
      <div className="flex items-center gap-3">
        <div aria-live="polite" className="text-[13px] text-[#666666]">
          {dirty ? <span>未保存の変更があります</span> : null}
        </div>
        <button type="submit" disabled={saving || disabled} className={primaryButton}>
          {saving ? "保存しています…" : "保存する"}
        </button>
      </div>
    </header>
  );
}

// A round preset in a color choice.
export function ColorSwatch({ color, label, selected, onSelect }: { color: string; label: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      style={{ background: color }}
      className={`size-9 cursor-pointer rounded-full border border-[#e5e5e5] aria-pressed:ring-2 aria-pressed:ring-[#111111] aria-pressed:ring-offset-2 ${focusRing}`}
    />
  );
}
