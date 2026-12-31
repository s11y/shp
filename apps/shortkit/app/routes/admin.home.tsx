import { buttonClass, Card, EmptyState, Icon, ICONS, PageHead, Pager, Row, RowMain, Rows } from "@shp/ui";
import { CopyIconButton } from "@shp/ui/copy";
import { Link } from "react-router";
import { z } from "zod";
import { requireViewer, shortHost } from "../../src/host";
import { listLinks } from "../../src/store";
import type { Route } from "./+types/admin.home";

const PageNumber = z.coerce.number().int().min(1).catch(1);

export async function loader({ request, context: { env } }: Route.LoaderArgs) {
  const viewer = await requireViewer(request, env);
  const wanted = PageNumber.parse(new URL(request.url).searchParams.get("page"));
  return { ...(await listLinks(env.DB, viewer, wanted)), ...shortHost(request) };
}

export default function AdminHome({ loaderData: { links, page, pages, host, origin } }: Route.ComponentProps) {
  const empty = links.length === 0;
  return (
    <>
      <PageHead title="リンク" />
      <Card
        title="リンク一覧"
        action={!empty && <Link to="/admin/new" aria-label="短縮URLを作成" title="短縮URLを作成" className={buttonClass("secondary", true)}><Icon d={ICONS.plus} /></Link>}
      >
        {empty ? (
          <EmptyState
            icon={ICONS.link}
            title="リンクはまだありません"
            action={<Link to="/admin/new" className={buttonClass("primary")}><Icon d={ICONS.plus} />短縮URLを作成</Link>}
          >
            短縮URLを作ると、ここに並びます。
          </EmptyState>
        ) : (
          <Rows>
            {links.map((link) => (
              <Row key={link.slug}>
                <Link to={`/admin/links/${link.slug}`} className="row-link">
                  {/* Only the destination is cut short: the end of the short address is what tells links apart. */}
                  <RowMain title={link.title || `${host}/${link.slug}`}>
                    {link.title && <span className="ui-row-sub">{`${host}/${link.slug}`}</span>}
                    <span className="ui-row-sub ui-truncate">{link.url}</span>
                    <span className="ui-row-sub">クリック {link.clicks}回</span>
                  </RowMain>
                </Link>
                <CopyIconButton label={`${host}/${link.slug} をコピー`} title="リンクをコピー" text={`${origin}/${link.slug}`} />
              </Row>
            ))}
          </Rows>
        )}
        <Pager page={page} pages={pages} link={(to, look) => <Link to={`?page=${to}`} {...look} />} />
      </Card>
    </>
  );
}
