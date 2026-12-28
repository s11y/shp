import { Button, CheckField, IconButton, ICONS, Select } from "@shp/ui";
import { useState } from "react";
import type { Range } from "../src/slots";
import { clock, WEEKDAYS } from "../src/time";

const STEP = 30;
const TIMES = Array.from({ length: (24 * 60) / STEP + 1 }, (_, i) => i * STEP);
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];

/** The open hours of each weekday, sent as JSON in the field `hours`. */
export function HoursEditor({ initial }: { initial: Range[][] }) {
  const [hours, setHours] = useState(initial);
  const setDay = (day: number, ranges: Range[]) => setHours(hours.map((h, i) => (i === day ? ranges : h)));
  const copyToWeekdays = (day: number) => setHours(hours.map((h, i) => (i >= 1 && i <= 5 ? hours[day]! : h)));

  return (
    <fieldset className="hours">
      <legend className="ui-sr-only">受け付ける時間帯</legend>
      <input type="hidden" name="hours" value={JSON.stringify(hours)} />
      {MONDAY_FIRST.map((day) => {
        const ranges = hours[day]!;
        const lastEnd = ranges.at(-1)?.to ?? 10 * 60;
        const change = (index: number, patch: Partial<Range>) => setDay(day, ranges.map((r, i) => {
          if (i !== index) return r;
          const next = { ...r, ...patch };
          return next.from < next.to ? next : { from: next.from, to: Math.min(next.from + 60, 24 * 60) };
        }));
        return (
          <div key={day} className="hours-day">
            <CheckField label={WEEKDAYS[day]} checked={ranges.length > 0} onChange={(e) => setDay(day, e.target.checked ? [{ from: 600, to: 1080 }] : [])} />
            <div className="ranges">
              {ranges.length === 0 && <span className="ui-hint">受け付けない</span>}
              {ranges.map((r, i) => (
                <span key={i} className="range">
                  <Select aria-label={`${WEEKDAYS[day]}曜の開始`} value={r.from} onChange={(e) => change(i, { from: Number(e.target.value) })}>
                    {TIMES.slice(0, -1).map((t) => <option key={t} value={t}>{clock(t)}</option>)}
                  </Select>
                  〜
                  <Select aria-label={`${WEEKDAYS[day]}曜の終了`} value={r.to} onChange={(e) => change(i, { to: Number(e.target.value) })}>
                    {TIMES.filter((t) => t > r.from).map((t) => <option key={t} value={t}>{clock(t)}</option>)}
                  </Select>
                  {ranges.length > 1 && <IconButton variant="text" icon={ICONS.close} label="この時間帯を消す" onClick={() => setDay(day, ranges.filter((_, j) => j !== i))} />}
                </span>
              ))}
            </div>
            {ranges.length > 0 && (
              <div className="hours-tools">
                {ranges.length < 6 && lastEnd < 23 * 60 && (
                  <Button variant="text" onClick={() => setDay(day, [...ranges, { from: lastEnd + 60, to: Math.min(lastEnd + 120, 24 * 60) }])}>時間帯を足す</Button>
                )}
                {day === 1 && <Button variant="text" onClick={() => copyToWeekdays(day)}>平日すべてに写す</Button>}
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
