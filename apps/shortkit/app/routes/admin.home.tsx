import { Button, Card, Empty, PageHead, Pager, Row, RowMain, Rows, TextField } from "@shp/ui";
import { CopyIconButton } from "@shp/ui/copy";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { parseForm, type FieldErrors } from "../../src/form";
import { ownHostnames, requireViewer, shortHost } from "../../src/host";
import { destination, Slug, Title } from "../../src/link";
import { createLink, listLinks } from "../../src/store";
import type { Route } from "./+types/admin.home";

const PageNumber = z.coerce.number().int().min(1).catch(1);

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const viewer = await requireViewer(request, env);
  const wanted = PageNumber.parse(new URL(request.url).searchParams.get("page"));
  return { ...(await listLinks(env.DB, viewer, wanted)), ...shortHost(request), isAdmin: viewer.isAdmin };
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

export default function AdminHome({ loaderData: { links, page, pages, host, origin, isAdmin }, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  return (
    <>
      <PageHead title="リンク" />
      <Form method="post" className="ui-card" noValidate>
        <TextField name="url" label="リンク元" inputMode="url" autoCapitalize="none" placeholder="https://example.com/…" defaultValue={actionData?.values.url} errors={actionData?.errors.url} />
        <TextField name="slug" label="短縮URL（任意）" prefix="/" maxLength={40} autoCapitalize="none" placeholder="自動で決まります" defaultValue={actionData?.values.slug} errors={actionData?.errors.slug} />
        <TextField name="title" label="タイトル（任意）" maxLength={80} defaultValue={actionData?.values.title} errors={actionData?.errors.title} />
        <div className="actions"><Button type="submit" variant="primary" disabled={sending}>短縮する</Button></div>
      </Form>
      <Card id="links" title="リンク一覧">
        {links.length === 0 ? <Empty>まだありません</Empty> : (
          <Rows>
            {links.map((link) => (
              <Row key={link.slug}>
                <Link to={`/admin/links/${link.slug}`} className="row-link">
                  {/* Only the destination is cut short: the end of the short address is what tells links apart. */}
                  <RowMain title={link.title || `${host}/${link.slug}`}>
                    {link.title && <span className="ui-row-sub">{`${host}/${link.slug}`}</span>}
                    <span className="ui-row-sub ui-truncate">{link.url}</span>
                    <span className="ui-row-sub">クリック {link.clicks}回{isAdmin && `・${link.ownerName}`}</span>
                  </RowMain>
                </Link>
                <CopyIconButton label={`${host}/${link.slug} をコピー`} title="リンクをコピー" text={`${origin}/${link.slug}`} />
              </Row>
            ))}
          </Rows>
        )}
        {/* The list is below the form, so another page opens at the top of the list, not of the screen. */}
        <Pager page={page} pages={pages} link={(to, look) => <Link to={`?page=${to}#links`} {...look} />} />
      </Card>
    </>
  );
}
