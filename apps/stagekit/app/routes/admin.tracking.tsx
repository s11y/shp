import { Card, CheckField, Page, TextField } from "@shp/ui";
import { rejected, saved, useFlash, type FieldErrors } from "@shp/ui/flash";
import { useUnsaved } from "@shp/ui/unsaved";
import { useState } from "react";
import { Form, useNavigation } from "react-router";
import { requirePermission } from "../../src/auth/operator";
import { purgePublicPage } from "../../src/cache/public-page";
import { createDb, getTracking, saveTracking } from "../../src/db/repo";
import { pagePath } from "../../src/domain/handle";
import { DEFAULT_UTM, Tracking } from "../../src/domain/tracking";
import { LeaveGuard } from "../admin/leave-guard";
import { PageHeader } from "../admin/page-header";
import type { Route } from "./+types/admin.tracking";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId } = await requirePermission(request, env, "editSite");
  return getTracking(createDb(env.DB), studioId);
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { studioId, address } = await requirePermission(request, env, "editSite");
  const form = await request.formData();
  // An empty field is an unset one.
  const text = (name: string) => String(form.get(name) ?? "").trim() || undefined;
  const parsed = Tracking.safeParse({
    googleAnalyticsId: text("googleAnalyticsId"),
    metaPixelId: text("metaPixelId"),
    utm: form.has("utm") ? { source: text("utm.source") ?? "", medium: text("utm.medium") ?? "", campaign: text("utm.campaign") } : undefined,
  });
  if (!parsed.success) {
    const errors: FieldErrors = {};
    for (const issue of parsed.error.issues) (errors[issue.path.join(".")] ??= []).push(issue.message);
    return rejected(errors);
  }
  await saveTracking(createDb(env.DB), studioId, parsed.data);
  await purgePublicPage(new URL(pagePath(address), request.url));
  return saved();
}

export default function AdminTracking({ loaderData, actionData }: Route.ComponentProps) {
  const { googleAnalyticsId, metaPixelId, utm } = loaderData;
  const [tagsLinks, setTagsLinks] = useState(utm !== undefined);
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const dirty = useUnsaved(form, actionData?.ok ? actionData : null);
  const saving = useNavigation().formMethod === "POST";
  const errors: FieldErrors = actionData?.errors ?? {};
  useFlash(actionData?.flash);

  const { source, medium, campaign } = utm ?? DEFAULT_UTM;
  return (
    <Form method="post" noValidate ref={setForm}>
      <LeaveGuard dirty={dirty && !saving} />
      <Page>
        <PageHeader dirty={dirty} saving={saving} disabled={false}>
          <h1 className="ui-title">外部計測</h1>
        </PageHeader>

        <Card
          title="計測サービス"
          hint="ID を入れると、公開ページを開いた人のアクセス情報がそのサービスへ送られ、Cookie が使われます。必要に応じて、公開ページやプライバシーポリシーで知らせてください。"
        >
          <TextField
            name="googleAnalyticsId"
            label="Google Analytics の測定 ID"
            info="Google Analytics の「管理」→「データストリーム」で、ウェブのストリームを開くと見つかります。"
            placeholder="G-XXXXXXXXXX"
            defaultValue={googleAnalyticsId}
            errors={errors.googleAnalyticsId}
            autoComplete="off"
          />
          <TextField
            name="metaPixelId"
            label="Meta ピクセル ID"
            info="Meta のイベントマネージャで、データソースを開くと見つかります。"
            placeholder="123456789012345"
            inputMode="numeric"
            defaultValue={metaPixelId}
            errors={errors.metaPixelId}
            autoComplete="off"
          />
        </Card>

        <Card title="UTM パラメータ" hint="リンク先のアクセス解析で、このページから来た人を見分けられます。SNS のアイコンと、すでに UTM が付いているリンクには付けません。">
          <CheckField name="utm" label="リンクに UTM を付ける" checked={tagsLinks} onChange={(event) => setTagsLinks(event.target.checked)} />
          {tagsLinks ? (
            <>
              <TextField name="utm.source" label="参照元（utm_source）" defaultValue={source} errors={errors["utm.source"]} autoComplete="off" />
              <TextField name="utm.medium" label="メディア（utm_medium）" defaultValue={medium} errors={errors["utm.medium"]} autoComplete="off" />
              <TextField name="utm.campaign" label="キャンペーン（utm_campaign、任意）" defaultValue={campaign} errors={errors["utm.campaign"]} autoComplete="off" />
            </>
          ) : null}
        </Card>
      </Page>
    </Form>
  );
}
