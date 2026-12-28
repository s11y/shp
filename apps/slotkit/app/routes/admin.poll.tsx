import { Badge, Breadcrumb, Button, Card, ErrorNote, ICONS, IconButton, Notice, PageHead, buttonClass } from "@shp/ui";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { notFound } from "../../src/form";
import { syncBookings } from "../../src/google-sync";
import { requireHost } from "../../src/host";
import { overlaps } from "../../src/slots";
import { book, bookingOfPoll, deletePoll, listAnswers, loadBusy, pollById } from "../../src/store";
import { formatRange, MINUTE } from "../../src/time";
import { CopyButton } from "../ui";
import type { Route } from "./+types/admin.poll";

async function ownPoll(env: Env, hostId: string, id: string) {
  const poll = await pollById(env.DB, id);
  return poll?.hostId === hostId ? poll : notFound();
}

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  const poll = await ownPoll(env, host.id, params.id);
  const [answers, decided, busy] = await Promise.all([
    listAnswers(env.DB, poll.id), bookingOfPoll(env.DB, poll.id), loadBusy(env, host.id, Date.now()),
  ]);
  const options = poll.options.map((start) => ({ start, end: start + poll.durationMin * MINUTE }));
  const score = (start: number) => answers.reduce((sum, a) => sum + { yes: 1, maybe: 0.5, no: 0 }[a.votes[start] ?? "no"], 0);
  const best = Math.max(...options.map((o) => score(o.start)));
  return {
    id: poll.id,
    title: poll.title,
    answers,
    options: options.map((o) => ({ ...o, best: best > 0 && score(o.start) === best, conflict: !decided && busy.some((b) => overlaps(b, o)) })),
    decided: decided && { start: decided.start, end: decided.end },
    message: `${poll.title}の日程について、ご都合を教えてください。\n${options.map((o) => `・${formatRange(o)}`).join("\n")}`,
  };
}

export async function action({ request, params, context: { env, ctx } }: Route.ActionArgs) {
  const host = await requireHost(request, env);
  const poll = await ownPoll(env, host.id, params.id);
  const body = await request.formData();
  if (body.get("intent") === "delete") {
    await deletePoll(env.DB, host.id, poll.id);
    return redirect("/admin");
  }
  const start = Number(body.get("decide"));
  if (!poll.options.includes(start)) return data({ error: "候補にない時間です。" }, 400);
  const booked = await book(env.DB, {
    id: crypto.randomUUID(), hostId: host.id, pageId: null, pollId: poll.id, title: poll.title, location: poll.location,
    start, end: start + poll.durationMin * MINUTE, guestName: "", guestEmail: "", note: "",
  });
  if (booked) ctx.waitUntil(syncBookings(env, host.id));
  return booked ? null : data({ error: "この時間には、Slotkit で決まった別の予定があります。先にそちらを取り消してください。" }, 409);
}

// A refused action means that this data is out of date, and React Router does not reload it after a 4xx by default.
export const shouldRevalidate = () => true;

const MARK = { yes: "○", maybe: "△", no: "×" } as const;

export default function PollResult({ loaderData: p, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  const comments = p.answers.filter((a) => a.comment);
  return (
    <>
      <Breadcrumb current={p.title}><Link to="/admin">予定</Link></Breadcrumb>
      <PageHead title={p.title}>
        <Form method="post" onSubmit={(e) => { if (!confirm("この日程調整を削除しますか？ 回答も消え、リンクは開けなくなります。")) e.preventDefault(); }}>
          <IconButton type="submit" variant="danger" icon={ICONS.trash} label="日程調整を削除" name="intent" value="delete" />
        </Form>
      </PageHead>
      <Card title="相手に送る">
        <div className="actions">
          <CopyButton label="リンクをコピー" path={`/p/${p.id}`} />
          <CopyButton label="候補を文章でコピー" text={p.message} />
          <a className={buttonClass()} href={`/p/${p.id}`} target="_blank" rel="noreferrer">相手の画面を見る</a>
        </div>
      </Card>
      {p.decided && <div className="ui-card ticket"><span>この日時に決まりました</span><strong>{formatRange(p.decided)}</strong><span>同じリンクを開くと、決まった日時が見えます。通知は届かないので、相手に伝えてください。</span></div>}
      <ErrorNote>{actionData?.error}</ErrorNote>
      {p.answers.length === 0 && !p.decided && <Notice>まだ回答がありません。リンクを相手に送ってください。</Notice>}
      <Card title="回答">
      <Form method="post" className="table-wrap">
        <table>
          <thead><tr><th scope="col">候補</th>{p.answers.map((a) => <th key={a.id} scope="col">{a.name}</th>)}{!p.decided && <th scope="col"><span className="ui-sr-only">決定</span></th>}</tr></thead>
          <tbody>
            {p.options.map((o) => (
              <tr key={o.start} data-best={o.best}>
                <th scope="row">{formatRange(o)}{o.best && <Badge tone="dark">有力</Badge>}{o.conflict && <Badge tone="warn">あなたの予定と重複</Badge>}</th>
                {p.answers.map((a) => <td key={a.id} className={a.votes[o.start]}>{MARK[a.votes[o.start] ?? "no"]}</td>)}
                {!p.decided && <td><Button type="submit" variant={o.best ? "primary" : "secondary"} name="decide" value={o.start} disabled={sending} aria-label={`${formatRange(o)} に決める`}>決める</Button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Form>
      {comments.length > 0 && <ul className="comments">{comments.map((a) => <li key={a.id}><strong>{a.name}</strong><span className="prewrap">{a.comment}</span></li>)}</ul>}
      </Card>
    </>
  );
}
