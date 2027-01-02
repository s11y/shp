import { claimFeedCheck, updateFeed, type Db, type FeedRecord } from "../db/repo";
import { fetchFeed, findFeed } from "./fetch";

const MAX_AGE_MS = 30 * 60_000;

// Reads the feeds that were last checked a while ago. A feed that cannot be read keeps its articles until the next check.
export async function refreshFeeds(db: Db, studioId: string, feeds: FeedRecord[]): Promise<void> {
  const old = feeds.filter(({ checkedAt }) => checkedAt < Date.now() - MAX_AGE_MS);
  await Promise.all(
    old.map(async (feed) => {
      try {
        if (!(await claimFeedCheck(db, studioId, feed))) return;
        const items = await fetchFeed(feed.feedUrl).catch(() => null);
        if (items?.length) return await updateFeed(db, studioId, feed.url, { feedUrl: feed.feedUrl, items });
        // The blog may have moved its feed. An empty answer is more often a fault than a blog without articles.
        if (feed.feedUrl === feed.url) return;
        const found = await findFeed(feed.url);
        if (typeof found === "object" && found.items.length > 0) await updateFeed(db, studioId, feed.url, found);
      } catch (error) {
        console.warn("failed to refresh a feed", feed.feedUrl, String(error));
      }
    }),
  );
}
