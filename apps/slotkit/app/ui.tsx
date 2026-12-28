import { Button, buttonClass } from "@shp/ui";
import { useState } from "react";
import { googleCalendarUrl, type CalendarEvent } from "../src/calendar-event";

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
    <Button onClick={copy}>
      <span aria-live="polite">{{ idle: label, done: "コピーしました", failed: "コピーできませんでした" }[state]}</span>
    </Button>
  );
}

export function Place({ value }: { value: string }) {
  return /^https:\/\//.test(value) ? <a href={value} rel="noreferrer">{value}</a> : <>{value}</>;
}

export function AddToCalendar({ event, icsPath }: { event: Omit<CalendarEvent, "id">; icsPath: string }) {
  return (
    <div className="actions">
      <a className={buttonClass("primary")} href={googleCalendarUrl(event)} target="_blank" rel="noreferrer">Google カレンダーに追加</a>
      <a className={buttonClass()} href={icsPath} download="slotkit.ics">ほかのカレンダー（.ics）</a>
    </div>
  );
}
