import { z } from "zod";
import { isWebUrl } from "./link-url";
import { wallClock } from "./schedule";

export const MAX_FEED_ITEMS = 10;

// One article of a feed, as it is stored.
export const FeedItem = z.object({
  title: z.string().min(1),
  url: z.string().refine(isWebUrl),
  // Epoch milliseconds. Not every feed has it.
  publishedAt: z.number().optional(),
  image: z.string().startsWith("https://").optional(),
});
export type FeedItem = z.infer<typeof FeedItem>;

// What the page shows of one. `date` is the day in the studio's time zone, as YYYY-MM-DD.
export type FeedArticle = { title: string; url: string; date?: string; image?: string };

export const feedArticle = ({ publishedAt, ...item }: FeedItem, timeZone: string): FeedArticle => ({
  ...item,
  date: publishedAt === undefined ? undefined : wallClock(publishedAt, timeZone).slice(0, 10),
});
