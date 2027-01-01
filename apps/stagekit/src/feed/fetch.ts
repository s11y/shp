import { MAX_FEED_ITEMS, type FeedItem } from "../domain/feed";
import { findFeedUrl, ITEM_END, parseFeed } from "./parse";

const TIMEOUT_MS = 5000;
// YouTube names its feed 860 KB into the page.
const MAX_BYTES = 2 * 1024 * 1024;

function decoderFor(contentType: string, start: Uint8Array): TextDecoder {
  const declared = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /^\s*<\?xml[^>]*encoding=["']([\w-]+)/i.exec(new TextDecoder("latin1").decode(start.subarray(0, 200)))?.[1];
  try {
    return new TextDecoder(declared ?? "utf-8");
  } catch {
    return new TextDecoder();
  }
}

// The text up to the last item that is shown: a podcast's feed can be 20 MB.
async function readStart(response: Response): Promise<string> {
  const reader = response.body!.getReader();
  let decoder: TextDecoder | undefined;
  let text = "";
  let bytes = 0;
  let items = 0;
  // What an end tag split between two chunks starts with.
  let tail = "";
  while (bytes < MAX_BYTES && items < MAX_FEED_ITEMS) {
    const { done, value } = await reader.read();
    if (done) return text;
    decoder ??= decoderFor(response.headers.get("content-type") ?? "", value);
    const chunk = decoder.decode(value, { stream: true });
    items += [...(tail + chunk).matchAll(ITEM_END)].filter((end) => end.index + end[0].length > tail.length).length;
    tail = (tail + chunk).slice(-7);
    text += chunk;
    bytes += value.byteLength;
  }
  // What was read is good, whatever becomes of the rest.
  await reader.cancel().catch(() => {});
  return text;
}

async function read(url: string): Promise<{ text: string; url: string }> {
  const response = await fetch(url, {
    // Covers the body too.
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "user-agent": "Mozilla/5.0 (compatible; feed reader)", accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5" },
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`${response.status} from a feed`);
  }
  return { text: await readStart(response), url: response.url || url };
}

// Throws when the site does not answer. Null when what it answers is not a feed.
export async function fetchFeed(feedUrl: string): Promise<FeedItem[] | null> {
  const { text, url } = await read(feedUrl);
  return parseFeed(text, url);
}

export type FoundFeed = { feedUrl: string; items: FeedItem[] };

// The feed at a URL the owner typed: the URL's own, or the one its page names.
export async function findFeed(typed: string): Promise<FoundFeed | "unreachable" | "none"> {
  try {
    const page = await read(typed);
    const own = parseFeed(page.text, page.url);
    if (own) return { feedUrl: typed, items: own };
    const feedUrl = findFeedUrl(page.text, page.url);
    const items = feedUrl && (await fetchFeed(feedUrl));
    return items ? { feedUrl, items } : "none";
  } catch {
    return "unreachable";
  }
}
