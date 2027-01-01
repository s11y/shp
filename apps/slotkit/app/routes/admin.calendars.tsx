import { Button, Card, EmptyState, ErrorNote, Icon, ICONS, IconButton, PageHead, Row, RowMain, Rows, SelectField, TextField } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { CopyIconButton } from "@shp/ui/copy";
import { saved, useFlash } from "@shp/ui/flash";
import { useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm, required } from "../../src/form";
import { authUrl } from "../../src/google";
import { calendarChoices, chooseCalendar, disconnect, googleAccount, googleClient, isConnected, redirectUri, stateCookie, syncBookings } from "../../src/google-sync";
import { requireHost } from "../../src/host";
import { addCalendar, listCalendars, removeCalendar } from "../../src/store";
import { formatDate, formatTime } from "../../src/time";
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
  const { calendarId, fetchedAt, readError, writeError } = account;
  return { connected: true, ...(await calendarChoices(client, account)), calendarId, fetchedAt, readError, writeError } as const;
}

const Choice = z.object({ calendar: required("カレンダー", 200) });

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
    const choice = parseForm(Choice, body);
    const error = choice.ok ? await chooseCalendar(env.DB, client, host.id, choice.data.calendar) : choice.error;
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

function ChoiceForm({ choices, calendarId }: { choices: NonNullable<Connected["choices"]>; calendarId: string }) {
  const sending = useNavigation().state !== "idle";
  const current = choices.some((c) => c.id === calendarId) ? calendarId : "";
  const [chosen, setChosen] = useState(current);
  return (
    <Form method="post" className="stack">
      <SelectField name="calendar" label="使うカレンダー" info="予定がある時間は候補から外れます。決まった予約は、このカレンダーに入ります。" hint={chosen === current ? undefined : "これまでの予約は、もとのカレンダーに残ります"} required value={chosen} onChange={(e) => setChosen(e.target.value)}>
        <option value="" disabled>選んでください</option>
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      <div><Button type="submit" variant="primary" name="intent" value="choose" disabled={sending || chosen === current}>保存する</Button></div>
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
        <Form method="post">
          <ConfirmDialog
            title="Google カレンダーとの接続を解除しますか？"
            trigger={(open) => <Button variant="danger" onClick={open}>接続解除</Button>}
            action={<Button type="submit" variant="destroy" name="intent" value="disconnect">解除する</Button>}
          >
            書き込んだ予約は Google に残ります。
          </ConfirmDialog>
        </Form>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <ErrorNote>{readFailed}</ErrorNote>
      <ErrorNote>{g.writeError !== g.readError && g.writeError !== g.listError && g.writeError}</ErrorNote>
      {(readFailed ?? g.writeError) && <ConnectForm label="つなぎ直す" />}
      {g.choices && <ChoiceForm key={g.calendarId} choices={g.choices} calendarId={g.calendarId} />}
    </Card>
  );
}

function IcalCard({ calendars, startOpen, error }: { calendars: Route.ComponentProps["loaderData"]["calendars"]; startOpen: boolean; error?: string }) {
  const sending = useNavigation().state !== "idle";
  const [adding, setAdding] = useState(startOpen);
  const empty = calendars.length === 0 && !adding;
  const toggle = adding ? "追加をやめる" : "カレンダーを追加";
  return (
    <Card title="iCal 連携" info="登録したカレンダーに予定がある時間は、候補から外れます。予定の中身は相手に見えません。" action={!empty && <IconButton icon={adding ? ICONS.close : ICONS.plus} label={toggle} aria-expanded={adding} onClick={() => setAdding(!adding)} />}>
      {empty ? (
        <EmptyState
          icon={ICONS.calendar}
          title="iCal のカレンダーはまだありません"
          action={<Button onClick={() => setAdding(true)}><Icon d={ICONS.plus} />カレンダーを追加</Button>}
        />
      ) : (
        <Rows>
          {calendars.map((c) => (
            <Row key={c.id}>
              <RowMain title={c.name}>
                <span className={c.error ? "ui-error-text" : "ui-row-sub"}>{c.error ? `${c.error}。${at(c.fetchedAt)} の予定で空きを計算しています` : `${at(c.fetchedAt)} 更新`}</span>
              </RowMain>
              <Form method="post">
                <ConfirmDialog
                  title="このカレンダーを外しますか？"
                  trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label={`「${c.name}」を外す`} title="カレンダーを外す" onClick={open} />}
                  action={<Button type="submit" variant="destroy" name="remove" value={c.id}>外す</Button>}
                />
              </Form>
            </Row>
          ))}
          {adding && (
            <Row open>
              <Form method="post" className="stack">
                <TextField name="name" label="名前" required maxLength={40} placeholder="仕事用" autoFocus={!startOpen} />
                <TextField name="url" label="iCal の URL" info="Google カレンダーでは、パソコンの「設定」でカレンダー名を選ぶと「iCal 形式の非公開 URL」があります。" required maxLength={2000} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoCapitalize="none" />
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
        calendars={d.calendars}
        startOpen={!d.google && d.calendars.length === 0}
        error={failed && "error" in failed ? failed.error : undefined}
      />
      <Card
        title="購読用 URL"
        info={`カレンダーアプリに登録すると、決まった予約が表示されます。${d.google?.connected ? "つないだ Google カレンダーには自動で入るので、登録は要りません。" : ""}相手の連絡先も見えるので、ほかの人に渡さないでください。`}
        action={<CopyIconButton label="購読用 URL をコピー" title="URL をコピー" path={d.feed} />}
      />
    </>
  );
}
