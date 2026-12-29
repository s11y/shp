import { Button, Icon, ICONS } from "@shp/ui";
import { DateTimeField } from "@shp/ui/date-time";
import type { FieldErrors } from "@shp/ui/flash";
import { useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { blockState } from "../../src/domain/schedule";
import { RowChip } from "./open-in-browser";

// The studio's time when the editor was loaded, and what its time zone is called.
export type StudioClock = { now: string; zoneName: string };

// Draws what adds the period, among other things. `addSchedule` is absent once the period is there.
export type ScheduleMenu = (addSchedule?: () => void) => ReactNode;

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

export function ScheduleFields({
  period,
  path,
  name,
  errors,
  clock,
  onChange,
  children,
}: {
  period: Period;
  path: string;
  name: string;
  errors: FieldErrors;
  clock: StudioClock;
  onChange: (change: Period) => void;
  // In place of the button that adds the period.
  children?: ScheduleMenu;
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
    root.current!.querySelector<HTMLElement>(next ? "[aria-haspopup]" : '[data-add="options"], [data-add-schedule]')!.focus();
  };
  const field = (key: keyof Period, label: string, defaultTime: string, min?: string) => (
    <DateTimeField
      name={`${path}.${key}`}
      label={label}
      value={period[key]}
      onChange={(value) => onChange({ [key]: value })}
      now={clock.now}
      min={min}
      defaultTime={defaultTime}
      errors={errors[`${path}.${key}`]}
    />
  );
  return (
    <div ref={root} className="contents">
      {open ? (
        <div role="group" aria-label={`${name}の表示期間`} aria-describedby={hint} className="flex flex-col items-start gap-2 self-stretch">
          <div className="flex flex-wrap gap-4 self-stretch *:min-w-52 *:flex-1">
            {field("showFrom", "表示開始", "00:00")}
            {field("showUntil", "表示終了", "23:59", period.showFrom)}
          </div>
          <p id={hint} className="ui-hint">
            {clock.zoneName}の時刻です
          </p>
          {/* Pulled left by its own padding, so that its text lines up with the labels. */}
          <Button variant="text" className="-ml-2.5" onClick={() => show(false)}>
            表示期間を消す
          </Button>
        </div>
      ) : null}
      {children ? (
        children(open ? undefined : () => show(true))
      ) : open ? null : (
        <Button data-add-schedule className="self-start" onClick={() => show(true)}>
          <Icon d={ICONS.plus} />
          表示期間
        </Button>
      )}
    </div>
  );
}
