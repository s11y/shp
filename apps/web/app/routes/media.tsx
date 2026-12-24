import { isMediaKey } from "../../src/storage/r2";
import type { Route } from "./+types/media";

export async function loader({ params, context }: Route.LoaderArgs) {
  const key = params["*"] ?? "";
  if (!isMediaKey(key)) throw new Response("Not Found", { status: 404 });
  const object = await context.cloudflare.env.MEDIA.get(key);
  if (!object) throw new Response("Not Found", { status: 404 });
  // Keys are random and never reused, so the bytes behind a key never change.
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ETag: object.httpEtag,
    },
  });
}
