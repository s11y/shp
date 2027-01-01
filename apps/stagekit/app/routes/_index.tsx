import { eq } from "drizzle-orm";
import { useEffect } from "react";
import { data } from "react-router";
import { PUBLIC_PAGE_TTL_SECONDS } from "../../src/cache/public-page";
import { createDb, getFeeds, getHomePage, getThemeSettings, getTracking } from "../../src/db/repo";
import { studios } from "../../src/db/schema";
import { feedArticle, type FeedArticle } from "../../src/domain/feed";
import { openerFor } from "../../src/domain/in-app";
import { secondsUntilChange, shownSections, wallClock } from "../../src/domain/schedule";
import { feedUrls, withExternalLinks } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";
import { tagUrl, withUtm } from "../../src/domain/tracking";
import { refreshFeeds } from "../../src/feed/refresh";
import { buildMeta, metaTags } from "../storefront/meta";
import { TrackingTags } from "../storefront/tracking-tags";
import { FeedArticles } from "../themes/feed";
import { ThemedPage } from "../themes/themed-page";
import type { Route } from "./+types/_index";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = createDb(context.cloudflare.env.DB);
  // Single-studio mode: the studio is the only row.
  const [studio] = await db.select().from(studios).limit(1);
  // No studio yet: the first operator to open /admin creates it. Until then the page is empty.
  const [page, theme, tracking, allFeeds] = studio
    ? await Promise.all([getHomePage(db, studio.id), getThemeSettings(db, studio.id), getTracking(db, studio.id), getFeeds(db, studio.id)])
    : [null, null, null, []];
  const sections = page?.sections ?? [];
  // Without a studio there are no blocks, so no time zone matters.
  const timeZone = studio?.timezone ?? "UTC";
  const now = Date.now();
  const shown = withUtm(shownSections(sections, wallClock(now, timeZone)), tracking?.utm);
  const shownUrls = new Set(feedUrls(shown));
  const feeds = allFeeds.filter(({ url }) => shownUrls.has(url));
  // The page never waits for another site: it shows what is stored, and the next one shows what this brings.
  if (studio) context.cloudflare.ctx.waitUntil(refreshFeeds(db, studio.id, feeds));
  const utm = tracking?.utm;
  const maxAge = secondsUntilChange(sections, now, timeZone, PUBLIC_PAGE_TTL_SECONDS);
  const loaded = {
    // Filtered here, so that a hidden block is in neither the HTML nor the data the browser gets.
    sections: withExternalLinks(shown, openerFor(request.headers.get("user-agent") ?? "")),
    feeds: Object.fromEntries([
      // Nothing for a feed that is not stored: the view would take it for one that is not saved yet.
      ...[...shownUrls].map((url) => [url, []]),
      ...feeds.map(({ url, items }) => [url, items.map((item) => feedArticle(utm ? { ...item, url: tagUrl(item.url, utm) } : item, timeZone))]),
    ]) as Record<string, FeedArticle[]>,
    theme: theme ? { themeKey: theme.themeKey, settings: theme.settings } : DEFAULT_THEME,
    tracking: { googleAnalyticsId: tracking?.googleAnalyticsId, metaPixelId: tracking?.metaPixelId },
    meta: buildMeta({
      studioName: studio?.name ?? "stagekit",
      pageTitle: page?.title ?? "",
      sections,
      origin: new URL(request.url).origin,
    }),
  };
  return data(loaded, { headers: { "Cache-Control": `public, max-age=${maxAge}` } });
}

export function headers({ loaderHeaders }: Route.HeadersArgs) {
  return loaderHeaders;
}

export function meta({ data }: Route.MetaArgs) {
  return data ? metaTags(data.meta) : [];
}

// Reports a click on anything the theme marked with data-stat. The anchor navigates as usual,
// and sendBeacon outlives the page. Only here, so the admin preview counts nothing.
function useClickCount() {
  useEffect(() => {
    const report = (event: MouseEvent) => {
      // A middle click opens the link; a right click only opens a menu.
      if (event.button > 1) return;
      const target = (event.target as Element).closest<HTMLElement>("[data-stat]")?.dataset.stat;
      if (target) navigator.sendBeacon("/api/click", target);
    };
    document.addEventListener("click", report);
    document.addEventListener("auxclick", report);
    return () => {
      document.removeEventListener("click", report);
      document.removeEventListener("auxclick", report);
    };
  }, []);
}

export default function Index({ loaderData }: Route.ComponentProps) {
  useClickCount();
  return (
    <>
      <TrackingTags {...loaderData.tracking} />
      <FeedArticles value={loaderData.feeds}>
        <ThemedPage theme={loaderData.theme} sections={loaderData.sections} />
      </FeedArticles>
    </>
  );
}
