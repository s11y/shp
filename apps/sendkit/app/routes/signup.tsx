import { Button, ErrorNote, Icon, ICONS, TextField } from "@shp/ui";
import { data, Form, Link, useNavigation } from "react-router";
import { z } from "zod";
import { EmailAddress } from "../../src/address";
import { renderConfirmation } from "../../src/email";
import { parseForm } from "../../src/form";
import { publicOrigin } from "../../src/host";
import { resend } from "../../src/resend";
import { askToConfirm, forgetAsking, loadSettings } from "../../src/store";
import type { Route } from "./+types/signup";

export async function loader({ context: { env } }: Route.LoaderArgs) {
  const settings = await loadSettings(env.DB);
  return { sender: settings && env.RESEND_API_KEY ? { name: settings.senderName, intro: settings.intro } : null };
}

type Answer = { sent: boolean; email: string; error?: string };

export async function action({ request, context: { env } }: Route.ActionArgs) {
  const body = await request.formData();
  const typed = String(body.get("email") ?? "");
  const refused = (error: string, status: number) => data<Answer>({ sent: false, email: typed, error }, status);
  const form = parseForm(z.object({ email: EmailAddress, website: z.string().default("") }), body);
  if (!form.ok) return refused(form.errors.email?.[0] ?? "メールアドレスを入力してください", 400);
  const { email, website } = form.data;
  // The same answer whoever is asking, so that nobody can find out who subscribes.
  const sent = data<Answer>({ sent: true, email });
  if (website) return sent;

  const settings = await loadSettings(env.DB);
  const client = resend(env);
  if (!settings || !client) return refused("今は登録を受け付けていません", 503);
  const { success } = await env.SIGNUPS.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" });
  if (!success) return refused("続けて登録されています。1分ほど待ってから、もう一度お試しください", 429);

  const token = await askToConfirm(env.DB, email, Date.now());
  if (!token) return sent;
  try {
    await client.send(email, renderConfirmation(settings, `${publicOrigin(request)}/confirm/${token}`), `confirm/${token}`);
  } catch (error) {
    console.error(error);
    await forgetAsking(env.DB, token);
    return refused("確認メールを送れませんでした。時間をおいて、もう一度お試しください", 502);
  }
  return sent;
}

export default function Signup({ loaderData: { sender }, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  if (!sender) {
    return (
      <main className="guest narrow">
        <title>メール配信</title>
        <h1 className="ui-title">メール配信は準備中です</h1>
      </main>
    );
  }
  return (
    <main className="guest narrow">
      <title>{`${sender.name}のメール配信`}</title>
      <h1 className="ui-title">{`${sender.name}のメール配信`}</h1>
      {actionData?.sent ? (
        <div role="status" className="ui-card sent">
          <span className="sent-icon"><Icon d={ICONS.mail} /></span>
          <h2 className="ui-card-title">確認メールを送りました</h2>
          <p className="sent-to">{actionData.email}</p>
          <p>メールのリンクから、登録を完了してください。</p>
          <p className="ui-hint sent-help">届かないときは、迷惑メールのフォルダも確認してください。<br /><Link to="/">別のアドレスで登録する</Link></p>
        </div>
      ) : (
        <>
          {sender.intro && <p className="intro">{sender.intro}</p>}
          <Form method="post" className="ui-card" noValidate>
            <ErrorNote>{actionData?.error}</ErrorNote>
            <TextField name="email" label="メールアドレス" type="email" autoComplete="email" defaultValue={actionData?.email} />
            <div className="trap" aria-hidden="true"><TextField name="website" label="Website" tabIndex={-1} autoComplete="off" /></div>
            <div className="actions"><Button type="submit" variant="primary" disabled={sending}>登録する</Button></div>
          </Form>
          <p className="ui-hint">確認メールが届きます。配信は、どのメールからでもいつでも解除できます。</p>
        </>
      )}
    </main>
  );
}
