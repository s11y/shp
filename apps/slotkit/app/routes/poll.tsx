import { Button, ErrorNote, TextArea, TextField } from "@shp/ui";
import { data, Form, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm, required, text } from "../../src/form";
import { bookingOfPoll, listAnswers, pollById, saveAnswer, Vote } from "../../src/store";
import { DAY, formatRange, MINUTE } from "../../src/time";
import { AddToCalendar, Place } from "../ui";
import type { Route } from "./+types/poll";

const cookieName = (pollId: string) => `slotkit_answer_${pollId}`;
const answerIdFrom = (request: Request, pollId: string) =>
  new RegExp(`(?:^|;\\s*)${cookieName(pollId)}=([0-9a-f-]{36})(?:;|$)`).exec(request.headers.get("cookie") ?? "")?.[1];

const pollOr404 = async (env: Env, id: string) => (/^[0-9a-f-]{36}$/.test(id) ? await pollById(env.DB, id) : null) ?? notFound();

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const poll = await pollOr404(env, params.id);
  const [answers, decided] = await Promise.all([listAnswers(env.DB, poll.id), bookingOfPoll(env.DB, poll.id)]);
  const mine = answers.find((a) => a.id === answerIdFrom(request, poll.id));
  const { title, description, location, hostName, durationMin } = poll;
  return {
    id: poll.id, title, description, location, hostName,
    options: poll.options.map((start) => ({
      start,
      end: start + durationMin * MINUTE,
      yes: answers.filter((a) => a.votes[start] === "yes").length,
      maybe: answers.filter((a) => a.votes[start] === "maybe").length,
    })),
    // Names only. An answer's id lets its holder edit it, so ids of other people never leave the server.
    names: answers.map((a) => a.name),
    mine: mine && { name: mine.name, comment: mine.comment, votes: mine.votes },
    decided: decided && { start: decided.start, end: decided.end },
  };
}

const Submission = z.object({ name: required("お名前", 80), comment: text(500) });

export async function action({ request, params, context: { env } }: Route.ActionArgs) {
  const poll = await pollOr404(env, params.id);
  if (await bookingOfPoll(env.DB, poll.id)) return data({ error: "日程はもう決まっています。", saved: false }, 409);
  const body = await request.formData();
  const form = parseForm(Submission, body);
  if (!form.ok) return data({ error: form.error, saved: false }, 400);
  const votes: Record<string, Vote> = {};
  for (const start of poll.options) {
    const vote = Vote.safeParse(body.get(`vote-${start}`));
    if (!vote.success) return data({ error: "すべての候補に ○ △ × を付けてください。", saved: false }, 400);
    votes[start] = vote.data;
  }
  const id = answerIdFrom(request, poll.id) ?? crypto.randomUUID();
  await saveAnswer(env.DB, poll.id, { id, ...form.data, votes });
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const cookie = `${cookieName(poll.id)}=${id}; Path=/; Max-Age=${(180 * DAY) / 1000}; HttpOnly; SameSite=Lax${secure}`;
  return data({ error: null, saved: true }, { headers: { "set-cookie": cookie } });
}

// A refused action means that this data is out of date, and React Router does not reload it after a 4xx by default.
export const shouldRevalidate = () => true;

const VOTES = [["yes", "○", "参加できる"], ["maybe", "△", "調整できる"], ["no", "×", "参加できない"]] as const;

export default function PollPage({ loaderData: p, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  return (
    <main className="guest narrow">
      <title>{`${p.title} | ${p.hostName}`}</title>
      <header className="page-head">
        <p className="eyebrow">{p.hostName}さんからの日程調整</p>
        <h1 className="ui-title">{p.title}</h1>
        {p.location && <p className="meta"><Place value={p.location} /></p>}
        {p.description && <p className="prewrap">{p.description}</p>}
      </header>
      {p.decided ? (
        <>
          <div className="ui-card ticket"><span>この日時に決まりました</span><strong>{formatRange(p.decided)}</strong></div>
          <AddToCalendar event={{ ...p.decided, title: p.title, location: p.location, description: "" }} icsPath={`/p/${p.id}/event.ics`} />
        </>
      ) : (
        <Form method="post" className="stack">
          <ul className="ui-card options">
            {p.options.map((o) => (
              <li key={o.start}>
                <fieldset>
                  <legend>{formatRange(o)}</legend>
                  <span className="tally">○ {o.yes}　△ {o.maybe}</span>
                  <div className="votes">
                    {VOTES.map(([value, mark, label]) => (
                      <label key={value} className={`vote ${value}`}>
                        <input type="radio" name={`vote-${o.start}`} value={value} required defaultChecked={p.mine?.votes[o.start] === value} aria-label={label} />
                        <span aria-hidden>{mark}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </li>
            ))}
          </ul>
          <p className="ui-hint">○ 参加できる　△ 調整できる　× 参加できない（日本時間）</p>
          <TextField name="name" label="お名前" required maxLength={80} defaultValue={p.mine?.name} autoComplete="name" />
          <TextArea name="comment" label="コメント（任意）" rows={2} maxLength={500} defaultValue={p.mine?.comment} />
          <ErrorNote>{actionData?.error}</ErrorNote>
          <Button type="submit" variant="primary" className="large" disabled={sending}>{sending ? "送っています…" : p.mine ? "回答を更新する" : "回答を送る"}</Button>
          {actionData?.saved && !sending && <p role="status" className="success">回答を受け取りました。決まるまでは、このページで直せます。</p>}
        </Form>
      )}
      {p.names.length > 0 && <p className="ui-hint">回答した人：{p.names.join("、")}</p>}
    </main>
  );
}
