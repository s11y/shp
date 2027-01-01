import { claimFeedCheck, saveFeedItems, type Db, type FeedRecord } from "../db/repo";
import { fetchFeed } from "./fetch";

const MAX_AGE_MS = 30 * 60_000;

// Reads the feeds that were last checked a while ago. A feed that cannot be read keeps its articles until the next check.
export async function refreshFeeds(db: Db, feeds: FeedRecord[]): Promise<void> {
  const old = feeds.filter(({ checkedAt }) => checkedAt < Date.now() - MAX_AGE_MS);
  await Promise.all(
    old.map(async (feed) => {
      try {
        if (!(await claimFeedCheck(db, feed))) return;
        const items = await fetchFeed(feed.feedUrl);
        if (items) await saveFeedItems(db, feed.url, items);
      } catch (error) {
        console.warn("failed to refresh a feed", feed.feedUrl, String(error));
      }
    }),
  );
}
