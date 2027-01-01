import { Breadcrumb, Button, Card, ErrorNote, ICONS, IconButton, Notice, PageHead } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { rejected, saved, useFlash } from "@shp/ui/flash";
import { useUnsaved } from "@shp/ui/unsaved";
import { useEffect, useState } from "react";
import { data, Form, Link, redirect, useNavigation, useRevalidator } from "react-router";
import { DraftForm, typedDraft } from "../../src/draft";
import { renderCampaign } from "../../src/email";
import { notFound, parseForm } from "../../src/form";
import { requireOperator } from "../../src/host";
import { resend, ResendError } from "../../src/resend";
import { campaignFor, cancelSending, countActive, deleteCampaign, loadSettings, requestSending, updateDraft } from "../../src/store";
import { DraftFields, Preview, StatusBadge, when } from "../campaign";
import type { Route } from "./+types/admin.campaign";

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const { email } = await requireOperator(request, env);
  const [campaign, settings, active] = await Promise.all([campaignFor(env.DB, params.id), loadSettings(env.DB), countActive(env.DB)]);
  return {
    campaign: campaign ?? notFound(),
    sender: { senderName: settings?.senderName ?? "差出人の名前", postalAddress: settings?.postalAddress ?? "住所" },
    ready: settings !== null && Boolean(env.RESEND_API_KEY),
    active,
    email,
  };
}

// `stored` is whether the form was: the other buttons leave what is typed alone.
const told = (text: string) => ({ ...saved(), stored: false, flash: { kind: "success" as const, text } });
const refused = (text: string, status: number) => data({ ...rejected({ form: [text] }), stored: false, values: undefined }, status);

export async function action({ request, params, context: { env } }: Route.ActionArgs) {
  const { email } = await requireOperator(request, env);
  const campaign = (await campaignFor(env.DB, params.id)) ?? notFound();
  const body = await request.formData();
  switch (body.get("intent")) {
    case "delete":
      return (await deleteCampaign(env.DB, campaign.id)) ? redirect("/admin") : refused("送信待ちのメールは削除できません", 409);
    case "cancel":
      return (await cancelSending(env.DB, campaign.id)) ? told("送信を取り消しました") : refused("もう送信が始まっています", 409);
    case "test":
    case "send": {
      const settings = await loadSettings(env.DB);
      const client = resend(env);
      if (!settings || !client) return refused("先に設定を済ませてください", 409);
      if (body.get("intent") === "send") {
        if ((await countActive(env.DB)) === 0) return refused("送る相手がいません", 409);
        return (await requestSending(env.DB, campaign.id)) ? told("送信を受け付けました") : refused("このメールは送信できません", 409);
      }
      try {
        const test = renderCampaign(settings, { ...campaign, subject: `[テスト] ${campaign.subject}` }, "#");
        await client.send(email, test, `test/${crypto.randomUUID()}`);
      } catch (error) {
        if (!(error instanceof ResendError)) throw error;
        return refused(`テストメールを送れませんでした：${error.message}`, 502);
      }
      return told(`${email} にテストメールを送りました`);
    }
    default: {
      const form = parseForm(DraftForm, body);
      if (!form.ok) return data({ ...rejected(form.errors), stored: false, values: typedDraft(body) }, 400);
      return (await updateDraft(env.DB, campaign.id, form.data)) ? { ...saved(), stored: true } : refused("送信したメールは変えられません", 409);
    }
  }
}

export default function AdminCampaign({ loaderData: { campaign, sender, ready, active, email }, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  useFlash(actionData?.flash);
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const unsaved = useUnsaved(form, actionData?.stored ? actionData : null);
  const [body, setBody] = useState(campaign.body);
  const values = (actionData?.ok === false && actionData.values) || campaign;
  const isDraft = campaign.status === "draft";

  // The cron sends it. This shows when it has.
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (campaign.status !== "sending") return;
    const timer = setInterval(revalidate, 5000);
    return () => clearInterval(timer);
  }, [campaign.status]);

  return (
    <>
      <Breadcrumb current={campaign.subject}><Link to="/admin">メール</Link></Breadcrumb>
      <PageHead title={campaign.subject}>
        {campaign.status !== "sending" && (
          <ConfirmDialog
            title="このメールを削除しますか？"
            trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label="メールを削除" onClick={open} />}
            action={<Button type="submit" form="act" variant="destroy" name="intent" value="delete" disabled={busy}>削除する</Button>}
          >
            {isDraft ? "下書きは元に戻せません。" : "一覧から消えます。届いたメールは消えません。"}
          </ConfirmDialog>
        )}
      </PageHead>
      <StatusBadge status={campaign.status} />
      {isDraft && <ErrorNote>{campaign.error && `送信できませんでした：${campaign.error}`}</ErrorNote>}
      {campaign.status === "sent" && <Notice>{`${when(campaign.sentAt!)} に ${campaign.recipients}人へ送信しました。`}</Notice>}
      {campaign.status === "sending" && (
        <Card title="送信" hint={campaign.broadcastId ? "Resend に渡しています。" : "1分ほどで送信が始まります。新しい購読者が多いときは、登録が終わるまで待ちます。"}>
          {!campaign.broadcastId && <div className="actions"><Button type="submit" form="act" name="intent" value="cancel" disabled={busy}>送信を取り消す</Button></div>}
        </Card>
      )}
      {isDraft && (
        <Form method="post" className="ui-card" ref={setForm} noValidate>
          <DraftFields values={values} errors={actionData?.errors} onBody={setBody} />
          <div className="actions"><Button type="submit" variant="primary" disabled={busy || !unsaved}>保存する</Button></div>
        </Form>
      )}
      <Preview body={isDraft ? body : campaign.body} sender={sender} />
      {isDraft && (
        <Card title="送信" hint={ready ? (unsaved ? "先に変更を保存してください" : `購読者 ${active}人に送ります`) : undefined}>
          {ready ? (
            <div className="actions">
              <Button type="submit" form="act" name="intent" value="test" disabled={busy || unsaved}>自分にテスト送信</Button>
              <ConfirmDialog
                title={`${active}人に送信しますか？`}
                trigger={(open) => <Button variant="primary" onClick={open} disabled={busy || unsaved || active === 0}>購読者に送信する</Button>}
                action={<Button type="submit" form="act" variant="primary" name="intent" value="send" disabled={busy}>送信する</Button>}
              >
                送信が始まると、取り消せません。テスト送信は {email} に届きます。
              </ConfirmDialog>
            </div>
          ) : (
            <Notice>先に<Link to="/admin/settings">設定</Link>を済ませてください。</Notice>
          )}
        </Card>
      )}
      <Form method="post" id="act" />
    </>
  );
}
