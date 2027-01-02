import { AdminShell, Brand, BRAND_LINK, Button, Card, Page, PageHead, TextField } from "@shp/ui";
import { useState } from "react";
import { Form, redirect, useNavigation } from "react-router";
import { requireIdentity } from "../../src/auth/operator";
import { createOwnStudio, getOwnStudio } from "../../src/db/repo";
import { Handle } from "../../src/domain/handle";
import { adminLinks } from "../admin/chrome";
import type { Route } from "./+types/admin.start";

// Where someone with a space of their own names their page, once. Everyone else has a studio already.
export const links = adminLinks;

async function newcomer(request: Request, env: Env) {
  const identity = await requireIdentity(request, env);
  if (identity.space === "shared" || (await getOwnStudio(env.DB, identity.sub))) throw redirect("/admin");
  return identity;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const identity = await newcomer(request, context.cloudflare.env);
  return { host: new URL(request.url).host, operator: { email: identity.email } };
}

export async function action({ request, context }: Route.ActionArgs) {
  const identity = await newcomer(request, context.cloudflare.env);
  const typed = String((await request.formData()).get("handle") ?? "").trim().toLowerCase();
  const handle = Handle.safeParse(typed);
  if (!handle.success) return { errors: [handle.error.issues[0]!.message] };
  if (!(await createOwnStudio(context.cloudflare.env.DB, { id: identity.sub, email: identity.email }, handle.data))) return { errors: ["この名前はすでに使われています"] };
  throw redirect("/admin");
}

export default function AdminStart({ loaderData, actionData }: Route.ComponentProps) {
  const [handle, setHandle] = useState("");
  const sending = useNavigation().formMethod === "POST";
  return (
    <AdminShell brand={<span className={BRAND_LINK}><Brand name="stagekit" /></span>} operator={loaderData.operator} nav={null} end={null}>
      <title>stagekit</title>
      <Page>
        <PageHead title="ページを作る" />
        <Form method="post" noValidate>
          <Card title="ページの URL を決める" hint="この URL で公開します。あとから変えられません。">
            <TextField
              name="handle"
              label="名前"
              hint="英小文字、数字、-、_ が使えます。3〜30 文字で、先頭は英小文字か数字にします。"
              value={handle}
              onChange={(event) => setHandle(event.target.value.toLowerCase())}
              errors={actionData?.errors}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={30}
            />
            {/* Not a prefix of the field, which would leave it no room on a phone. */}
            <p className="m-0 text-[13px] text-soft">
              公開ページ：<span className="font-semibold break-all text-ink">{`${loaderData.host}/${handle.trim() || "名前"}`}</span>
            </p>
            <div>
              <Button type="submit" variant="primary" disabled={sending || handle.trim() === ""}>
                {sending ? "作成しています…" : "この URL で作る"}
              </Button>
            </div>
          </Card>
        </Form>
      </Page>
    </AdminShell>
  );
}
