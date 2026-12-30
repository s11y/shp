import { Breadcrumb, Button, buttonClass, Card, Icon, ICONS, IconButton, PageHead, Row, RowMain, Rows, TextField } from "@shp/ui";
import { CopyIconButton } from "@shp/ui/copy";
import { DailyChart, shortDate } from "@shp/ui/line-chart";
import { rejected, saved, useFlash } from "@shp/ui/flash";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm } from "../../src/form";
import { ownHostnames, requireViewer, shortHost } from "../../src/host";
import { destination } from "../../src/link";
import { dailyClicks, deleteLink, linkFor, updateUrl } from "../../src/store";
import type { Route } from "./+types/admin.link";

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const viewer = await requireViewer(request, env);
  const link = (await linkFor(env.DB, viewer, params.slug)) ?? notFound();
  const { host, origin } = shortHost(request);
  return { link, days: await dailyClicks(env.DB, link.slug, Date.now()), address: `${host}/${link.slug}`, href: `${origin}/${link.slug}` };
}

export async function action({ request, params, context: { env } }: Route.ActionArgs) {
  const viewer = await requireViewer(request, env);
  if (!(await linkFor(env.DB, viewer, params.slug))) notFound();
  const body = await request.formData();
  if (body.get("intent") === "delete") {
    await deleteLink(env.DB, viewer, params.slug);
    return redirect("/admin");
  }
  const form = parseForm(z.object({ url: destination(ownHostnames(request)) }), body);
  if (!form.ok) return data({ ...rejected(form.errors), url: String(body.get("url") ?? "") }, 400);
  await updateUrl(env.DB, viewer, params.slug, form.data.url);
  return { ...saved(), url: form.data.url };
}

export default function AdminLink({ loaderData: { link, days, address, href }, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  useFlash(actionData?.flash);
  return (
    <>
      <Breadcrumb current={link.slug}><Link to="/admin">リンク</Link></Breadcrumb>
      <PageHead title={link.slug}>
        <IconButton type="submit" form="delete" variant="danger" icon={ICONS.trash} label="リンクを削除" name="intent" value="delete" />
      </PageHead>
      <Card title="短縮URL">
        <Rows>
          <Row>
            <RowMain title={address} />
            <a className={buttonClass("secondary", true)} href={href} target="_blank" rel="noreferrer" aria-label="リンクを開く" title="リンクを開く"><Icon d={ICONS.open} /></a>
            <CopyIconButton label="リンクをコピー" title="リンクをコピー" text={href} />
          </Row>
        </Rows>
      </Card>
      {/* A new key shows the address as it was stored. A refused one stays as typed. */}
      <Form method="post" className="ui-card" key={`${link.slug} ${link.url}`} noValidate>
        <TextField name="url" label="リンク元" inputMode="url" autoCapitalize="none" defaultValue={actionData?.ok === false ? actionData.url : link.url} errors={actionData?.errors.url} />
        <div className="actions"><Button type="submit" variant="primary" disabled={sending}>保存する</Button></div>
      </Form>
      <Card title="クリック数" hint={`全部で ${link.clicks}回・過去30日は ${days.reduce((sum, day) => sum + day.count, 0)}回`}>
        <DailyChart days={days} />
        {/* The chart shows its values only to a pointer. This is for a screen reader. */}
        <ol className="ui-sr-only">{days.map((day) => <li key={day.date}>{`${shortDate(day.date)} ${day.count}回`}</li>)}</ol>
      </Card>
      <Form method="post" id="delete" onSubmit={(e) => { if (!confirm("このリンクを削除しますか？ 短縮URLは開けなくなります。")) e.preventDefault(); }} />
    </>
  );
}
