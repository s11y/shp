import { Button, Card, EmptyState, ICONS, IconButton, PageHead, Row, RowMain, Rows } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { Form } from "react-router";
import { syncBookings } from "../../src/google-sync";
import { requireAdmin } from "../../src/host";
import { allUpcomingBookings, bookingById, cancelBooking, closePage, listAllPages } from "../../src/store";
import { formatRange } from "../../src/time";
import { ListPager, wantedPage } from "../list-pager";
import type { Route } from "./+types/admin.team";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireAdmin(request, env);
  const [pages, bookings] = await Promise.all([
    listAllPages(env.DB, wantedPage(request, "pages")),
    allUpcomingBookings(env.DB, Date.now(), wantedPage(request, "bookings")),
  ]);
  return {
    pages: { ...pages, items: pages.items.map(({ id, slug, title, hostName, isOpen }) => ({ id, slug, title, hostName, isOpen })) },
    bookings: { ...bookings, items: bookings.items.map(({ id, start, end, title, hostName, guestName, guestEmail }) => ({ id, start, end, title, hostName, guestName, guestEmail })) },
  };
}

export async function action({ request, context: { env, ctx } }: Route.ActionArgs) {
  await requireAdmin(request, env);
  const form = await request.formData();
  const close = form.get("close");
  const cancel = form.get("cancel");
  if (typeof close === "string") await closePage(env.DB, close);
  if (typeof cancel === "string") {
    await cancelBooking(env.DB, cancel, Date.now());
    // The booking's host, not the admin who cancels it.
    const booking = await bookingById(env.DB, cancel);
    if (booking) ctx.waitUntil(syncBookings(env, booking.hostId));
  }
  return null;
}

export default function Team({ loaderData: d }: Route.ComponentProps) {
  return (
    <>
      <PageHead title="全員の予定" />
      <p className="ui-hint">管理者だけに見える画面です。辞めた人の予約ページも、ここで受付を止められます。</p>
      <Card id="pages" title="予約ページ">
        {d.pages.items.length === 0 ? (
          <EmptyState icon={ICONS.calendar} title="予約ページはまだありません" hint="メンバーが予約ページを作ると、ここに並びます。" />
        ) : (
          <Rows>
            {d.pages.items.map((p) => (
              <Row wrap key={p.id}>
                <RowMain title={<a href={`/b/${p.slug}`}>{p.title}</a>} sub={`${p.hostName}・${p.isOpen ? "受付中" : "受付停止中"}`} />
                {p.isOpen && (
                  <Form method="post">
                    <ConfirmDialog
                      title={`${p.hostName}さんの「${p.title}」の受付を止めますか？`}
                      trigger={(open) => <Button variant="danger" onClick={open}>受付を止める</Button>}
                      action={<Button type="submit" variant="destroy" name="close" value={p.id}>止める</Button>}
                    >
                      決まっている予定は残ります。
                    </ConfirmDialog>
                  </Form>
                )}
              </Row>
            ))}
          </Rows>
        )}
        <ListPager list="pages" at={d.pages} />
      </Card>
      <Card id="bookings" title="今後の予定">
        {d.bookings.items.length === 0 ? (
          <EmptyState icon={ICONS.clock} title="今後の予定はまだありません" hint="メンバーの予定が決まると、ここに並びます。" />
        ) : (
          <Rows>
            {d.bookings.items.map((b) => (
              <Row wrap key={b.id}>
                <RowMain title={formatRange(b)}>
                  <span>{b.title}{b.guestName && <>・{b.guestName}さん（<a href={`mailto:${b.guestEmail}`}>{b.guestEmail}</a>）</>}</span>
                  <span className="ui-row-sub">担当：{b.hostName}</span>
                </RowMain>
                <Form method="post">
                  <ConfirmDialog
                    title={`${b.hostName}さんのこの予定を取り消しますか？`}
                    dismiss="戻る"
                    trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label={`${b.hostName}さんの ${formatRange(b)} の予定を取り消す`} title="予定を取り消す" onClick={open} />}
                    action={<Button type="submit" variant="destroy" name="cancel" value={b.id}>取り消す</Button>}
                  >
                    相手にも担当者にも通知されないので、別に連絡してください。
                  </ConfirmDialog>
                </Form>
              </Row>
            ))}
          </Rows>
        )}
        <ListPager list="bookings" at={d.bookings} />
      </Card>
    </>
  );
}
