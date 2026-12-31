import { inAppBrowser } from "./in-app";

// Where a view came from and on what kind of device. Only these names are ever stored: a Referer or
// User-Agent could tell visitors apart, and a visitor could fill the table with made-up ones.
export const SOURCES = ["instagram", "threads", "facebook", "x", "tiktok", "line", "youtube", "google", "yahoo", "bing", "other", "direct"] as const;
export type Source = (typeof SOURCES)[number];

export const DEVICES = ["mobile", "tablet", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

export type Visit = { source: Source; device: Device };

type NamedSource = Exclude<Source, "other" | "direct">;

// `host` also matches the package name in an Android app's referrer (android-app://com.twitter.android/).
// `utm` lists the other values of utm_source that mean the same; the source's own name always counts.
const KNOWN: Record<NamedSource, { host: RegExp; utm?: readonly string[] }> = {
  instagram: { host: /(^|\.)instagram\.com$|^com\.instagram\.android$/, utm: ["ig"] },
  threads: { host: /(^|\.)threads\.(com|net)$|^com\.instagram\.barcelona$/ },
  facebook: { host: /(^|\.)(facebook\.com|fb\.me)$|^com\.facebook\.katana$/, utm: ["fb"] },
  x: { host: /^t\.co$|(^|\.)(x|twitter)\.com$|^com\.twitter\.android$/, utm: ["twitter"] },
  tiktok: { host: /(^|\.)tiktok\.com$/ },
  line: { host: /(^|\.)line\.me$|^jp\.naver\.line\.android$/ },
  youtube: { host: /(^|\.)(youtube\.com|youtu\.be)$|^com\.google\.android\.youtube$/ },
  // Search only: mail.google.com and the like are other sites.
  google: { host: /^(www\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$|^com\.google\.android\.googlequicksearchbox$/ },
  yahoo: { host: /^((www|m|([a-z]{2}\.)?search)\.)?yahoo\.(com|co\.jp)$/ },
  bing: { host: /(^|\.)bing\.com$/ },
};

const find = (test: (name: NamedSource) => boolean) => (Object.keys(KNOWN) as NamedSource[]).find(test);

function sourceOf(request: Request): Source {
  const url = new URL(request.url);
  // The owner put this on the link they shared, so it beats what the browser says.
  const utm = url.searchParams.get("utm_source")?.trim().toLowerCase();
  const referrer = URL.parse(request.headers.get("referer") ?? "")?.hostname;
  const site = referrer === url.hostname ? undefined : referrer;
  return (
    (utm && find((name) => name === utm || KNOWN[name].utm?.includes(utm) === true)) ||
    // SNS apps often send no Referer, but their in-app browsers name themselves.
    inAppBrowser(request.headers.get("user-agent") ?? "") ||
    (site && find((name) => KNOWN[name].host.test(site))) ||
    (utm || site ? "other" : "direct")
  );
}

// An iPad's Safari says it is a Mac, so it counts as a desktop.
function deviceOf(userAgent: string): Device {
  if (/iPad|Tablet/.test(userAgent)) return "tablet";
  if (/Mobi|iPhone|iPod/.test(userAgent)) return "mobile";
  // Android browsers leave "Mobile" out on a tablet.
  return /Android/.test(userAgent) ? "tablet" : "desktop";
}

export const visitOf = (request: Request): Visit => ({
  source: sourceOf(request),
  device: deviceOf(request.headers.get("user-agent") ?? ""),
});
