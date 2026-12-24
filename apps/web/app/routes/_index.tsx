import { eq } from "drizzle-orm";
import { createDb, getHomePage, getThemeSettings } from "../../src/db/repo";
import { studios } from "../../src/db/schema";
import { openerFor } from "../../src/domain/in-app";
import { withExternalLinks } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";
import { buildMeta, metaTags } from "../storefront/meta";
import { ThemedPage } from "../themes/themed-page";
import type { Route } from "./+types/_index";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = createDb(context.cloudflare.env.DB);
  // Single-studio mode: the studio is the only row.
  const [studio] = await db.select().from(studios).limit(1);
  // No studio yet: the first operator to open /admin creates it. Until then the page is empty.
  const [page, theme] = studio
    ? await Promise.all([getHomePage(db, studio.id), getThemeSettings(db, studio.id)])
    : [null, null];
  const sections = page?.sections ?? [];
  return {
    sections: withExternalLinks(sections, openerFor(request.headers.get("user-agent") ?? "")),
    theme: theme ? { themeKey: theme.themeKey, settings: theme.settings } : DEFAULT_THEME,
    meta: buildMeta({
      studioName: studio?.name ?? "Stagekit",
      pageTitle: page?.title ?? "",
      sections,
      origin: new URL(request.url).origin,
    }),
  };
}

export function meta({ data }: Route.MetaArgs) {
  return data ? metaTags(data.meta) : [];
}

export default function Index({ loaderData }: Route.ComponentProps) {
  return <ThemedPage theme={loaderData.theme} sections={loaderData.sections} />;
}
