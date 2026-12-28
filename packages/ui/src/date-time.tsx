// A month calendar. Dates are "YYYY-MM-DD" wall-clock strings; the arithmetic is done in UTC, so the
// browser's time zone never comes into it.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button, IconButton, ICONS } from "./index";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const DAY = 86_400_000;
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

// A bare date or month is read as UTC.
const weekday = (date: string) => WEEKDAYS[new Date(date).getUTCDay()]!;
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
function addMonths(month: string, months: number) {
  const date = new Date(month);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
}

type MonthGridProps = {
  selected?: string;
  // Its month is the one that opens first.
  initial: string;
  // Days outside these are disabled, and the months that hold none of the days inside cannot be turned to.
  min?: string;
  max?: string;
  today?: string;
  // A day inside the bounds that cannot be picked. The arrow keys still reach it, to say `unselectableNote`.
  selectable?: (day: string) => boolean;
  unselectableNote?: string;
  onSelect: (day: string) => void;
};

export function MonthGrid({ selected, initial, min, max, today, selectable, unselectableNote, onSelect }: MonthGridProps) {
  const [month, setMonth] = useState(() => initial.slice(0, 7));
  // Where the focus last was.
  const [cursor, setCursor] = useState<string>();
  const grid = useRef<HTMLDivElement>(null);
  // The day an arrow key moved to, to focus once its month is drawn.
  const wanted = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!wanted.current) return;
    grid.current!.querySelector<HTMLElement>(`[data-day="${wanted.current}"]`)!.focus();
    wanted.current = undefined;
  });

  const first = `${month}-01`;
  const length = (Date.parse(addMonths(month, 1)) - Date.parse(month)) / DAY;
  const days = Array.from({ length }, (_, i) => addDays(first, i));
  const inBounds = (day: string) => !(min && day < min) && !(max && day > max);
  const can = (day: string) => selectable?.(day) ?? true;
  const tabStop =
    [cursor, selected, initial].find((day) => day?.startsWith(month) && inBounds(day)) ?? days.find((day) => inBounds(day) && can(day)) ?? days.find(inBounds);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    const from = (event.target as HTMLElement).dataset.day;
    if (!step || !from || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const to = addDays(from, step);
    if (!inBounds(to)) return;
    wanted.current = to;
    setCursor(to);
    setMonth(to.slice(0, 7));
  };

  const [year, monthNumber] = month.split("-").map(Number);
  return (
    <div>
      <div className="ui-month-head">
        <IconButton variant="text" icon={ICONS.left} label="前の月" disabled={min !== undefined && month <= min.slice(0, 7)} onClick={() => setMonth(addMonths(month, -1))} />
        <strong aria-live="polite">{`${year}年${monthNumber}月`}</strong>
        <IconButton variant="text" icon={ICONS.right} label="次の月" disabled={max !== undefined && month >= max.slice(0, 7)} onClick={() => setMonth(addMonths(month, 1))} />
      </div>
      <div ref={grid} className="ui-month-grid" onKeyDown={onKeyDown}>
        {WEEKDAYS.map((w) => <span key={w} className="ui-weekday" aria-hidden="true">{w}</span>)}
        {days.map((day, i) => (
          <Button
            variant="bare"
            key={day}
            data-day={day}
            className="ui-day"
            style={i === 0 ? { gridColumnStart: new Date(day).getUTCDay() + 1 } : undefined}
            tabIndex={day === tabStop ? 0 : -1}
            disabled={!inBounds(day)}
            aria-disabled={!can(day) || undefined}
            aria-pressed={day === selected}
            aria-current={day === today ? "date" : undefined}
            aria-label={`${monthNumber}/${i + 1}(${weekday(day)})${can(day) ? "" : ` ${unselectableNote}`}`}
            onFocus={() => setCursor(day)}
            onClick={() => can(day) && onSelect(day)}
          >
            {i + 1}
          </Button>
        ))}
      </div>
    </div>
  );
}
