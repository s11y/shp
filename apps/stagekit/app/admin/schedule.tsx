import { Button, Icon, ICONS, TextField } from "@shp/ui";
import type { FieldErrors } from "@shp/ui/flash";
import { useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { blockState } from "../../src/domain/schedule";
import { RowChip } from "./open-in-browser";

// The studio's time when the editor was loaded, and what its time zone is called.
export type StudioClock = { now: string; zoneName: string };

type Period = { showFrom?: string; showUntil?: string };

// "2027-01-10T20:00" -> "1/10 20:00", with the year when it is not this one.
function shortTime(at: string, now: string): string {
  const [date, time] = at.split("T") as [string, string];
  const [year, month, day] = date.split("-").map(Number);
  return `${date.slice(0, 4) === now.slice(0, 4) ? "" : `${year}/`}${month}/${day} ${time}`;
}

function periodLabel(period: Period, now: string): string | undefined {
  switch (blockState(period, now)) {
    case "upcoming":
      return `${shortTime(period.showFrom!, now)} から`;
    case "shown":
      return period.showUntil && `${shortTime(period.showUntil, now)} まで`;
    case "ended":
      return "終了";
  }
}

// The collapsed row's second line, led by where the block is in its period.
export function scheduleSubtitle(period: Period, now: string, subtitle: ReactNode): ReactNode {
  const label = periodLabel(period, now);
  if (!label) return subtitle;
  return (
    <span className="flex items-center gap-1.5">
      <RowChip>{label}</RowChip>
      <span className="truncate">{subtitle}</span>
    </span>
  );
}

// A date without its time reads as an empty value, which would save as no limit and publish at once.
export const unfinishedPeriodInput = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')].find((input) => input.validity.badInput);

export function ScheduleFields({
  period,
  path,
  name,
  errors,
  zoneName,
  onChange,
  children,
}: {
  period: Period;
  path: string;
  name: string;
  errors: FieldErrors;
  zoneName: string;
  onChange: (change: Period) => void;
  // The row's other add buttons, to stand in one line with this one.
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(() =>
    (["showFrom", "showUntil"] as const).some((field) => period[field] !== undefined || errors[`${path}.${field}`]),
  );
  const root = useRef<HTMLDivElement>(null);
  const hint = useId();
  const show = (next: boolean) => {
    // At once, to move focus to what takes this button's place.
    flushSync(() => {
      setOpen(next);
      if (!next) onChange({ showFrom: undefined, showUntil: undefined });
    });
    root.current!.querySelector<HTMLElement>(next ? "input" : "[data-add-schedule]")!.focus();
  };
  const field = (key: keyof Period, label: string) => (
    <TextField
      name={`${path}.${key}`}
      label={label}
      type="datetime-local"
      value={period[key] ?? ""}
      onChange={(e) => onChange({ [key]: e.target.value || undefined })}
      errors={errors[`${path}.${key}`]}
    />
  );
  return (
    <div ref={root} className="contents">
      {open ? (
        <div role="group" aria-label={`${name}の表示期間`} aria-describedby={hint} className="flex flex-col items-start gap-2 self-stretch">
          <div className="flex flex-wrap gap-4 self-stretch *:min-w-52 *:flex-1">
            {field("showFrom", "表示開始")}
            {field("showUntil", "表示終了")}
          </div>
          <p id={hint} className="ui-hint">
            {zoneName}の時刻です
          </p>
          {/* Pulled left by its own padding, so that its text lines up with the labels. */}
          <Button variant="text" className="-ml-2.5" onClick={() => show(false)}>
            表示期間を消す
          </Button>
        </div>
      ) : null}
      <div role="group" aria-label={`${name}に追加`} className="flex flex-wrap gap-2 empty:hidden">
        {children}
        {open ? null : (
          <Button data-add-schedule onClick={() => show(true)}>
            <Icon d={ICONS.plus} />
            表示期間
          </Button>
        )}
      </div>
    </div>
  );
}
