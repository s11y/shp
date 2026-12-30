// A guest's own free time, laid over a booking page. Neither the token nor the times are stored here: the times go
// to the guest's browser. The token is not revoked, because that would also cut off a host who tries their own page.
import { GoogleError, guestToken, primaryBusy, type GoogleClient } from "./google";
import { busyWindow } from "./slots";
import type { Interval } from "./time";

export const guestRedirectUri = (request: Request) => `${new URL(request.url).origin}/google`;

const COOKIE = "slotkit_guest_state";
/** What was sent to Google, and the booking page to come back to. */
export type GuestState = { state: string; slug: string };

export const guestStateCookie = (request: Request, value: GuestState | null) =>
  `${COOKIE}=${value ? `${value.state}.${value.slug}` : ""}; Path=/google; HttpOnly; SameSite=Lax; Max-Age=${value ? 600 : 0}${request.url.startsWith("https:") ? "; Secure" : ""}`;

export function readGuestState(request: Request): GuestState | null {
  const found = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]+)\\.([a-z0-9-]+)`).exec(request.headers.get("cookie") ?? "");
  return found && { state: found[1]!, slug: found[2]! };
}

export type GuestBusy = { busy: Interval[] } | { error: "scope" | "failed" };

export async function readGuestBusy(client: GoogleClient, code: string, redirect: string, now: number): Promise<GuestBusy> {
  try {
    const token = await guestToken(client, code, redirect);
    return token === null ? { error: "scope" } : { busy: await primaryBusy(token, busyWindow(now)) };
  } catch (error) {
    // A failure of our own must reach the error log.
    if (!(error instanceof GoogleError)) throw error;
    return { error: "failed" };
  }
}
