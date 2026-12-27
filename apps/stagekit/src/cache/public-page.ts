import { CACHE_VARIANTS, cacheVariant } from "../domain/in-app";

const TTL_SECONDS = 60;

const edgeCache = () => (caches as CacheStorage & { default: Cache }).default;

// The public page has one URL, so the key ignores the query string (no cache busting by `?x=`).
// `variant` is one of CACHE_VARIANTS: in-app browsers can get different HTML from normal ones.
function cacheKey(url: string, variant: string): Request {
  return new Request(new URL(variant ? `/?inapp=${variant}` : "/", url).href);
}

export async function servePublicPage(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  render: () => Promise<Response>,
): Promise<Response> {
  const cache = edgeCache();
  const key = cacheKey(request.url, cacheVariant(request.headers.get("user-agent") ?? ""));
  const hit = await cache.match(key);
  if (hit) return browserRevalidates(hit);

  const response = await render();
  if (response.status !== 200) return response;

  // Redirects and errors are never stored. Browsers revalidate so a purge shows up at once.
  const stored = new Response(response.clone().body, response);
  stored.headers.set("Cache-Control", `public, max-age=${TTL_SECONDS}`);
  ctx.waitUntil(cache.put(key, stored));

  return browserRevalidates(response);
}

function browserRevalidates(response: Response): Response {
  const out = new Response(response.body, response);
  out.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  return out;
}

// PR-5 calls this after saving. Pass the request URL of the admin save.
export async function purgePublicPage(requestUrl: string): Promise<boolean> {
  const deleted = await Promise.all(CACHE_VARIANTS.map((v) => edgeCache().delete(cacheKey(requestUrl, v))));
  return deleted.includes(true);
}
