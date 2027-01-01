import { Breadcrumb, Button, buttonClass, Card, Icon, ICONS, IconButton, PageHead, Row, RowMain, Rows, TextField } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { CopyIconButton } from "@shp/ui/copy";
import { DailyChart, shortDate } from "@shp/ui/line-chart";
import { QrCode } from "@shp/ui/qr-code";
import { rejected, saved, useFlash } from "@shp/ui/flash";
import { useUnsaved } from "@shp/ui/unsaved";
import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { notFound, parseForm } from "../../src/form";
import { ownHostnames, requireViewer, shortHost } from "../../src/host";
import { destination, Title } from "../../src/link";
import { qrCode } from "../../src/qr";
import { dailyClicks, deleteLink, linkFor, updateLink } from "../../src/store";
import type { Route } from "./+types/admin.link";

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const viewer = await requireViewer(request, env);
  const link = (await linkFor(env.DB, viewer, params.slug)) ?? notFound();
  const { host, origin } = shortHost(request);
  const href = `${origin}/${link.slug}`;
  return { link, days: await dailyClicks(env.DB, link.slug, Date.now()), address: `${host}/${link.slug}`, href, qr: qrCode(href) };
}

export async function action({ request, params, context: { env } }: Route.ActionArgs) {
  const viewer = await requireViewer(request, env);
  if (!(await linkFor(env.DB, viewer, params.slug))) notFound();
  const body = await request.formData();
  if (body.get("intent") === "delete") {
    await deleteLink(env.DB, viewer, params.slug);
    return redirect("/admin");
  }
  const form = parseForm(z.object({ url: destination(ownHostnames(request)), title: Title }), body);
  if (!form.ok) return data({ ...rejected(form.errors), values: { url: String(body.get("url") ?? ""), title: String(body.get("title") ?? "") } }, 400);
  await updateLink(env.DB, viewer, params.slug, form.data);
  return saved();
}

export default function AdminLink({ loaderData: { link, days, address, href, qr }, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  useFlash(actionData?.flash);
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const unsaved = useUnsaved(form, actionData?.ok ? actionData : null);
  const name = link.title || link.slug;
  const values = actionData?.ok === false ? actionData.values : link;
  return (
    <>
      <Breadcrumb current={name}><Link to="/admin">リンク</Link></Breadcrumb>
      <PageHead title={name}>
        <ConfirmDialog
          title="このリンクを削除しますか？"
          trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label="リンクを削除" onClick={open} />}
          action={<Button type="submit" form="delete" variant="destroy" name="intent" value="delete" disabled={sending}>削除する</Button>}
        >
          短縮URLは開けなくなります。
        </ConfirmDialog>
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
      <QrCode {...qr} label={`${address} のQRコード`} fileName={link.slug} />
      {/* A new key shows the values as they were stored. Refused ones stay as typed. */}
      <Form method="post" className="ui-card" key={JSON.stringify([link.slug, link.url, link.title])} ref={setForm} noValidate>
        <TextField name="url" label="リンク元" inputMode="url" autoCapitalize="none" defaultValue={values.url} errors={actionData?.errors.url} />
        <TextField name="title" label="タイトル（任意）" maxLength={80} defaultValue={values.title} errors={actionData?.errors.title} />
        <div className="actions"><Button type="submit" variant="primary" disabled={sending || !unsaved}>保存する</Button></div>
      </Form>
      <Card title="クリック数" hint={`全部で ${link.clicks}回・過去30日は ${days.reduce((sum, day) => sum + day.count, 0)}回`}>
        <DailyChart days={days} />
        {/* The chart shows its values only to a pointer. This is for a screen reader. */}
        <ol className="ui-sr-only">{days.map((day) => <li key={day.date}>{`${shortDate(day.date)} ${day.count}回`}</li>)}</ol>
      </Card>
      <Form method="post" id="delete" />
    </>
  );
}
