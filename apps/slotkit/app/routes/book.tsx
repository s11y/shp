import { Button, Empty, ErrorNote, IconButton, ICONS, TextArea, TextField } from "@shp/ui";
import { useEffect, useRef, useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm, required, text } from "../../src/form";
import { syncBookings } from "../../src/google-sync";
import { openSlots } from "../../src/slots";
import { book, bookingById, loadBusy, pageBySlug } from "../../src/store";
import { DAY, dayOfMonth, formatDate, formatMonth, formatRange, formatTime, MINUTE, startOfDay, startOfMonth, WEEKDAYS, weekday } from "../../src/time";
import type { Route } from "./+types/book";

export async function loader({ params, context: { env } }: Route.LoaderArgs) {
  const page = (await pageBySlug(env.DB, params.slug)) ?? notFound();
  const now = Date.now();
  const slots = page.isOpen ? openSlots(page.rules, await loadBusy(env, page.hostId, now), now) : [];
  const { title, description, hostName, isOpen, rules } = page;
  // A meeting URL is for people who have booked.
  const place = page.location.startsWith("https://") ? "オンライン" : page.location;
  // The booking takes this id, so sending the same form twice makes one booking.
  return { title, description, place, hostName, isOpen, durationMin: rules.durationMin, slots, now, bookingId: crypto.randomUUID() };
}

const Submission = z.object({
  bookingId: z.uuid(),
  start: z.coerce.number().int(),
  name: required("お名前", 80),
  email: z.email("メールアドレスの形を確認してください").max(200),
  note: text(1000),
});

export async function action({ request, params, context: { env, ctx } }: Route.ActionArgs) {
  const page = (await pageBySlug(env.DB, params.slug)) ?? notFound();
  const form = parseForm(Submission, await request.formData());
  if (!form.ok) return data({ error: form.error }, 400);
  const { bookingId, start, name, email, note } = form.data;
  const receipt = `/r/${bookingId}`;
  if (await bookingById(env.DB, bookingId)) return redirect(receipt);

  const now = Date.now();
  const free = page.isOpen && openSlots(page.rules, await loadBusy(env, page.hostId, now, MINUTE / 2), now).includes(start);
  const booked = free && (await book(env.DB, {
    id: bookingId, hostId: page.hostId, pageId: page.id, pollId: null, title: page.title, location: page.location,
    start, end: start + page.rules.durationMin * MINUTE, guestName: name, guestEmail: email, note,
  }, page.rules.bufferMin));
  if (booked) {
    ctx.waitUntil(syncBookings(env, page.hostId));
    return redirect(receipt);
  }
  // A twin of this request may have finished between the first look and the insert.
  if (await bookingById(env.DB, bookingId)) return redirect(receipt);
  return data({ error: "その時間はちょうど埋まってしまいました。別の時間を選んでください。" }, 409);
}

// A refused action means that this data is out of date, and React Router does not reload it after a 4xx by default.
export const shouldRevalidate = () => true;

function MonthPicker({ now, days, selected, onSelect }: { now: number; days: ReadonlySet<number>; selected: number | undefined; onSelect: (day: number) => void }) {
  const [month, setMonth] = useState(() => startOfMonth(selected ?? now));
  const next = startOfMonth(month, 1);
  const cells = Array.from({ length: Math.round((next - month) / DAY) }, (_, i) => month + i * DAY);
  const last = Math.max(...days, now);
  return (
    <div className="month">
      <div className="month-head">
        <IconButton variant="text" icon={ICONS.left} label="前の月" disabled={month <= now} onClick={() => setMonth(startOfMonth(month, -1))} />
        <strong aria-live="polite">{formatMonth(month)}</strong>
        <IconButton variant="text" icon={ICONS.right} label="次の月" disabled={next > last} onClick={() => setMonth(next)} />
      </div>
      <div className="month-grid">
        {WEEKDAYS.map((w) => <span key={w} className="weekday" aria-hidden>{w}</span>)}
        {cells.map((day, i) => (
          <Button
            variant="bare"
            key={day}
            className="day"
            style={i === 0 ? { gridColumnStart: weekday(day) + 1 } : undefined}
            disabled={!days.has(day)}
            aria-pressed={day === selected}
            aria-label={`${formatDate(day)}${days.has(day) ? "" : " 空きなし"}`}
            onClick={() => onSelect(day)}
          >
            {dayOfMonth(day)}
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function Book({ loaderData: p, actionData }: Route.ComponentProps) {
  const [pickedDay, setPickedDay] = useState<number>();
  const [pickedSlot, setPickedSlot] = useState<number>();
  const sending = useNavigation().state !== "idle";
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  const days = new Set(p.slots.map(startOfDay));
  const day = pickedDay !== undefined && days.has(pickedDay) ? pickedDay : [...days][0];
  // Fresh slots arrive after a refused booking, so a time that is gone drops its selection.
  const slot = pickedSlot !== undefined && p.slots.includes(pickedSlot) ? pickedSlot : undefined;

  useEffect(() => {
    if (slot !== undefined) formRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [slot]);
  useEffect(() => {
    if (actionData) errorRef.current?.scrollIntoView({ block: "center" });
  }, [actionData]);

  return (
    <main className="guest wide">
      <title>{`${p.title} | ${p.hostName}`}</title>
      <header className="page-head">
        <p className="eyebrow">{p.hostName}</p>
        <h1 className="ui-title">{p.title}</h1>
        <p className="meta">{p.durationMin}分{p.place && `・${p.place}`}</p>
        {p.description && <p className="prewrap">{p.description}</p>}
      </header>
      {day === undefined ? (
        <Empty>{p.isOpen ? "いま選べる時間がありません。" : "この予約ページは受付を止めています。"}{p.hostName}さんに直接ご連絡ください。</Empty>
      ) : (
        <>
          <div ref={errorRef}><ErrorNote>{actionData?.error}</ErrorNote></div>
          <div className="ui-card picker">
            <MonthPicker now={p.now} days={days} selected={day} onSelect={(d) => { setPickedDay(d); setPickedSlot(undefined); }} />
            <section aria-label="時間">
              <h2 className="ui-card-title">{formatDate(day)}</h2>
              <div className="times">
                {p.slots.filter((s) => startOfDay(s) === day).map((s) => (
                  <Button variant="bare" key={s} className="time" aria-pressed={s === slot} onClick={() => setPickedSlot(s)}>{formatTime(s)}</Button>
                ))}
              </div>
              <p className="ui-hint">時刻は日本時間です</p>
            </section>
          </div>
          {slot !== undefined && (
            <Form method="post" className="ui-card" ref={formRef}>
              <h2 className="ui-card-title">{formatRange({ start: slot, end: slot + p.durationMin * MINUTE })}</h2>
              <input type="hidden" name="start" value={slot} />
              <input type="hidden" name="bookingId" value={p.bookingId} />
              <TextField name="name" label="お名前" required maxLength={80} autoComplete="name" />
              <TextField name="email" label="メールアドレス" hint={`${p.hostName}さんからの連絡に使います`} type="email" required maxLength={200} autoComplete="email" />
              <TextArea name="note" label="伝えておきたいこと（任意）" rows={3} maxLength={1000} />
              <Button type="submit" variant="primary" className="large" disabled={sending}>{sending ? "確定しています…" : "この時間で確定する"}</Button>
            </Form>
          )}
        </>
      )}
    </main>
  );
}
