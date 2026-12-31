import { Breadcrumb, Button, PageHead, TextField } from "@shp/ui";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { parseForm, type FieldErrors } from "../../src/form";
import { ownHostnames, requireViewer } from "../../src/host";
import { destination, Slug, Title } from "../../src/link";
import { createLink } from "../../src/store";
import type { Route } from "./+types/admin.new";

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireViewer(request, env);
  return null;
}

export async function action({ request, context: { env } }: Route.ActionArgs) {
  const viewer = await requireViewer(request, env);
  const body = await request.formData();
  const values = { url: String(body.get("url") ?? ""), slug: String(body.get("slug") ?? ""), title: String(body.get("title") ?? "") };
  const refused = (errors: FieldErrors, status: number) => data({ errors, values }, status);
  const form = parseForm(z.object({
    url: destination(ownHostnames(request)),
    // Left empty, one is made up.
    slug: z.string().trim().transform((text) => text || null).pipe(Slug.nullable()),
    title: Title,
  }), body);
  if (!form.ok) return refused(form.errors, 400);
  const slug = await createLink(env.DB, viewer.id, form.data, form.data.slug);
  if (!slug) return refused({ slug: ["その文字はもう使われています。別の文字にしてください"] }, 409);
  return redirect(`/admin/links/${slug}`);
}

export default function NewLink({ actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  return (
    <>
      <Breadcrumb current="短縮URLを作成"><Link to="/admin">リンク</Link></Breadcrumb>
      <PageHead title="短縮URLを作成" />
      <Form method="post" className="ui-card" noValidate>
        <TextField name="url" label="リンク元" inputMode="url" autoCapitalize="none" placeholder="https://example.com/…" defaultValue={actionData?.values.url} errors={actionData?.errors.url} />
        <TextField name="slug" label="短縮URL（任意）" prefix="/" maxLength={40} autoCapitalize="none" placeholder="自動で決まります" defaultValue={actionData?.values.slug} errors={actionData?.errors.slug} />
        <TextField name="title" label="タイトル（任意）" maxLength={80} defaultValue={actionData?.values.title} errors={actionData?.errors.title} />
        <div className="actions"><Button type="submit" variant="primary" disabled={sending}>短縮する</Button></div>
      </Form>
    </>
  );
}
