import { Form } from "react-router";
import { requireAdmin } from "../../src/host";
import { allUpcomingBookings, cancelBooking, closePage, listAllPages } from "../../src/store";
import { formatRange } from "../../src/time";
import { Card } from "../ui";
import type { Route } from "./+types/admin.team";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireAdmin(request, env);
  const [pages, bookings] = await Promise.all([listAllPages(env.DB), allUpcomingBookings(env.DB, Date.now())]);
  return {
    pages: pages.map(({ id, slug, title, hostName, isOpen }) => ({ id, slug, title, hostName, isOpen })),
    bookings: bookings.map(({ id, start, end, title, hostName, guestName, guestEmail }) => ({ id, start, end, title, hostName, guestName, guestEmail })),
  };
}

export async function action({ request, context: { env } }: Route.ActionArgs) {
  await requireAdmin(request, env);
  const form = await request.formData();
  const close = form.get("close");
  const cancel = form.get("cancel");
  if (typeof close === "string") await closePage(env.DB, close);
  if (typeof cancel === "string") await cancelBooking(env.DB, cancel, Date.now());
  return null;
}

export default function Team({ loaderData: d }: Route.ComponentProps) {
  return (
    <>
      <h1>全員の予定</h1>
      <p className="hint">管理者だけに見える画面です。辞めた人の予約ページも、ここで受付を止められます。</p>
      <Card title="予約ページ">
        {d.pages.length === 0 ? <p className="empty">まだ誰も予約ページを作っていません。</p> : (
          <ul className="rows">
            {d.pages.map((p) => (
              <li key={p.id}>
                <div className="row-main">
                  <strong><a href={`/b/${p.slug}`}>{p.title}</a></strong>
                  <span className="hint">{p.hostName}・{p.isOpen ? "受付中" : "受付停止中"}</span>
                </div>
                {p.isOpen && (
                  <Form method="post" onSubmit={(e) => { if (!confirm(`${p.hostName}さんの「${p.title}」の受付を止めますか？ 決まっている予定は残ります。`)) e.preventDefault(); }}>
                    <button className="button danger" name="close" value={p.id}>受付を止める</button>
                  </Form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="これからの予定">
        {d.bookings.length === 0 ? <p className="empty">決まった予定がここに並びます。</p> : (
          <ul className="rows">
            {d.bookings.map((b) => (
              <li key={b.id}>
                <div className="row-main">
                  <strong>{formatRange(b)}</strong>
                  <span>{b.title}{b.guestName && <>・{b.guestName}さん（<a href={`mailto:${b.guestEmail}`}>{b.guestEmail}</a>）</>}</span>
                  <span className="hint">担当：{b.hostName}</span>
                </div>
                <Form method="post" onSubmit={(e) => { if (!confirm(`${b.hostName}さんのこの予定を取り消しますか？ 相手にも担当者にも通知されないので、別に連絡してください。`)) e.preventDefault(); }}>
                  <button className="button danger" name="cancel" value={b.id}>取り消す</button>
                </Form>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="hint">人の追加や、使えるアプリの変更は、オーナーか全体の管理者が<a href="/_gateway/members">メンバー画面</a>で行います。</p>
    </>
  );
}
