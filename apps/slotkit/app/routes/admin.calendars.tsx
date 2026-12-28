import { Button, Card, CheckField, ErrorNote, PageHead, Row, RowMain, Rows, SelectField, TextField } from "@shp/ui";
import { data, Form, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm, required } from "../../src/form";
import { authUrl } from "../../src/google";
import { calendarChoices, chooseCalendars, disconnect, googleAccount, googleClient, isConnected, redirectUri, stateCookie, syncBookings } from "../../src/google-sync";
import { requireHost } from "../../src/host";
import { addCalendar, listCalendars, removeCalendar } from "../../src/store";
import { formatDate, formatTime } from "../../src/time";
import { CopyButton } from "../ui";
import type { Route } from "./+types/admin.calendars";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  const code = new URL(request.url).searchParams.get("google");
  return {
    calendars: await listCalendars(env.DB, host.id),
    feed: `/feed/${host.feedToken}.ics`,
    google: await googleView(env, host.id),
    googleError: code === null ? null : CONNECT_ERRORS.get(code) ?? null,
  };
}

// Fixed texts: what stands in the query is never shown.
const CONNECT_ERRORS = new Map([
  ["state", "接続の確認ができませんでした。もう一度つないでください"],
  ["denied", "Google でアクセスが許可されなかったため、つなぎませんでした"],
  ["scope", "必要な権限がそろっていません。Google の画面で、すべてのチェックを入れて許可してください"],
  ["failed", "Google とつなげませんでした。時間をおいて、もう一度試してください"],
]);

/** What the page may know about the connection. No token is part of it. */
async function googleView(env: Env, hostId: string) {
  const client = googleClient(env);
  if (!client) return null;
  const account = await googleAccount(env.DB, hostId);
  if (!isConnected(account)) return { connected: false } as const;
  const { calendarId, readIds, skipAllDay, fetchedAt, readError, writeError } = account;
  return { connected: true, ...(await calendarChoices(client, account)), calendarId, readIds, skipAllDay, fetchedAt, readError, writeError } as const;
}

// Google's freeBusy takes at most 50 calendars at once.
// An unticked checkbox sends nothing.
const Ticked = z.string().nullish().transform(Boolean);

const Choice = z.object({
  readIds: z.array(z.string().min(1).max(200)).max(50, "選べるカレンダーは 50 個までです"),
  calendarId: z.string({ error: "予約を書き込むカレンダーを選んでください" }).min(1, "予約を書き込むカレンダーを選んでください").max(200),
  skipAllDay: Ticked,
});

const Submission = z.object({
  name: required("名前", 40),
  skipAllDay: Ticked,
  url: z.string().trim().max(2000).transform((u) => u.replace(/^webcal:/, "https:")).pipe(z.url({ protocol: /^https$/, error: "https:// で始まる iCal の URL を入れてください" })),
});

export async function action({ request, context: { env, ctx } }: Route.ActionArgs) {
  const host = await requireHost(request, env);
  const body = await request.formData();
  const intent = body.get("intent");
  if (typeof intent === "string") {
    const client = googleClient(env) ?? notFound();
    if (intent === "connect") {
      const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
      return redirect(authUrl(client, redirectUri(request), state), { headers: { "set-cookie": stateCookie(request, state, 600) } });
    }
    if (intent === "disconnect") {
      await disconnect(env.DB, host.id);
      return { ok: true } as const;
    }
    if (intent !== "choose") notFound();
    const choice = Choice.safeParse({ readIds: body.getAll("read"), calendarId: body.get("write"), skipAllDay: body.get("skipAllDay") });
    const error = choice.success ? await chooseCalendars(env.DB, client, host.id, choice.data) : choice.error.issues[0]!.message;
    if (error === null) ctx.waitUntil(syncBookings(env, host.id));
    return error === null ? ({ ok: true } as const) : data({ ok: false, google: error } as const, 400);
  }
  const remove = body.get("remove");
  if (typeof remove === "string") {
    await removeCalendar(env.DB, host.id, remove);
    return { ok: true } as const;
  }
  const form = parseForm(Submission, body);
  const result = form.ok ? await addCalendar(env.DB, host.id, form.data) : form;
  return result.ok ? ({ ok: true } as const) : data({ ok: false, error: result.error } as const, 400);
}

type GoogleView = NonNullable<Awaited<ReturnType<typeof googleView>>>;

function GoogleCard({ google: g, error }: { google: GoogleView; error: string | null }) {
  const sending = useNavigation().state !== "idle";
  return (
    <Card title="Google カレンダー">
      <ErrorNote>{error}</ErrorNote>
      {!g.connected ? (
        <>
          <p>Google カレンダーの空いている時間だけを候補に出し、決まった予約を自分のカレンダーにすぐ書き込みます。取り消した予約は消します。もとからある予定の中身は読まず、変えません。</p>
          {/* A plain form post: the answer sends the whole page on to Google. */}
          <Form method="post" reloadDocument><Button type="submit" variant="primary" name="intent" value="connect">Google カレンダーとつなぐ</Button></Form>
        </>
      ) : (
        <>
          <ErrorNote>{g.listError ?? g.readError}</ErrorNote>
          <ErrorNote>{g.writeError !== g.readError && g.writeError !== g.listError && g.writeError}</ErrorNote>
          {(g.listError ?? g.readError ?? g.writeError) && (
            <Form method="post" reloadDocument><Button type="submit" variant="primary" name="intent" value="connect">つなぎ直す</Button></Form>
          )}
          {g.choices && (
            <Form method="post" className="stack" key={[g.calendarId, g.skipAllDay, ...g.readIds].join()}>
              <fieldset className="stack">
                <legend>予定が入っている時間を外すカレンダー</legend>
                {g.choices.readable.map((c) => <CheckField key={c.id} name="read" value={c.id} label={c.name} defaultChecked={g.readIds.includes(c.id)} />)}
              </fieldset>
              <div>
                <CheckField name="skipAllDay" label="終日の予定は無視する" defaultChecked={g.skipAllDay} />
                <p className="ui-hint">展覧会の会期のような予定があっても、その日の時間を候補に出します。終日で入れた休みの日も候補に出ます。ほかの人のカレンダーには効きません</p>
              </div>
              <SelectField name="write" label="予約を書き込むカレンダー" hint="変えると、次の予約から新しいカレンダーに書き込みます。書き込み済みの予約は、もとのカレンダーに残ります" required defaultValue={g.choices.writable.some((c) => c.id === g.calendarId) ? g.calendarId : ""}>
                <option value="" disabled>選んでください</option>
                {g.choices.writable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SelectField>
              <div><Button type="submit" variant="primary" name="intent" value="choose" disabled={sending}>保存する</Button></div>
            </Form>
          )}
          <p className="ui-hint">{formatDate(g.fetchedAt)} {formatTime(g.fetchedAt)} に予定を読み込みました{g.readError && "。この内容で空きを計算しています"}</p>
          <Form method="post" onSubmit={(e) => { if (!confirm("Google カレンダーとの接続を解除しますか？ 書き込んだ予約は Google に残ります。")) e.preventDefault(); }}>
            <Button type="submit" variant="danger" name="intent" value="disconnect">接続を解除する</Button>
          </Form>
        </>
      )}
    </Card>
  );
}

export default function Calendars({ loaderData: d, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  const failed = actionData && !actionData.ok ? actionData : undefined;
  return (
    <>
      <PageHead title="カレンダー連携" />
      {d.google && <GoogleCard google={d.google} error={(failed && "google" in failed && failed.google) || d.googleError} />}
      <Card title="予定が入っている時間を外す">
        <p>{d.google && "Google カレンダー以外は、iCal の URL でつなげます。"}普段のカレンダーの iCal の URL を登録すると、予定がある時間は候補に出なくなります。相手に予定の中身は見えません。</p>
        {d.calendars.length > 0 && (
          <Rows>
            {d.calendars.map((c) => (
              <Row wrap key={c.id}>
                <RowMain title={c.name}>
                  <span className={c.error ? "ui-error-text" : "ui-row-sub"}>{c.error ? `${c.error}。${formatDate(c.fetchedAt)} ${formatTime(c.fetchedAt)} に読み込んだ予定を使っています` : `${formatDate(c.fetchedAt)} ${formatTime(c.fetchedAt)} に読み込みました`}{c.skipAllDay && "。終日の予定は無視しています"}</span>
                </RowMain>
                <Form method="post" onSubmit={(e) => { if (!confirm("このカレンダーを外しますか？")) e.preventDefault(); }}><Button type="submit" variant="danger" name="remove" value={c.id}>外す</Button></Form>
              </Row>
            ))}
          </Rows>
        )}
        <Form method="post" className="stack" key={d.calendars.length}>
          <TextField name="name" label="名前" required maxLength={40} placeholder="仕事用" />
          <TextField name="url" label="iCal の URL" hint="Google カレンダーでは、パソコンの「設定」で左のカレンダー名を選び、「iCal 形式の非公開 URL」をコピーします" required maxLength={2000} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoCapitalize="none" />
          <CheckField name="skipAllDay" label="終日の予定は無視する" />
          <ErrorNote>{failed && "error" in failed && failed.error}</ErrorNote>
          <div><Button type="submit" variant="primary" disabled={sending}>{sending ? "読み込んでいます…" : "つなぐ"}</Button></div>
        </Form>
      </Card>
      <Card title="決まった予定を自分のカレンダーに出す">
        {d.google?.connected && <p>Google カレンダーには直接書き込んでいるので、Google でこの URL を追加する必要はありません。</p>}
        <p>この URL をカレンダーアプリの「URL で追加」に登録すると、Slotkit で決まった予定が表示されます。相手の名前と連絡先も含むので、ほかの人には渡さないでください。</p>
        <div><CopyButton label="購読用の URL をコピー" path={d.feed} /></div>
      </Card>
    </>
  );
}
