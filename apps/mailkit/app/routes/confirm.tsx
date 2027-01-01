import { Button, Notice } from "@shp/ui";
import { Form, Link, useNavigation } from "react-router";
import { confirmSubscriber, emailToConfirm, loadSettings } from "../../src/store";
import type { Route } from "./+types/confirm";

export async function loader({ params, context: { env } }: Route.LoaderArgs) {
  const [email, settings] = await Promise.all([emailToConfirm(env.DB, params.token, Date.now()), loadSettings(env.DB)]);
  return { email, name: settings?.senderName ?? "" };
}

// Opening the link is not enough: mail filters open links too, and they must not subscribe anyone.
export async function action({ params, context: { env } }: Route.ActionArgs) {
  return { confirmed: await confirmSubscriber(env.DB, params.token, Date.now()) };
}

export default function Confirm({ loaderData: { email, name }, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  return (
    <main className="guest narrow">
      <title>登録の確認</title>
      {actionData?.confirmed ? (
        <>
          <h1 className="ui-title">登録が完了しました</h1>
          <Notice role="status">{`${name}からのメールを ${email} に送ります。`}</Notice>
        </>
      ) : email ? (
        <>
          <h1 className="ui-title">{`${name}のメール配信に登録しますか？`}</h1>
          <p>{email}</p>
          <Form method="post" className="actions"><Button type="submit" variant="primary" disabled={sending}>登録を完了する</Button></Form>
        </>
      ) : (
        <>
          <h1 className="ui-title">このリンクは使えません</h1>
          <p>期限が切れたか、新しい確認メールが送られています。<Link to="/">もう一度登録する</Link></p>
        </>
      )}
    </main>
  );
}
