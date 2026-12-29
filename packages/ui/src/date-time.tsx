// A month calendar, and fields for a date and for a date and time. Dates are "YYYY-MM-DD" and date-times
// "YYYY-MM-DDTHH:mm" wall-clock strings; the arithmetic is done in UTC, so the browser's time zone never
// comes into it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Field, Icon, IconButton, ICONS, Select } from "./index";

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
            onClick={() => {
              // Safari does not focus a clicked button.
              setCursor(day);
              if (can(day)) onSelect(day);
            }}
          >
            {i + 1}
          </Button>
        ))}
      </div>
    </div>
  );
}

const two = (n: number) => String(n).padStart(2, "0");
const options = (length: number) => Array.from({ length }, (_, i) => <option key={i}>{two(i)}</option>);
const HOURS = options(24);
const MINUTES = options(60);

// "2027-01-10T20:00" -> "2027/1/10（日）20:00", and a date alone the same without the time
function written(at: string) {
  const [date, time = ""] = at.split("T") as [string, string?];
  const [year, month, day] = date.split("-").map(Number);
  return `${year}/${month}/${day}（${weekday(date)}）${time}`;
}

type DateFieldProps = {
  id?: string;
  // Names the field as its error key does.
  name: string;
  label: string;
  value?: string;
  onChange: (value: string | undefined) => void;
  now: string;
  // Days before its day cannot be picked. The time of day is left to whoever checks the value.
  min?: string;
  placeholder?: string;
  errors?: string[];
};

// A date, sent with the form it is in. Empty when there is none.
export function DateField(props: DateFieldProps) {
  return (
    <>
      <input type="hidden" name={props.name} value={props.value ?? ""} />
      <PickerField {...props} onSelect={props.onChange} closeOnSelect />
    </>
  );
}

type DateTimeFieldProps = DateFieldProps & {
  // "HH:mm", the time a day gets when it is picked first.
  defaultTime: string;
};

export function DateTimeField({ defaultTime, ...props }: DateTimeFieldProps) {
  const { value, onChange } = props;
  const day = value?.slice(0, 10);
  const time = value?.slice(11) ?? defaultTime;
  return (
    <PickerField {...props} onSelect={(next) => onChange(`${next}T${time}`)}>
      <div className="ui-date-time">
        <Select aria-label="時" value={time.slice(0, 2)} disabled={!day} onChange={(e) => onChange(`${day}T${e.target.value}:${time.slice(3)}`)}>
          {HOURS}
        </Select>
        <span aria-hidden="true">時</span>
        <Select aria-label="分" value={time.slice(3)} disabled={!day} onChange={(e) => onChange(`${day}T${time.slice(0, 2)}:${e.target.value}`)}>
          {MINUTES}
        </Select>
        <span aria-hidden="true">分</span>
      </div>
    </PickerField>
  );
}

type PickerFieldProps = DateFieldProps & {
  onSelect: (day: string) => void;
  // The day is all there is to pick, so picking it, or none, is the end of it.
  closeOnSelect?: boolean;
  // What stands under the month.
  children?: ReactNode;
};

function PickerField({ id, name, label, value, onChange, now, min, placeholder = "指定なし", errors, onSelect, closeOnSelect, children }: PickerFieldProps) {
  const inputId = id ?? name;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const tabStop = () => panel.current!.querySelector<HTMLElement>('[data-day][tabindex="0"]');
  const close = () => {
    setOpen(false);
    control.current!.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const box = panel.current!;
    // Moved left as far as it takes to stay inside the card it is in, and on the screen.
    const place = () => {
      box.style.left = "0px";
      const card = root.current!.closest(".ui-card")?.getBoundingClientRect().right ?? Infinity;
      const edge = Math.min(card, document.documentElement.clientWidth) - 8;
      box.style.left = `${Math.min(0, edge - box.getBoundingClientRect().right)}px`;
    };
    place();
    window.addEventListener("resize", place);
    box.scrollIntoView({ block: "nearest" });
    // A month with no day to pick has only its arrows.
    (tabStop() ?? box.querySelector<HTMLElement>("button:not(:disabled)"))!.focus({ preventScroll: true });
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (target: EventTarget | null) => !root.current!.contains(target as Node);
    // A drag that starts in the panel and ends outside it also ends in a click out there.
    let pressedOutside = true;
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = outside(event.target);
    };
    // On click, not on press, and without stopping it: it still does what it was aimed at.
    const onClick = (event: MouseEvent) => {
      if (pressedOutside && outside(event.target)) setOpen(false);
      pressedOutside = true;
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      // Pressing a blank part of the panel leaves the focus on the body.
      if (event.key !== "Escape" || event.isComposing || (outside(event.target) && event.target !== document.body)) return;
      close();
    };
    // Captured, so the target is still in the page when it is checked.
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={root}
      // Tabbing on leaves the panel, which would cover what comes next.
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Field
        id={inputId}
        label={label}
        errors={errors}
        control={(tie) => (
          <div className="ui-date">
            <Button
              variant="bare"
              ref={control}
              {...tie}
              // The label names the button, so what it shows has to be said as its description.
              aria-describedby={[`${inputId}-value`, tie["aria-describedby"]].filter(Boolean).join(" ")}
              className="ui-input ui-date-control"
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <span id={`${inputId}-value`} className={value ? "ui-truncate" : "ui-date-empty"}>
                {value ? written(value) : placeholder}
              </span>
              <Icon d={ICONS.calendar} />
            </Button>
            {open ? (
              <div ref={panel} role="dialog" aria-label={`${label}を選ぶ`} className="ui-date-panel">
                <MonthGrid
                  selected={value?.slice(0, 10)}
                  initial={(value ?? min ?? now).slice(0, 10)}
                  min={min?.slice(0, 10)}
                  today={now.slice(0, 10)}
                  onSelect={(next) => {
                    onSelect(next);
                    if (closeOnSelect) close();
                  }}
                />
                {children}
                <div className="ui-date-foot">
                  {value ? (
                    <Button
                      variant="text"
                      onClick={() => {
                        // This button goes away with the value.
                        if (closeOnSelect) close();
                        else tabStop()?.focus();
                        onChange(undefined);
                      }}
                    >
                      指定なしにする
                    </Button>
                  ) : null}
                  <Button onClick={close}>{closeOnSelect ? "閉じる" : "完了"}</Button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      />
    </div>
  );
}
