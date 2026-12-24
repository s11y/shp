import { COOKIE_PREFIX } from "./auth.ts";

// Better Auth adds "__Secure-" on https. Match both, case-insensitively.
const GATEWAY_COOKIE = new RegExp(`^(?:__Secure-|__Host-)?${COOKIE_PREFIX}\\.`, "i");

/** Removes the gateway's own cookies from a Cookie header; other cookies stay. */
export function stripGatewayCookies(headers: Headers): void {
  const cookie = headers.get("cookie");
  if (cookie === null) return;
  const kept = cookie.split(";").filter((part) => !GATEWAY_COOKIE.test(part.trim()));
  if (kept.length === 0) headers.delete("cookie");
  else headers.set("cookie", kept.join(";").trim());
}

/** Drops Set-Cookie headers an app sends for gateway cookie names. */
export function dropGatewayCookies(headers: Headers): void {
  const all = headers.getSetCookie();
  if (!all.some((c) => GATEWAY_COOKIE.test(c.trim()))) return;
  headers.delete("set-cookie");
  for (const c of all) if (!GATEWAY_COOKIE.test(c.trim())) headers.append("set-cookie", c);
}
