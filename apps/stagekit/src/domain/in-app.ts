import { appendQuery } from "./link-url";

// How to open a link outside an SNS app's in-app browser, in Safari or Chrome.
// The schemes other than LINE's parameter are undocumented and can stop working without notice.

// Turns an http(s) URL into one that asks the host app to open it in the real browser.
type Opener = (url: string) => string;

// LINE opens a URL with this parameter in the external browser.
const lineExternal: Opener = (url) => {
  if (new URL(url).searchParams.has("openExternalBrowser")) return url;
  return appendQuery(url, "openExternalBrowser=1");
};
const instagramExternal: Opener = (url) => `instagram://extbrowser/?url=${encodeURIComponent(url)}`;
// Opens the default browser. A host that handles intents but finds no browser loads the fallback.
const androidIntent: Opener = (url) => {
  const { protocol } = new URL(url);
  return `intent://${url.slice(url.indexOf("://") + 3)}#Intent;scheme=${protocol.slice(0, -1)};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(url)};end`;
};

type App = "line" | "threads" | "instagram" | "facebook" | "x" | "tiktok";

// First match wins. null: no reliable way out for a single link, so it opens as usual.
const APPS: readonly { app: App; token: RegExp; ios: Opener | null; android: Opener | null }[] = [
  { app: "line", token: /\bLine\/\d/, ios: lineExternal, android: lineExternal },
  { app: "threads", token: /\bBarcelona\b/, ios: null, android: androidIntent },
  { app: "instagram", token: /\bInstagram\b/, ios: instagramExternal, android: androidIntent },
  { app: "facebook", token: /\bFB(AN|AV|_IAB)\/|MetaIAB Facebook/, ios: null, android: androidIntent },
  { app: "x", token: /\bTwitter/, ios: null, android: androidIntent },
  { app: "tiktok", token: /musical_ly|BytedanceWebview|\btrill_/, ios: null, android: androidIntent },
];

const findApp = (userAgent: string) => APPS.find((a) => a.token.test(userAgent));

// The SNS app whose in-app browser this is, whether or not links can leave it.
export const inAppBrowser = (userAgent: string): App | undefined => findApp(userAgent)?.app;

function detect(userAgent: string) {
  const os = /iPhone|iPad|iPod/.test(userAgent) ? "ios" : /Android/.test(userAgent) ? "android" : null;
  const found = findApp(userAgent);
  const open = os && found?.[os];
  return open ? { variant: `${found.app}-${os}`, open } : null;
}

// null when links open as usual: a normal browser, or an app with no way out.
export function openerFor(userAgent: string): Opener | null {
  return detect(userAgent)?.open ?? null;
}

// The public page's HTML differs per variant, so each one is cached on its own. "" is the untouched page.
export function cacheVariant(userAgent: string): string {
  return detect(userAgent)?.variant ?? "";
}

// Every value cacheVariant can return, for the purge.
export const CACHE_VARIANTS: readonly string[] = [
  "",
  ...APPS.flatMap(({ app, ios, android }) => [...(ios ? [`${app}-ios`] : []), ...(android ? [`${app}-android`] : [])]),
];
