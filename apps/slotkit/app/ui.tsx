import { useEffect, useState, type ReactNode } from "react";
import { googleCalendarUrl, type CalendarEvent } from "../src/calendar-event";

export function Card({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card" aria-label={title}>
      <div className="card-head">
        <div><h2>{title}</h2>{hint && <p className="hint">{hint}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Tells the result of an action once, at the bottom of the screen. Each new `result` shows it again. */
export function SavedToast({ result }: { result: { saved: boolean } | undefined }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(result?.saved === true);
    const timer = setTimeout(() => setShown(false), 3500);
    return () => clearTimeout(timer);
  }, [result]);
  return <div role="status">{shown && <p className="toast">保存しました</p>}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export const ErrorNote = ({ children }: { children?: ReactNode }) => (children ? <p role="alert" className="error">{children}</p> : null);

/** Copies `text`, or the full URL of `path`. */
export function CopyButton({ label, ...source }: { label: string } & ({ text: string } | { path: string })) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText("text" in source ? source.text : new URL(source.path, location.href).href);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return (
    <button type="button" className="button" onClick={copy}>
      <span aria-live="polite">{{ idle: label, done: "コピーしました", failed: "コピーできませんでした" }[state]}</span>
    </button>
  );
}

export function Place({ value }: { value: string }) {
  return /^https:\/\//.test(value) ? <a href={value} rel="noreferrer">{value}</a> : <>{value}</>;
}

export function AddToCalendar({ event, icsPath }: { event: Omit<CalendarEvent, "id">; icsPath: string }) {
  return (
    <div className="actions">
      <a className="button primary" href={googleCalendarUrl(event)} target="_blank" rel="noreferrer">Google カレンダーに追加</a>
      <a className="button" href={icsPath} download="slotkit.ics">ほかのカレンダー（.ics）</a>
    </div>
  );
}
