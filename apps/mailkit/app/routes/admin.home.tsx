import { buttonClass, Card, EmptyState, Icon, ICONS, Notice, PageHead, Pager, Row, RowMain, Rows } from "@shp/ui";
import { Link } from "react-router";
import { z } from "zod";
import { requireOperator } from "../../src/host";
import { listCampaigns, loadSettings } from "../../src/store";
import { StatusBadge, when } from "../campaign";
import type { Route } from "./+types/admin.home";

const PageNumber = z.coerce.number().int().min(1).catch(1);

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  await requireOperator(request, env);
  const wanted = PageNumber.parse(new URL(request.url).searchParams.get("page"));
  const [list, settings] = await Promise.all([listCampaigns(env.DB, wanted), loadSettings(env.DB)]);
  return { ...list, ready: settings !== null };
}

export default function AdminHome({ loaderData: { campaigns, page, pages, ready } }: Route.ComponentProps) {
  const empty = campaigns.length === 0;
  return (
    <>
      <PageHead title="メール" />
      {!ready && <Notice>メールを送るには、先に<Link to="/admin/settings">設定</Link>を済ませてください。</Notice>}
      <Card
        title="メール一覧"
        action={!empty && <Link to="/admin/new" aria-label="メールを作成" title="メールを作成" className={buttonClass("secondary", true)}><Icon d={ICONS.plus} /></Link>}
      >
        {empty ? (
          <EmptyState
            icon={ICONS.mail}
            title="メールはまだありません"
            action={<Link to="/admin/new" className={buttonClass("primary")}><Icon d={ICONS.plus} />メールを作成</Link>}
          />
        ) : (
          <Rows>
            {campaigns.map((c) => (
              <Row key={c.id}>
                <Link to={`/admin/campaigns/${c.id}`} className="row-link">
                  <RowMain title={c.subject} sub={c.sentAt ? `${when(c.sentAt)}・${c.recipients}人` : c.error ? "送信できませんでした" : `${when(c.createdAt)} に作成`} />
                </Link>
                <StatusBadge status={c.status} />
              </Row>
            ))}
          </Rows>
        )}
        <Pager page={page} pages={pages} link={(to, look) => <Link to={`?page=${to}`} {...look} />} />
      </Card>
    </>
  );
}
