import { Button, Card, ErrorNote, PageHead, Row, RowMain, Rows, TextField } from "@shp/ui";
import { data, Form, useNavigation } from "react-router";
import { z } from "zod";
import { parseForm, required } from "../../src/form";
import { requireHost } from "../../src/host";
import { addCalendar, listCalendars, removeCalendar } from "../../src/store";
import { formatDate, formatTime } from "../../src/time";
import { CopyButton } from "../ui";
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
      <PageHead title="カレンダー連携" />
      <Card title="予定が入っている時間を外す">
        <p>普段のカレンダーの iCal の URL を登録すると、予定がある時間は候補に出なくなります。相手に予定の中身は見えません。</p>
        {d.calendars.length > 0 && (
          <Rows>
            {d.calendars.map((c) => (
              <Row wrap key={c.id}>
                <RowMain title={c.name}>
                  <span className={c.error ? "ui-error-text" : "ui-row-sub"}>{c.error ? `${c.error}。${formatDate(c.fetchedAt)} ${formatTime(c.fetchedAt)} に読み込んだ予定を使っています` : `${formatDate(c.fetchedAt)} ${formatTime(c.fetchedAt)} に読み込みました`}</span>
                </RowMain>
                <Form method="post" onSubmit={(e) => { if (!confirm("このカレンダーを外しますか？")) e.preventDefault(); }}><Button type="submit" variant="danger" name="remove" value={c.id}>外す</Button></Form>
              </Row>
            ))}
          </Rows>
        )}
        <Form method="post" className="stack" key={d.calendars.length}>
          <TextField name="name" label="名前" required maxLength={40} placeholder="仕事用" />
          <TextField name="url" label="iCal の URL" hint="Google カレンダーでは、パソコンの「設定」で左のカレンダー名を選び、「iCal 形式の非公開 URL」をコピーします" required maxLength={2000} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoCapitalize="none" />
          <ErrorNote>{actionData && !actionData.ok && actionData.error}</ErrorNote>
          <div><Button type="submit" variant="primary" disabled={sending}>{sending ? "読み込んでいます…" : "つなぐ"}</Button></div>
        </Form>
      </Card>
      <Card title="決まった予定を自分のカレンダーに出す">
        <p>この URL をカレンダーアプリの「URL で追加」に登録すると、Slotkit で決まった予定が表示されます。相手の名前と連絡先も含むので、ほかの人には渡さないでください。</p>
        <div><CopyButton label="購読用の URL をコピー" path={d.feed} /></div>
      </Card>
    </>
  );
}
