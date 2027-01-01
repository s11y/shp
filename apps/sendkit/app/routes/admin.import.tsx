import { Breadcrumb, Button, buttonClass, CheckField, FieldError, Notice, PageHead } from "@shp/ui";
import { data, Form, Link, useNavigation } from "react-router";
import { addressesIn } from "../../src/address";
import { requireOperator } from "../../src/host";
import { importSubscribers } from "../../src/store";
import type { Route } from "./+types/admin.import";

const MOST = 5000;

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireOperator(request, env);
  return null;
}

type Answer = { error: string } | { added: number; known: number; skipped: number };

export async function action({ request, context: { env } }: Route.ActionArgs) {
  await requireOperator(request, env);
  const body = await request.formData();
  const file = body.get("file");
  const refused = (error: string) => data<Answer>({ error }, 400);
  if (!(file instanceof File) || file.size === 0) return refused("CSV ファイルを選んでください");
  if (body.get("agreed") !== "on") return refused("受け取りに同意した人だけかを確かめて、チェックを入れてください");
  if (file.size > 2_000_000) return refused("ファイルが大きすぎます。2MB までにしてください");
  const { emails, skipped } = addressesIn(await file.text());
  if (emails.length === 0) return refused("メールアドレスが見つかりませんでした");
  if (emails.length > MOST) return refused(`一度に追加できるのは ${MOST.toLocaleString("ja-JP")}人までです`);
  const added = await importSubscribers(env.DB, emails, Date.now());
  return data<Answer>({ added, known: emails.length - added, skipped });
}

export default function Import({ actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  const done = actionData && "added" in actionData ? actionData : null;
  return (
    <>
      <Breadcrumb current="CSV から追加"><Link to="/admin/subscribers">購読者</Link></Breadcrumb>
      <PageHead title="CSV から追加" />
      {done ? (
        <div className="ui-card">
          <Notice role="status">
            {`${done.added}人を追加しました。`}
            {done.known > 0 && `すでに一覧にある${done.known}人は、そのままです。`}
            {done.skipped > 0 && `メールアドレスのない${done.skipped}行は、読み飛ばしました。`}
          </Notice>
          <div className="actions"><Link to="/admin/subscribers" className={buttonClass("primary")}>購読者を見る</Link></div>
        </div>
      ) : (
        <Form method="post" encType="multipart/form-data" className="ui-card" noValidate>
          <p className="ui-hint">1行に1人ずつ、メールアドレスを入れた CSV を選びます。ほかの列は使いません。解除した人や、届かなかった人は、CSV にあっても購読中に戻りません。</p>
          <input type="file" name="file" accept=".csv,text/csv,text/plain" aria-label="CSV ファイル" />
          <CheckField name="agreed" label="全員が、メールの受け取りに同意しています" />
          <FieldError errors={actionData && "error" in actionData ? [actionData.error] : undefined} />
          <div className="actions"><Button type="submit" variant="primary" disabled={sending}>追加する</Button></div>
        </Form>
      )}
    </>
  );
}
