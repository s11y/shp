import { Button, CheckField, Empty, ErrorNote, TextArea, TextField } from "@shp/ui";
import { MonthGrid } from "@shp/ui/date-time";
import { useEffect, useRef, useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm, required, text } from "../../src/form";
import { googleClient, syncBookings } from "../../src/google-sync";
import { openSlots, overlaps } from "../../src/slots";
import { book, bookingById, loadBusy, pageBySlug } from "../../src/store";
import { formatDate, formatRange, formatTime, isoDate, MINUTE, type Interval } from "../../src/time";
import { clearGuestBusy, loadGuestBusy } from "../guest-busy";
import type { Route } from "./+types/book";

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const page = (await pageBySlug(env.DB, params.slug)) ?? notFound();
  const now = Date.now();
  const slots = page.isOpen ? openSlots(page.rules, await loadBusy(env, page.hostId, now), now) : [];
  const { title, description, hostName, isOpen, rules } = page;
  // A meeting URL is for people who have booked.
  const place = page.location.startsWith("https://") ? "オンライン" : page.location;
  const googleError = CONNECT_ERRORS.get(new URL(request.url).searchParams.get("google") ?? "");
  // The booking takes this id, so sending the same form twice makes one booking.
  return { slug: page.slug, canConnect: googleClient(env) !== null, googleError, title, description, place, hostName, isOpen, durationMin: rules.durationMin, slots, now, bookingId: crypto.randomUUID() };
}

// Fixed texts: what stands in the query is never shown.
const CONNECT_ERRORS = new Map([
  ["state", "Google との連携を確認できませんでした。もう一度お試しください。"],
  ["denied", "Google で許可されなかったため、連携しませんでした。"],
  ["scope", "Google で許可されなかったため、連携しませんでした。"],
  ["failed", "Google カレンダーを読み込めませんでした。時間をおいて、もう一度お試しください。"],
]);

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

export default function Book({ loaderData: p, actionData }: Route.ComponentProps) {
  const [pickedDay, setPickedDay] = useState<string>();
  const [pickedSlot, setPickedSlot] = useState<number>();
  // Null until the guest has connected their calendar.
  const [guestBusy, setGuestBusy] = useState<Interval[] | null>(null);
  const [onlyFree, setOnlyFree] = useState(true);
  const sending = useNavigation().state !== "idle";
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  // After the first draw, which has to match what the server drew.
  useEffect(() => setGuestBusy(loadGuestBusy()), []);

  const mine = new Set(guestBusy ? p.slots.filter((start) => guestBusy.some((b) => overlaps(b, { start, end: start + p.durationMin * MINUTE }))) : []);
  const slots = onlyFree ? p.slots.filter((s) => !mine.has(s)) : p.slots;
  const days = new Set(slots.map(isoDate));
  const day = pickedDay !== undefined && days.has(pickedDay) ? pickedDay : [...days][0];
  const times = slots.filter((s) => isoDate(s) === day);
  const today = isoDate(p.now);
  // Fresh slots arrive after a refused booking, so a time that is gone drops its selection.
  const slot = pickedSlot !== undefined && slots.includes(pickedSlot) ? pickedSlot : undefined;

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
      {p.slots.length === 0 ? (
        <Empty>{p.isOpen ? "いま選べる時間がありません。" : "この予約ページは受付を止めています。"}{p.hostName}さんに直接ご連絡ください。</Empty>
      ) : (
        <>
          <div ref={errorRef}><ErrorNote>{actionData?.error}</ErrorNote></div>
          <ErrorNote>{!guestBusy && p.googleError}</ErrorNote>
          {guestBusy ? (
            <div className="actions">
              <CheckField label="自分も空いている時間だけ" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
              <Button variant="text" onClick={() => { clearGuestBusy(); setGuestBusy(null); }}>連携をやめる</Button>
            </div>
          ) : p.canConnect && (
            <form method="post" action="/google" className="actions">
              <input type="hidden" name="slug" value={p.slug} />
              <Button type="submit">自分の Google カレンダーと合わせる</Button>
              <span className="ui-hint">読むのは予定のある時間だけです。{p.hostName}さんには伝わりません</span>
            </form>
          )}
          <div className="ui-card picker">
            <MonthGrid
              // Opens again at the first day there is to pick when that changes.
              key={`${guestBusy !== null}-${onlyFree}`}
              selected={day}
              initial={day ?? today}
              min={today}
              max={isoDate(p.slots.at(-1)!)}
              selectable={(d) => days.has(d)}
              unselectableNote="空きなし"
              onSelect={(d) => { setPickedDay(d); setPickedSlot(undefined); }}
            />
            <section aria-label="時間">
              <h2 className="ui-card-title">{times[0] === undefined ? "どちらも空いている時間がありません" : formatDate(times[0])}</h2>
              <div className="times">
                {times.map((s) => (
                  <Button variant="bare" key={s} className="time" data-mine={mine.has(s) || undefined} title={mine.has(s) ? "自分の予定があります" : undefined} aria-label={mine.has(s) ? `${formatTime(s)} 自分の予定あり` : undefined} aria-pressed={s === slot} onClick={() => setPickedSlot(s)}>{formatTime(s)}</Button>
                ))}
              </div>
              <p className="ui-hint">時刻は日本時間です{times.some((s) => mine.has(s)) && "。点線は自分の予定がある時間です"}</p>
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
