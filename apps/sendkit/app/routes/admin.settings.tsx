import { Button, Notice, PageHead, TextArea, TextField } from "@shp/ui";
import { rejected, saved, useFlash } from "@shp/ui/flash";
import { useUnsaved } from "@shp/ui/unsaved";
import { useState } from "react";
import { data, Form, useNavigation } from "react-router";
import { z } from "zod";
import { EmailAddress } from "../../src/address";
import { connect } from "../../src/connect";
import { parseForm, type FieldErrors } from "../../src/form";
import { publicOrigin, requireOperator } from "../../src/host";
import { resend, ResendError } from "../../src/resend";
import { loadSettings, saveSettings, type Sender } from "../../src/store";
import type { Route } from "./+types/admin.settings";

const line = (max: number, empty: string) => z.string().trim().min(1, empty).max(max, `${max}文字以内で入力してください`);

const SenderForm = z.object({
  // It stands between quotes in the From header.
  senderName: line(60, "差出人の名前を入力してください").refine((name) => !/["\\<>\r\n]|\{\{/.test(name), "使えない文字が入っています"),
  fromEmail: EmailAddress,
  replyTo: z.union([z.literal(""), EmailAddress], "メールアドレスの形が正しくありません"),
  postalAddress: line(200, "住所を入力してください"),
  intro: z.string().trim().max(1000, "1,000文字以内で入力してください"),
});

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireOperator(request, env);
  const settings = await loadSettings(env.DB);
  // Without the connection: the webhook's secret stays on the server.
  const sender: Sender | null = settings && { senderName: settings.senderName, fromEmail: settings.fromEmail, replyTo: settings.replyTo, postalAddress: settings.postalAddress, intro: settings.intro };
  return { sender, hasKey: Boolean(env.RESEND_API_KEY) };
}

export async function action({ request, context: { env } }: Route.ActionArgs) {
  await requireOperator(request, env);
  const body = await request.formData();
  const text = (name: keyof Sender) => String(body.get(name) ?? "");
  const values: Sender = { senderName: text("senderName"), fromEmail: text("fromEmail"), replyTo: text("replyTo"), postalAddress: text("postalAddress"), intro: text("intro") };
  const refused = (errors: FieldErrors, status: number) => data({ ...rejected(errors), values }, status);
  const form = parseForm(SenderForm, body);
  if (!form.ok) return refused(form.errors, 400);
  const client = resend(env);
  if (!client) return refused({ form: ["先に Resend の API キーを登録してください"] }, 409);
  try {
    const connection = await connect(client, form.data.fromEmail, publicOrigin(request), await loadSettings(env.DB));
    if ("refused" in connection) return refused({ fromEmail: [connection.refused] }, 400);
    await saveSettings(env.DB, { ...form.data, ...connection });
  } catch (error) {
    if (!(error instanceof ResendError)) throw error;
    return refused({ form: [`Resend につなげませんでした：${error.message}`] }, 502);
  }
  return saved();
}

export default function AdminSettings({ loaderData: { sender, hasKey }, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  useFlash(actionData?.flash);
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const unsaved = useUnsaved(form, actionData?.ok ? actionData : null);
  const values = actionData?.ok === false ? actionData.values : sender;
  const errors = actionData?.errors;
  return (
    <>
      <PageHead title="設定" />
      {!hasKey && (
        <Notice>
          メールは Resend から送ります。Resend でフルアクセスの API キーを作り、リポジトリの一番上で <code>pnpm exec wrangler secret put RESEND_API_KEY --name shp-sendkit</code> を実行して登録してください。
        </Notice>
      )}
      <Form method="post" className="ui-card" ref={setForm} noValidate>
        <TextField name="senderName" label="差出人の名前" maxLength={60} defaultValue={values?.senderName} errors={errors?.senderName} />
        <TextField name="fromEmail" label="差出人のメールアドレス" type="email" placeholder="Resend で確認したドメインのアドレス（例：example@shp-app.com）" defaultValue={values?.fromEmail} errors={errors?.fromEmail} />
        <TextField name="replyTo" label="返信先のメールアドレス（任意）" type="email" placeholder="空なら、差出人のアドレスに届きます" defaultValue={values?.replyTo} errors={errors?.replyTo} />
        <TextField name="postalAddress" label="住所" maxLength={200} info="広告や宣伝のメールには、送る人の住所を書くことが法律で決められています。どのメールの最後にも表示されます。" defaultValue={values?.postalAddress} errors={errors?.postalAddress} />
        <TextArea name="intro" label="登録ページの説明（任意）" maxLength={1000} placeholder="どんなメールが、どのくらい届くか" defaultValue={values?.intro} errors={errors?.intro} />
        <div className="actions"><Button type="submit" variant="primary" disabled={sending || !unsaved || !hasKey}>保存する</Button></div>
      </Form>
    </>
  );
}
