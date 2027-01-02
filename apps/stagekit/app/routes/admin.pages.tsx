import { Badge, Button, Card, Empty, Input, Page, PageHead, Pager, Row, RowMain, Rows } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { useFlash, type Flash } from "@shp/ui/flash";
import { Form, Link, useFetcher } from "react-router";
import { z } from "zod";
import { requirePermission } from "../../src/auth/operator";
import { purgePublicPage } from "../../src/cache/public-page";
import { createDb, listOwnedPages, setSuspended } from "../../src/db/repo";
import { pagePath } from "../../src/domain/handle";
import type { Route } from "./+types/admin.pages";

// The pages of people with a space of their own, for whoever runs the site.
const PageNumber = z.coerce.number().int().min(1).catch(1);
const Change = z.object({ id: z.string().min(1), to: z.enum(["stopped", "public"]) });

const dayOf = (date: Date) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium" }).format(date);

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requirePermission(request, env, "managePages");
  const params = new URL(request.url).searchParams;
  const search = (params.get("q") ?? "").trim().toLowerCase();
  const { list, ...rest } = await listOwnedPages(createDb(env.DB), { search, page: PageNumber.parse(params.get("page")) });
  return { ...rest, search, list: list.map(({ id, handle, ownerEmail, createdAt, suspendedAt }) => ({ id, handle, ownerEmail, created: dayOf(createdAt), stopped: suspendedAt && dayOf(suspendedAt) })) };
}

export async function action({ request, context }: Route.ActionArgs): Promise<{ flash: Flash }> {
  const env = context.cloudflare.env;
  await requirePermission(request, env, "managePages");
  const change = Change.safeParse(Object.fromEntries(await request.formData()));
  if (!change.success) throw new Response("Bad Request", { status: 400 });
  const stop = change.data.to === "stopped";
  const address = await setSuspended(createDb(env.DB), change.data.id, stop);
  if (!address) return { flash: { kind: "error", text: "ページが見つかりません。画面を読み込み直してください" } };
  await purgePublicPage(new URL(pagePath(address), request.url));
  return { flash: { kind: "success", text: stop ? `${address} を停止しました` : `${address} を再開しました` } };
}

type Listed = Route.ComponentProps["loaderData"]["list"][number];

function StopOrResume({ page }: { page: Listed }) {
  const fetcher = useFetcher<typeof action>();
  useFlash(fetcher.data?.flash);
  const busy = fetcher.state !== "idle";
  const send = (to: z.infer<typeof Change>["to"]) => void fetcher.submit({ id: page.id, to }, { method: "post" });
  if (page.stopped) return <Button disabled={busy} onClick={() => send("public")}>再開</Button>;
  return (
    <ConfirmDialog
      title={`${page.handle} を停止しますか？`}
      trigger={(open) => <Button variant="danger" disabled={busy} onClick={open}>停止</Button>}
      action={<Button variant="destroy" disabled={busy} onClick={() => send("stopped")}>停止する</Button>}
    >
      公開ページが見られなくなり、本人も編集できなくなります。内容は残るので、あとで再開できます。
    </ConfirmDialog>
  );
}

export default function AdminPages({ loaderData }: Route.ComponentProps) {
  const { list, total, page, pages, search } = loaderData;
  return (
    <Page>
      <PageHead title="ページ一覧" />
      <Card title={search ? `「${search}」を含むページ（${total}）` : `自分のスペースを使う人のページ（${total}）`}>
        <Form role="search" className="flex gap-2">
          <Input key={search} type="search" name="q" defaultValue={search} placeholder="ページの名前" aria-label="ページの名前で探す" autoCapitalize="none" autoComplete="off" />
          <Button type="submit" className="shrink-0">探す</Button>
        </Form>
        {list.length === 0 ? (
          <Empty>{search ? "見つかりませんでした。" : "ページはまだありません。"}</Empty>
        ) : (
          <Rows>
            {list.map((item) => (
              <Row key={item.id} wrap>
                <RowMain
                  title={item.stopped ? item.handle : <a href={`/${item.handle}`} target="_blank" rel="noopener">{item.handle}</a>}
                  sub={item.ownerEmail}
                >
                  <span className="ui-row-sub">{item.stopped ? `${item.stopped} に停止` : `${item.created} に作成`}</span>
                </RowMain>
                {item.stopped ? <Badge tone="warn">停止中</Badge> : null}
                <StopOrResume page={item} />
              </Row>
            ))}
          </Rows>
        )}
        <Pager page={page} pages={pages} link={(to, look) => <Link to={`?${new URLSearchParams({ ...(search && { q: search }), page: String(to) })}`} {...look} />} />
      </Card>
    </Page>
  );
}
