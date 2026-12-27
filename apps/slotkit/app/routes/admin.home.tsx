import { Form, Link } from "react-router";
import { requireHost } from "../../src/host";
import { cancelBookingAsHost, listCalendars, listPages, listPolls, upcomingBookings } from "../../src/store";
import { formatRange, formatDate, formatTime } from "../../src/time";
import { CopyButton, Place } from "../ui";
import type { Route } from "./+types/admin.home";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const { id } = await requireHost(request, env);
  const [bookings, pages, polls, calendars] = await Promise.all([
    upcomingBookings(env.DB, id, Date.now()), listPages(env.DB, id), listPolls(env.DB, id), listCalendars(env.DB, id),
  ]);
  return { bookings, pages, polls, hasCalendar: calendars.length > 0, brokenCalendars: calendars.filter((c) => c.error).map((c) => c.name) };
}

export async function action({ request, context: { env } }: Route.ActionArgs) {
  const { id } = await requireHost(request, env);
  await cancelBookingAsHost(env.DB, id, String((await request.formData()).get("cancel")), Date.now());
  return null;
}

export default function AdminHome({ loaderData: d }: Route.ComponentProps) {
  return (
    <>
      {d.brokenCalendars.length > 0 && (
        <p className="notice warn">「{d.brokenCalendars.join("」「")}」を読み込めていません。前回読み込めた予定で空きを計算しています。<Link to="/admin/calendars">確認する</Link></p>
      )}
      {!d.hasCalendar && (
        <p className="notice">普段のカレンダーをつなぐと、予定が入っている時間を自動で外せます。<Link to="/admin/calendars">カレンダーをつなぐ</Link></p>
      )}
      <section>
        <div className="section-head">
          <div><h2>予約ページ</h2><p className="hint">空いている時間から、相手が選んでその場で決まります</p></div>
          <Link className="button primary" to="/admin/pages/new">予約ページを作る</Link>
        </div>
        {d.pages.length === 0 ? <p className="empty">1つ作ると、同じリンクを何度でも送れます。</p> : (
          <ul className="rows">
            {d.pages.map((p) => (
              <li key={p.id}>
                <Link to={`/admin/pages/${p.id}`} className="row-main"><strong>{p.title}</strong><span className="hint">{p.rules.durationMin}分・{p.isOpen ? "受付中" : "受付停止中"}</span></Link>
                <CopyButton label="リンクをコピー" path={`/b/${p.slug}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <div className="section-head">
          <div><h2>候補を出して聞く</h2><p className="hint">複数人の都合を ○ △ × で集めて、あなたが決めます</p></div>
          <Link className="button primary" to="/admin/polls/new">候補を出す</Link>
        </div>
        {d.polls.length === 0 ? <p className="empty">3人以上の打ち合わせや、飲み会の日程に向いています。</p> : (
          <ul className="rows">
            {d.polls.map((p) => (
              <li key={p.id}>
                <Link to={`/admin/polls/${p.id}`} className="row-main">
                  <strong>{p.title}</strong>
                  <span className="hint">{p.decidedStart === null ? `回答 ${p.answers}件` : `${formatDate(p.decidedStart)} ${formatTime(p.decidedStart)} に決定`}</span>
                </Link>
                <CopyButton label="リンクをコピー" path={`/p/${p.id}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2>これからの予定</h2>
        {d.bookings.length === 0 ? <p className="empty">決まった予定がここに並びます。</p> : (
          <ul className="rows">
            {d.bookings.map((b) => (
              <li key={b.id}>
                <div className="row-main">
                  <strong>{formatRange(b)}</strong>
                  <span>{b.title}{b.guestName && <>・{b.guestName}さん（<a href={`mailto:${b.guestEmail}`}>{b.guestEmail}</a>）</>}</span>
                  {b.location && <span className="hint"><Place value={b.location} /></span>}
                  {b.note && <span className="hint prewrap">{b.note}</span>}
                </div>
                <Form method="post" onSubmit={(e) => { if (!confirm("この予定を取り消しますか？ 相手には通知されないので、別に連絡してください。")) e.preventDefault(); }}>
                  <button className="button danger" name="cancel" value={b.id}>取り消す</button>
                </Form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
