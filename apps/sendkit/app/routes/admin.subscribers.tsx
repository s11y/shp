import { Badge, Button, buttonClass, Card, EmptyState, Icon, ICONS, IconButton, Input, PageHead, Pager, Row, RowMain, Rows } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { CopyIconButton } from "@shp/ui/copy";
import { useFlash } from "@shp/ui/flash";
import { Form, Link, useNavigation } from "react-router";
import { z } from "zod";
import { publicOrigin, requireOperator } from "../../src/host";
import { countActive, listSubscribers, removeSubscriber, type SubscriberStatus } from "../../src/store";
import { when } from "../campaign";
import type { Route } from "./+types/admin.subscribers";

const PageNumber = z.coerce.number().int().min(1).catch(1);

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireOperator(request, env);
  const { searchParams } = new URL(request.url);
  const search = (searchParams.get("q") ?? "").trim().toLowerCase();
  const [list, active] = await Promise.all([listSubscribers(env.DB, search, PageNumber.parse(searchParams.get("page"))), countActive(env.DB)]);
  return { ...list, active, search, signup: publicOrigin(request) };
}

export async function action({ request, context: { env } }: Route.ActionArgs) {
  await requireOperator(request, env);
  await removeSubscriber(env.DB, String((await request.formData()).get("id")));
  return { flash: { kind: "success" as const, text: "購読者を削除しました" } };
}

const LABEL: Record<SubscriberStatus, string> = { pending: "確認待ち", active: "購読中", unsubscribed: "解除", bounced: "届かない", complained: "迷惑メール報告", removed: "" };

export default function Subscribers({ loaderData: { subscribers, page, pages, active, search, signup }, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  useFlash(actionData?.flash);
  const nobody = subscribers.length === 0 && !search;
  return (
    <>
      <PageHead title="購読者" />
      <Card title="登録ページ" hint="この URL を知らせて、購読者を集めます">
        <Rows>
          <Row>
            <RowMain title={signup.replace(/^https?:\/\//, "")} />
            <a className={buttonClass("secondary", true)} href={signup} target="_blank" rel="noreferrer" aria-label="登録ページを開く" title="登録ページを開く"><Icon d={ICONS.open} /></a>
            <CopyIconButton label="登録ページの URL をコピー" title="登録ページの URL をコピー" text={signup} />
          </Row>
        </Rows>
      </Card>
      <Card
        title="購読者一覧"
        hint={nobody ? undefined : `購読中 ${active}人`}
        action={
          !nobody && (
            <div className="actions">
              <a href="/admin/subscribers.csv" download className={buttonClass("secondary", true)} aria-label="CSV でダウンロード" title="CSV でダウンロード"><Icon d={ICONS.download} /></a>
              <Link to="/admin/import" className={buttonClass("secondary", true)} aria-label="CSV から追加" title="CSV から追加"><Icon d={ICONS.upload} /></Link>
            </div>
          )
        }
      >
        {nobody ? (
          <EmptyState
            icon={ICONS.people}
            title="購読者はまだいません"
            hint="登録ページから登録した人が、ここに並びます"
            action={<Link to="/admin/import" className={buttonClass("secondary")}><Icon d={ICONS.upload} />CSV から追加</Link>}
          />
        ) : (
          <>
            <Form className="search" role="search">
              <Input key={search} name="q" type="search" aria-label="メールアドレスで探す" placeholder="メールアドレスで探す" defaultValue={search} />
              <Button type="submit">探す</Button>
            </Form>
            {subscribers.length === 0 && <p className="ui-empty">見つかりませんでした</p>}
            <Rows>
              {subscribers.map((s) => (
                <Row key={s.id}>
                  <RowMain title={s.email} sub={`${when(s.confirmedAt ?? s.createdAt)}・${s.source === "form" ? "登録ページ" : "CSV"}`} truncate>
                    {s.syncError && <span className="ui-error-text">{`Resend に登録できません：${s.syncError}`}</span>}
                  </RowMain>
                  <Badge tone={s.status === "active" ? "dark" : undefined}>{LABEL[s.status]}</Badge>
                  <ConfirmDialog
                    title="この購読者を削除しますか？"
                    trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label={`${s.email} を削除`} onClick={open} />}
                    action={<Button type="submit" form="remove" variant="destroy" name="id" value={s.id} disabled={busy}>削除する</Button>}
                  >
                    {s.email} には送られなくなります。解除した記録も消えるので、CSV から追加すると、また送られます。
                  </ConfirmDialog>
                </Row>
              ))}
            </Rows>
            <Pager page={page} pages={pages} link={(to, look) => <Link to={`?${new URLSearchParams({ ...(search && { q: search }), page: String(to) })}`} {...look} />} />
          </>
        )}
      </Card>
      <Form method="post" id="remove" />
    </>
  );
}
