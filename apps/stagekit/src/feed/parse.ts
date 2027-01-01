import { XMLParser } from "fast-xml-parser";
import { MAX_FEED_ITEMS, type FeedItem } from "../domain/feed";
import { isWebUrl } from "../domain/link-url";

// The end of each item, in RSS and in Atom.
export const ITEM_END = /<\/(?:item|entry)\s*>/g;

// Entities are left alone here, and decoded in the few fields that are read: a whole article may come along.
const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: false });

type Xml = string | { [name: string]: Xml | undefined } | Xml[] | undefined;
const list = (node: Xml): Xml[] => (Array.isArray(node) ? node : node === undefined ? [] : [node]);
const child = (node: Xml, name: string): Xml => (node && typeof node === "object" && !Array.isArray(node) ? node[name] : undefined);
// Text with attributes comes as an object.
const textOf = (node: Xml): string => {
  const [first] = list(node);
  return typeof first === "string" ? first : String(child(first, "#text") ?? "");
};

const ENTITIES = new Map(Object.entries({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" }));
function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (entity, decimal, hex, name) => {
    if (name) return ENTITIES.get(name) ?? entity;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

// Only tags that style text: a title may be about "Vec<T>".
const STYLING_TAG = /<\/?(?:a|b|br|code|em|font|i|mark|s|small|span|strong|sub|sup|u|wbr)(?:\s[^<>]*)?\/?>/gi;
const ANY_TAG = /<[^<>]*>/g;
// Enough for the start of a text, whatever a site sends.
const MAX_HTML = 5000;
// A title may be HTML inside the XML, and is then escaped twice.
function plain(node: Xml, tag: RegExp, max: number): string {
  const text = decode(decode(textOf(node).slice(0, MAX_HTML)).replace(tag, " ")).replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, max).join("");
}

const MAX_URL = 2000;
function webUrl(text: string, base: string): string | undefined {
  if (text.length > MAX_URL) return undefined;
  const typed = decode(text).trim();
  const url = typed && URL.canParse(typed, base) ? new URL(typed, base).href : "";
  return isWebUrl(url) ? url : undefined;
}

function linkOf(item: Xml, base: string): string | undefined {
  const links = list(child(item, "link"));
  const page = links.find((link) => ["alternate", undefined].includes(child(link, "@_rel") as string | undefined));
  const typed = textOf(child(page, "@_href")) || textOf(page);
  // Without a link, the id of the article may be its URL. Resolved against the site, any other id would look like one.
  const id = textOf(child(item, "guid"));
  return webUrl(typed || (isWebUrl(id) ? id : ""), base);
}

function imageOf(item: Xml, base: string): string | undefined {
  const media = [item, child(item, "media:group")];
  const pictures = [
    ...media.flatMap((node) => list(child(node, "media:thumbnail"))),
    // Podcasts and videos are enclosures too. Zenn calls the type of its images "false".
    ...[...media.flatMap((node) => list(child(node, "media:content"))), ...list(child(item, "enclosure"))].filter(
      (file) => child(file, "@_medium") === "image" || /^(image\/|false$)/.test(textOf(child(file, "@_type"))),
    ),
    ...list(child(item, "itunes:image")),
  ];
  return pictures
    .map((picture) => webUrl(textOf(child(picture, "@_url")) || textOf(child(picture, "@_href")) || textOf(picture), base))
    .find((url) => url?.startsWith("https://"));
}

// Some sites write year 1 or 9999 for no date.
const LATEST = Date.UTC(2100, 0);

function itemOf(item: Xml, base: string): FeedItem[] {
  const url = linkOf(item, base);
  // Posts of a social network have no title.
  const title = plain(child(item, "title"), STYLING_TAG, 200) || plain(child(item, "description") ?? child(item, "summary") ?? child(item, "content"), ANY_TAG, 100);
  if (!url || !title) return [];
  const published = Date.parse(["pubDate", "published", "dc:date", "updated"].map((name) => textOf(child(item, name))).find(Boolean) ?? "");
  return [{ title, url, publishedAt: published > 0 && published < LATEST ? published : undefined, image: imageOf(item, base) }];
}

const FEED_ROOT = /<(?:rss|feed|rdf:RDF)[\s>]/;

// The newest articles of an RSS or Atom feed, or null for anything else. `text` may stop anywhere.
export function parseFeed(text: string, url: string): FeedItem[] | null {
  // Parsing a whole web page as XML would only waste time.
  if (!FEED_ROOT.test(text.slice(0, 5000))) return null;
  const ends = [...text.matchAll(ITEM_END)].slice(0, MAX_FEED_ITEMS);
  const last = ends.at(-1);
  let xml: Xml;
  try {
    // The parser takes a document whose tags are not all closed.
    xml = parser.parse(last ? text.slice(0, last.index + last[0].length) : text) as Xml;
  } catch {
    return null;
  }
  const atom = child(xml, "feed");
  // RSS 1.0 keeps its items beside the channel.
  const rdf = child(xml, "rdf:RDF");
  const channel = child(child(xml, "rss") ?? rdf, "channel");
  if (atom === undefined && channel === undefined) return null;
  const items = list(atom ? child(atom, "entry") : child(rdf ?? channel, "item"));
  return items.slice(0, MAX_FEED_ITEMS).flatMap((item) => itemOf(item, url));
}

// The feed a web page names in its <link rel="alternate">. The first one is the site's own; comments come later.
export function findFeedUrl(html: string, pageUrl: string): string | null {
  for (const [tag] of html.matchAll(/<link\s[^<>]*>/gi)) {
    const attribute = (name: string) => {
      const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
      return match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
    };
    if (!/\balternate\b/i.test(attribute("rel")) || !/^application\/(rss|atom)\+xml/i.test(attribute("type"))) continue;
    const url = webUrl(attribute("href"), pageUrl);
    if (url) return url;
  }
  return null;
}
