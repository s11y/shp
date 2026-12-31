import { Button } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { CopyButton } from "@shp/ui/copy";
import { Form } from "react-router";
import { notFound } from "../../src/form";
import { syncBookings } from "../../src/google-sync";
import { bookingById, cancelBooking } from "../../src/store";
import { formatRange } from "../../src/time";
import { AddToCalendar, Place } from "../ui";
import type { Route } from "./+types/booking";

// The guest's own link. A booking made from a poll belongs to the whole group, so it has no such page.
export async function loader({ params, context: { env } }: Route.LoaderArgs) {
  const b = await bookingById(env.DB, params.id);
  if (!b || b.pollId) notFound();
  return { id: b.id, title: b.title, hostName: b.hostName, location: b.location, start: b.start, end: b.end, cancelled: b.cancelledAt !== null, past: b.end < Date.now() };
}

export async function action({ params, context: { env, ctx } }: Route.ActionArgs) {
  const b = await bookingById(env.DB, params.id);
  if (!b || b.pollId) notFound();
  await cancelBooking(env.DB, b.id, Date.now());
  ctx.waitUntil(syncBookings(env, b.hostId));
  return null;
}

export default function Booking({ loaderData: b }: Route.ComponentProps) {
  return (
    <main className="guest narrow">
      <title>{b.title}</title>
      <p className="eyebrow">{b.hostName}さんとの予定</p>
      <h1 className="ui-title">{b.cancelled ? "予定を取り消しました" : "予定が決まりました"}</h1>
      <div className="ui-card ticket" data-cancelled={b.cancelled}>
        <strong>{formatRange(b)}</strong>
        <span>{b.title}</span>
        {b.location && !b.cancelled && <span><Place value={b.location} /></span>}
      </div>
      {!b.cancelled && (
        <>
          <AddToCalendar event={{ ...b, title: `${b.title}（${b.hostName}）`, description: "" }} icsPath={`/r/${b.id}/event.ics`} />
          <p className="ui-hint">確認メールは届きません。あとで見直すときのために、このページの URL を保存してください。</p>
          <div className="actions">
            <CopyButton label="この URL をコピー" path={`/r/${b.id}`} />
            {!b.past && (
              <Form method="post">
                <ConfirmDialog
                  title="この予定を取り消しますか？"
                  dismiss="戻る"
                  trigger={(open) => <Button variant="danger" onClick={open}>予定を取り消す</Button>}
                  action={<Button type="submit" variant="destroy">取り消す</Button>}
                />
              </Form>
            )}
          </div>
        </>
      )}
    </main>
  );
}
