import { AdminShell, Brand, BRAND_LINK, Card, NAV_ITEM, Page, PageHead } from "@shp/ui";
import { redirect } from "react-router";
import { requireIdentity } from "../../src/auth/operator";
import { getOwnStudio } from "../../src/db/repo";
import { adminLinks } from "../admin/chrome";
import type { Route } from "./+types/admin.stopped";

// All that the owner of a stopped page sees of the admin.
export const links = adminLinks;

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { sub, email, space } = await requireIdentity(request, env);
  const studio = space === "own" ? await getOwnStudio(env.DB, sub) : null;
  if (!studio?.suspended) throw redirect("/admin");
  return { url: `${new URL(request.url).host}/${studio.address}`, operator: { email } };
}

export default function AdminStopped({ loaderData }: Route.ComponentProps) {
  return (
    <AdminShell
      brand={<span className={BRAND_LINK}><Brand name="stagekit" /></span>}
      operator={loaderData.operator}
      nav={null}
      end={<a href="/_gateway/account" className={NAV_ITEM}>アカウント</a>}
    >
      <title>stagekit</title>
      <Page>
        <PageHead title="ページは停止中です" />
        <Card title={loaderData.url}>
          <p className="m-0">このページは運営者が停止しました。公開されておらず、編集もできません。くわしくは運営者に問い合わせてください。</p>
        </Card>
      </Page>
    </AdminShell>
  );
}
