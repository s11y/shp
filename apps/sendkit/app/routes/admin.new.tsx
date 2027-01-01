import { Breadcrumb, Button, PageHead } from "@shp/ui";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { DraftForm, typedDraft } from "../../src/draft";
import { parseForm } from "../../src/form";
import { requireOperator } from "../../src/host";
import { createCampaign } from "../../src/store";
import { DraftFields } from "../campaign";
import type { Route } from "./+types/admin.new";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireOperator(request, env);
  return null;
}

export async function action({ request, context: { env } }: Route.ActionArgs) {
  await requireOperator(request, env);
  const body = await request.formData();
  const form = parseForm(DraftForm, body);
  if (!form.ok) return data({ errors: form.errors, values: typedDraft(body) }, 400);
  return redirect(`/admin/campaigns/${await createCampaign(env.DB, form.data, Date.now())}`);
}

export default function NewCampaign({ actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  return (
    <>
      <Breadcrumb current="メールを作成"><Link to="/admin">メール</Link></Breadcrumb>
      <PageHead title="メールを作成" />
      <Form method="post" className="ui-card" noValidate>
        <DraftFields values={actionData?.values} errors={actionData?.errors} />
        <div className="actions"><Button type="submit" variant="primary" disabled={sending}>下書きを保存する</Button></div>
        <p className="ui-hint">まだ送信されません。次の画面で、プレビューとテスト送信ができます。</p>
      </Form>
    </>
  );
}
