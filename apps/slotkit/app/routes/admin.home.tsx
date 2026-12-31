import { Button, Card, Empty, ErrorNote, ICONS, Icon, IconButton, Notice, PageHead, Row, RowMain, Rows, buttonClass } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { CopyIconButton } from "@shp/ui/copy";
import { saved, useFlash } from "@shp/ui/flash";
import { useEffect, useState } from "react";
import { Form, Link, useSearchParams } from "react-router";
import { googleAccount, googleClient, isConnected, syncBookings } from "../../src/google-sync";
import { requireHost } from "../../src/host";
import { cancelBookingAsHost, listCalendars, listPages, listPolls, upcomingBookings } from "../../src/store";
import { formatRange, formatDate, formatTime } from "../../src/time";
import { Place } from "../ui";
import type { Route } from "./+types/admin.home";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const { id } = await requireHost(request, env);
  const [bookings, pages, polls, calendars, account] = await Promise.all([
    upcomingBookings(env.DB, id, Date.now()), listPages(env.DB, id), listPolls(env.DB, id), listCalendars(env.DB, id),
    googleClient(env) ? googleAccount(env.DB, id) : null,
  ]);
  const google = isConnected(account) ? account : null;
  const brokenCalendars = calendars.filter((c) => c.error).map((c) => c.name);
  if (google?.readError) brokenCalendars.unshift("Google カレンダー");
  return { bookings, pages, polls, hasCalendar: calendars.length > 0 || google !== null, brokenCalendars, unwritten: Boolean(google?.writeError) };
}

export async function action({ request, context: { env, ctx } }: Route.ActionArgs) {
  const { id } = await requireHost(request, env);
  await cancelBookingAsHost(env.DB, id, String((await request.formData()).get("cancel")), Date.now());
  ctx.waitUntil(syncBookings(env, id));
  return null;
}

/** Says that the screen before this one saved. The address loses its mark, so that reloading does not say it again. */
function useSavedFlash() {
  const [params, setParams] = useSearchParams();
  const [flash] = useState(() => (params.has("saved") ? saved().flash : undefined));
  useFlash(flash);
  useEffect(() => {
    if (flash) setParams({}, { replace: true });
  }, []);
}

const AddLink = ({ to, label }: { to: string; label: string }) => (
  <Link to={to} aria-label={label} title={label} className={buttonClass("secondary", true)}><Icon d={ICONS.plus} /></Link>
);

export default function AdminHome({ loaderData: d }: Route.ComponentProps) {
  useSavedFlash();
  return (
    <>
      <PageHead title="予定" />
      {d.brokenCalendars.length > 0 && (
        <ErrorNote>「{d.brokenCalendars.join("」「")}」を読み込めていません。<Link to="/admin/calendars">確認する</Link></ErrorNote>
      )}
      {d.unwritten && (
        <ErrorNote>Google カレンダーに、決まった予定を反映できていません。<Link to="/admin/calendars">確認する</Link></ErrorNote>
      )}
      {!d.hasCalendar && (
        <Notice>カレンダーがつながっていません。<Link to="/admin/calendars">つなぐ</Link></Notice>
      )}
      <Card title="予約ページ" action={<AddLink to="/admin/pages/new" label="予約ページ作成" />}>
        {d.pages.length === 0 ? <Empty>まだありません</Empty> : (
          <Rows>
            {d.pages.map((p) => (
              <Row key={p.id}>
                <Link to={`/admin/pages/${p.id}`} className="row-link"><RowMain title={p.title} sub={`${p.rules.durationMin}分・${p.isOpen ? "受付中" : "受付停止中"}`} /></Link>
                <CopyIconButton label={`「${p.title}」のリンクをコピー`} title="リンクをコピー" path={`/b/${p.slug}`} />
              </Row>
            ))}
          </Rows>
        )}
      </Card>
      <Card title="複数人の日程調整" action={<AddLink to="/admin/polls/new" label="候補を出す" />}>
        {d.polls.length === 0 ? <Empty>まだありません</Empty> : (
          <Rows>
            {d.polls.map((p) => (
              <Row key={p.id}>
                <Link to={`/admin/polls/${p.id}`} className="row-link">
                  <RowMain title={p.title} sub={p.decidedStart === null ? `回答 ${p.answers}件` : `${formatDate(p.decidedStart)} ${formatTime(p.decidedStart)} に決定`} />
                </Link>
                <CopyIconButton label={`「${p.title}」のリンクをコピー`} title="リンクをコピー" path={`/p/${p.id}`} />
              </Row>
            ))}
          </Rows>
        )}
      </Card>
      <Card title="これからの予定">
        {d.bookings.length === 0 ? <Empty>まだありません</Empty> : (
          <Rows>
            {d.bookings.map((b) => (
              <Row key={b.id}>
                <RowMain title={formatRange(b)}>
                  <span>{b.title}{b.guestName && <>・{b.guestName}さん（<a href={`mailto:${b.guestEmail}`}>{b.guestEmail}</a>）</>}</span>
                  {b.location && <span className="ui-row-sub"><Place value={b.location} /></span>}
                  {b.note && <span className="ui-row-sub prewrap">{b.note}</span>}
                </RowMain>
                <Form method="post">
                  <ConfirmDialog
                    title="この予定を取り消しますか？"
                    dismiss="戻る"
                    trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label={`${formatRange(b)} の予定を取り消す`} title="予定を取り消す" onClick={open} />}
                    action={<Button type="submit" variant="destroy" name="cancel" value={b.id}>取り消す</Button>}
                  >
                    相手には通知されないので、別に連絡してください。
                  </ConfirmDialog>
                </Form>
              </Row>
            ))}
          </Rows>
        )}
      </Card>
    </>
  );
}
