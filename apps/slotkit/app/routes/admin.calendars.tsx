import { Button, Card, CheckField, Empty, ErrorNote, ICONS, IconButton, PageHead, Row, RowMain, Rows, SelectField, TextField } from "@shp/ui";
import { saved, useFlash } from "@shp/ui/flash";
import { useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm, required } from "../../src/form";
import { authUrl } from "../../src/google";
import { calendarChoices, chooseCalendars, disconnect, googleAccount, googleClient, isConnected, redirectUri, stateCookie, syncBookings } from "../../src/google-sync";
import { requireHost } from "../../src/host";
import { addCalendar, listCalendars, removeCalendar } from "../../src/store";
import { formatDate, formatTime } from "../../src/time";
import { CopyIconButton } from "../ui";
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
  const { calendarId, readIds, fetchedAt, readError, writeError } = account;
  return { connected: true, ...(await calendarChoices(client, account)), calendarId, readIds, fetchedAt, readError, writeError } as const;
}

// Google's freeBusy takes at most 50 calendars at once.
const Choice = z.object({
  read: z.array(z.string().min(1).max(200)).max(50, "選べるカレンダーは 50 個までです"),
  write: z.string({ error: "予約を入れるカレンダーを選んでください" }).min(1, "予約を入れるカレンダーを選んでください").max(200),
});

const Submission = z.object({
  name: required("名前", 40),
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
    const choice = Choice.safeParse({ read: body.getAll("read"), write: body.get("write") });
    const error = choice.success ? await chooseCalendars(env.DB, client, host.id, choice.data.read, choice.data.write) : choice.error.issues[0]!.message;
    if (error === null) ctx.waitUntil(syncBookings(env, host.id));
    return error === null ? saved() : data({ ok: false, google: error } as const, 400);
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
type Connected = Extract<GoogleView, { connected: true }>;

const at = (time: number) => `${formatDate(time)} ${formatTime(time)}`;

// A plain form post: the answer sends the whole page on to Google.
const ConnectForm = ({ label }: { label: string }) => (
  <Form method="post" reloadDocument><Button type="submit" variant="primary" name="intent" value="connect">{label}</Button></Form>
);

function ChoiceForm({ choices, calendarId, readIds }: { choices: NonNullable<Connected["choices"]>; calendarId: string; readIds: string[] }) {
  const sending = useNavigation().state !== "idle";
  const current = choices.writable.some((c) => c.id === calendarId) ? calendarId : "";
  const [write, setWrite] = useState(current);
  return (
    <Form method="post" className="choices">
      <fieldset>
        <legend className="ui-label">空き時間を調べるカレンダー</legend>
        {choices.readable.map((c) => <CheckField key={c.id} name="read" value={c.id} label={c.name} defaultChecked={readIds.includes(c.id)} />)}
      </fieldset>
      <SelectField name="write" label="予約を入れるカレンダー" hint={write === current ? undefined : "これまでの予約は、もとのカレンダーに残ります"} required value={write} onChange={(e) => setWrite(e.target.value)}>
        <option value="" disabled>選んでください</option>
        {choices.writable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      <div><Button type="submit" variant="primary" name="intent" value="choose" disabled={sending}>保存する</Button></div>
    </Form>
  );
}

function GoogleCard({ google: g, error }: { google: GoogleView; error: string | null }) {
  if (!g.connected) {
    return (
      <Card title="Google カレンダー">
        <ErrorNote>{error}</ErrorNote>
        <ConnectForm label="Google カレンダーとつなぐ" />
      </Card>
    );
  }
  const readFailed = g.listError ?? g.readError;
  return (
    <Card
      title="Google カレンダー"
      hint={g.readError ? `${at(g.fetchedAt)} の予定で空きを計算しています` : `${at(g.fetchedAt)} 更新`}
      action={
        <Form method="post" onSubmit={(e) => { if (!confirm("Google カレンダーとの接続を解除しますか？ 書き込んだ予約は Google に残ります。")) e.preventDefault(); }}>
          <Button type="submit" variant="danger" name="intent" value="disconnect">接続を解除する</Button>
        </Form>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <ErrorNote>{readFailed}</ErrorNote>
      <ErrorNote>{g.writeError !== g.readError && g.writeError !== g.listError && g.writeError}</ErrorNote>
      {(readFailed ?? g.writeError) && <ConnectForm label="つなぎ直す" />}
      {g.choices && <ChoiceForm key={[g.calendarId, ...g.readIds].join()} choices={g.choices} calendarId={g.calendarId} readIds={g.readIds} />}
    </Card>
  );
}

function IcalCard({ title, calendars, startOpen, error }: { title: string; calendars: Route.ComponentProps["loaderData"]["calendars"]; startOpen: boolean; error?: string }) {
  const sending = useNavigation().state !== "idle";
  const [adding, setAdding] = useState(startOpen);
  const toggle = adding ? "追加をやめる" : "カレンダーを追加";
  return (
    <Card title={title} action={<IconButton icon={adding ? ICONS.close : ICONS.plus} label={toggle} aria-expanded={adding} onClick={() => setAdding(!adding)} />}>
      {calendars.length === 0 && !adding && <Empty>まだありません</Empty>}
      {(calendars.length > 0 || adding) && (
        <Rows>
          {calendars.map((c) => (
            <Row key={c.id}>
              <RowMain title={c.name}>
                <span className={c.error ? "ui-error-text" : "ui-row-sub"}>{c.error ? `${c.error}。${at(c.fetchedAt)} の予定で空きを計算しています` : `${at(c.fetchedAt)} 更新`}</span>
              </RowMain>
              <Form method="post" onSubmit={(e) => { if (!confirm("このカレンダーを外しますか？")) e.preventDefault(); }}>
                <IconButton type="submit" variant="danger" icon={ICONS.trash} label={`「${c.name}」を外す`} title="カレンダーを外す" name="remove" value={c.id} />
              </Form>
            </Row>
          ))}
          {adding && (
            <Row open>
              <Form method="post" className="stack">
                <TextField name="name" label="名前" required maxLength={40} placeholder="仕事用" autoFocus={!startOpen} />
                <TextField name="url" label="iCal の URL" hint="Google カレンダーでは、パソコンの「設定」でカレンダー名を選ぶと「iCal 形式の非公開 URL」があります" required maxLength={2000} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoCapitalize="none" />
                <ErrorNote>{error}</ErrorNote>
                <div><Button type="submit" variant="primary" disabled={sending}>{sending ? "読み込んでいます…" : "追加する"}</Button></div>
              </Form>
            </Row>
          )}
        </Rows>
      )}
    </Card>
  );
}

export default function Calendars({ loaderData: d, actionData }: Route.ComponentProps) {
  const failed = actionData && !actionData.ok ? actionData : undefined;
  useFlash(actionData && "flash" in actionData ? actionData.flash : undefined);
  return (
    <>
      <PageHead title="カレンダー連携" />
      {d.google && <GoogleCard google={d.google} error={(failed && "google" in failed && failed.google) || d.googleError} />}
      <IcalCard
        key={d.calendars.length}
        title={d.google ? "空き時間を調べるほかのカレンダー" : "空き時間を調べるカレンダー"}
        calendars={d.calendars}
        startOpen={!d.google && d.calendars.length === 0}
        error={failed && "error" in failed ? failed.error : undefined}
      />
      <Card title={d.google?.connected ? "予約を Google 以外のアプリで見る" : "予約をカレンダーアプリで見る"}>
        <Rows>
          <Row>
            <RowMain title="カレンダーアプリに追加する URL" sub="相手の連絡先も見えるので、ほかの人に渡さないでください" />
            <CopyIconButton label="カレンダーアプリに追加する URL をコピー" title="URL をコピー" path={d.feed} />
          </Row>
        </Rows>
      </Card>
    </>
  );
}
