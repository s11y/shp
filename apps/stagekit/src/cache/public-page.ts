import { CACHE_VARIANTS, cacheVariant } from "../domain/in-app";

// How long a stored copy lives at most. The page asks for less when a block's period starts or ends sooner.
export const PUBLIC_PAGE_TTL_SECONDS = 60;

const edgeCache = () => (caches as CacheStorage & { default: Cache }).default;

// The public page has one URL, so the key ignores the query string (no cache busting by `?x=`).
// `variant` is one of CACHE_VARIANTS: in-app browsers can get different HTML from normal ones.
function cacheKey(url: string, variant: string): Request {
  return new Request(new URL(variant ? `/?inapp=${variant}` : "/", url).href);
}

// Names the build that rendered a copy. The files its HTML points to are gone once another build is deployed.
const BUILD_HEADER = "X-Build";

export async function servePublicPage(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  build: string,
  render: () => Promise<Response>,
): Promise<Response> {
  const cache = edgeCache();
  const key = cacheKey(request.url, cacheVariant(request.headers.get("user-agent") ?? ""));
  const hit = await cache.match(key);
  if (hit?.headers.get(BUILD_HEADER) === build) return browserRevalidates(hit);

  const rendered = await render();
  if (rendered.status !== 200) return rendered;
  const response = new Response(rendered.body, rendered);
  response.headers.set(BUILD_HEADER, build);

  // Redirects and errors are never stored, nor is a page about to change. Browsers revalidate so a purge
  // shows up at once.
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get("Cache-Control") ?? "")?.[1] ?? 0);
  if (maxAge > 0) ctx.waitUntil(cache.put(key, response.clone()));

  return browserRevalidates(response);
}

export function browserRevalidates(response: Response): Response {
  const out = new Response(response.body, response);
  out.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  return out;
}

// PR-5 calls this after saving. Pass the request URL of the admin save.
export async function purgePublicPage(requestUrl: string): Promise<boolean> {
  const deleted = await Promise.all(CACHE_VARIANTS.map((v) => edgeCache().delete(cacheKey(requestUrl, v))));
  return deleted.includes(true);
}
