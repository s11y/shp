import { data, Form, useNavigation } from "react-router";
import { z } from "zod";
import { parseForm, required } from "../../src/form";
import { requireHost } from "../../src/host";
import { addCalendar, listCalendars, removeCalendar } from "../../src/store";
import { formatDate, formatTime } from "../../src/time";
import { CopyButton, ErrorNote, Field } from "../ui";
import type { Route } from "./+types/admin.calendars";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  return { calendars: await listCalendars(env.DB, host.id), feed: `/feed/${host.feedToken}.ics` };
}

const Submission = z.object({
  name: required("名前", 40),
  url: z.string().trim().max(2000).transform((u) => u.replace(/^webcal:/, "https:")).pipe(z.url({ protocol: /^https$/, error: "https:// で始まる iCal の URL を入れてください" })),
});

export async function action({ request, context: { env } }: Route.ActionArgs) {
  const host = await requireHost(request, env);
  const body = await request.formData();
  const remove = body.get("remove");
  if (typeof remove === "string") {
    await removeCalendar(env.DB, host.id, remove);
    return { ok: true } as const;
  }
  const form = parseForm(Submission, body);
  const result = form.ok ? await addCalendar(env.DB, host.id, form.data) : form;
  return result.ok ? ({ ok: true } as const) : data({ ok: false, error: result.error } as const, 400);
}

export default function Calendars({ loaderData: d, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  return (
    <>
      <h1>カレンダー連携</h1>
      <section>
        <h2>予定が入っている時間を外す</h2>
        <p>普段のカレンダーの iCal の URL を登録すると、予定がある時間は候補に出なくなります。相手に予定の中身は見えません。</p>
        {d.calendars.length > 0 && (
          <ul className="rows">
            {d.calendars.map((c) => (
              <li key={c.id}>
                <div className="row-main">
                  <strong>{c.name}</strong>
                  <span className={c.error ? "error" : "hint"}>{c.error ? `${c.error}。${formatDate(c.fetchedAt)} ${formatTime(c.fetchedAt)} に読み込んだ予定を使っています` : `${formatDate(c.fetchedAt)} ${formatTime(c.fetchedAt)} に読み込みました`}</span>
                </div>
                <Form method="post" onSubmit={(e) => { if (!confirm("このカレンダーを外しますか？")) e.preventDefault(); }}><button className="button danger" name="remove" value={c.id}>外す</button></Form>
              </li>
            ))}
          </ul>
        )}
        <Form method="post" className="card stack" key={d.calendars.length}>
          <Field label="名前"><input name="name" required maxLength={40} placeholder="仕事用" /></Field>
          <Field label="iCal の URL" hint="Google カレンダーでは、パソコンの「設定」で左のカレンダー名を選び、「iCal 形式の非公開 URL」をコピーします">
            <input name="url" required maxLength={2000} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoCapitalize="none" />
          </Field>
          <ErrorNote>{actionData && !actionData.ok && actionData.error}</ErrorNote>
          <div><button className="button primary" disabled={sending}>{sending ? "読み込んでいます…" : "つなぐ"}</button></div>
        </Form>
      </section>
      <section>
        <h2>決まった予定を自分のカレンダーに出す</h2>
        <p>この URL をカレンダーアプリの「URL で追加」に登録すると、Slotkit で決まった予定が表示されます。相手の名前と連絡先も含むので、ほかの人には渡さないでください。</p>
        <div><CopyButton label="購読用の URL をコピー" path={d.feed} /></div>
      </section>
    </>
  );
}
