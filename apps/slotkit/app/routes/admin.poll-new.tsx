import { Breadcrumb, Button, Card, ErrorNote, IconButton, ICONS, PageHead, SelectField, TextArea, TextField } from "@shp/ui";
import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { json, parseForm, required, text } from "../../src/form";
import { requireHost } from "../../src/host";
import { overlaps, suggestOptions } from "../../src/slots";
import { createPoll, loadBusy } from "../../src/store";
import { clock, DAY, dayOfMonth, formatMonth, formatRange, HOUR, MINUTE, startOfDay, WEEKDAYS, weekday, type Interval } from "../../src/time";
import type { Route } from "./+types/admin.poll-new";

const MAX_OPTIONS = 20;
const WEEKS = 9;

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  const now = Date.now();
  return { now, busy: await loadBusy(env, host.id, now) };
}

const Submission = z.object({
  title: required("タイトル", 80),
  description: text(1000),
  location: text(300),
  durationMin: z.coerce.number().int().min(30).max(240),
  options: json(z.array(z.number().int()).min(1, "候補を1つ以上選んでください").max(MAX_OPTIONS, `候補は${MAX_OPTIONS}個までです`)),
});

export async function action({ request, context: { env } }: Route.ActionArgs) {
  const host = await requireHost(request, env);
  const form = parseForm(Submission, await request.formData());
  if (!form.ok) return data({ error: form.error }, 400);
  const options = [...new Set(form.data.options)].sort((a, b) => a - b);
  const id = crypto.randomUUID();
  await createPoll(env.DB, { ...form.data, id, hostId: host.id, options });
  return redirect(`/admin/polls/${id}`);
}

const FIRST_HOUR = 8;
const LAST_HOUR = 22;
const ROW = 30 * MINUTE;
const ROWS = ((LAST_HOUR - FIRST_HOUR) * HOUR) / ROW;

/** One week, Monday first. Pressing an empty half hour adds an option there; pressing an option removes it. */
function WeekGrid({ now, busy, durationMin, options, onToggle }: { now: number; busy: Interval[]; durationMin: number; options: number[]; onToggle: (start: number) => void }) {
  const thisWeek = startOfDay(now) - ((weekday(now) + 6) % 7) * DAY;
  const [week, setWeek] = useState(0);
  const monday = thisWeek + week * 7 * DAY;
  const days = Array.from({ length: 7 }, (_, i) => monday + i * DAY);
  const box = (dayStart: number, i: Interval) => {
    const top = Math.max(0, (i.start - dayStart) / ROW);
    const bottom = Math.min(ROWS, (i.end - dayStart) / ROW);
    return { top: `calc(${top} * var(--row))`, height: `calc(${bottom - top} * var(--row))` };
  };
  return (
    <div className="week">
      <div className="month-head">
        <IconButton variant="text" icon={ICONS.left} label="前の週" disabled={week === 0} onClick={() => setWeek(week - 1)} />
        <strong aria-live="polite">{formatMonth(monday)}</strong>
        <IconButton variant="text" icon={ICONS.right} label="次の週" disabled={week === WEEKS - 1} onClick={() => setWeek(week + 1)} />
      </div>
      <div className="week-grid">
        <div className="gutter" aria-hidden>
          {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => <span key={i} style={{ top: `calc(${i * 2} * var(--row))` }}>{clock((FIRST_HOUR + i) * 60)}</span>)}
        </div>
        {days.map((day) => {
          const open = day + FIRST_HOUR * HOUR;
          const shown = { start: open, end: day + LAST_HOUR * HOUR };
          return (
            <div key={day} className="week-day">
              <div className="week-date" data-today={day === startOfDay(now)}>{WEEKDAYS[weekday(day)]}<b>{dayOfMonth(day)}</b></div>
              <div className="week-column">
                {Array.from({ length: ROWS }, (_, i) => {
                  const start = open + i * ROW;
                  return <Button variant="bare" key={start} className="cell" disabled={start < now} aria-label={`${formatRange({ start, end: start + durationMin * MINUTE })} を候補にする`} onClick={() => onToggle(start)} />;
                })}
                {busy.filter((b) => overlaps(b, shown)).map((b, i) => <div key={i} className="busy" style={box(open, b)} />)}
                {options.map((start) => ({ start, end: start + durationMin * MINUTE })).filter((o) => overlaps(o, shown)).map((o) => (
                  <Button variant="bare" key={o.start} className="option" style={box(open, o)} aria-label={`${formatRange(o)} を候補から外す`} onClick={() => onToggle(o.start)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="ui-hint">灰色は予定が入っている時間です。重ねて選ぶこともできます。</p>
    </div>
  );
}

export default function NewPoll({ loaderData: { now, busy }, actionData }: Route.ComponentProps) {
  const [durationMin, setDuration] = useState(60);
  const [options, setOptions] = useState<number[]>([]);
  const sending = useNavigation().state !== "idle";
  const toggle = (start: number) => setOptions(options.includes(start) ? options.filter((o) => o !== start) : [...options, start].sort((a, b) => a - b));
  return (
    <>
      <Breadcrumb current="候補を出す"><Link to="/admin">予定</Link></Breadcrumb>
      <Form method="post" className="stack">
        <input type="hidden" name="options" value={JSON.stringify(options)} />
        <PageHead title="候補を出す">
          <Button type="submit" variant="primary" disabled={sending || options.length === 0 || options.length > MAX_OPTIONS}>
            {options.length === 0 ? "候補を選んでください" : options.length > MAX_OPTIONS ? `候補は${MAX_OPTIONS}個までです` : `${options.length}個の候補でリンクを作る`}
          </Button>
        </PageHead>
        <ErrorNote>{actionData?.error}</ErrorNote>
        <Card title="基本情報">
          <TextField name="title" label="タイトル" hint="相手に見えます" required maxLength={80} placeholder="キックオフ打ち合わせ" />
          <div className="grid">
            <SelectField name="durationMin" label="長さ" value={durationMin} onChange={(e) => setDuration(Number(e.target.value))}>
                {[30, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m}分</option>)}
              </SelectField>
            <TextField name="location" label="場所（任意）" maxLength={300} placeholder="会議の URL や住所" />
          </div>
          <TextArea name="description" label="説明（任意）" rows={2} maxLength={1000} />
        </Card>
        <Card title="候補の時間" action={<Button onClick={() => setOptions(suggestOptions(durationMin, busy, now))}>空いている時間から5つ選ぶ</Button>}>
          {options.length > 0 && (
            <ul className="chips" aria-label="選んだ候補">
              {options.map((start) => (
                <li key={start}><Button variant="bare" className="chip" onClick={() => toggle(start)}>{formatRange({ start, end: start + durationMin * MINUTE })}<span aria-label="外す">×</span></Button></li>
              ))}
            </ul>
          )}
          <WeekGrid now={now} busy={busy} durationMin={durationMin} options={options} onToggle={toggle} />
        </Card>
      </Form>
    </>
  );
}
