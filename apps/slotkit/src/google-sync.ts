// What Slotkit keeps about a host's Google account, and when it talks to Google.
import { z } from "zod";
import { ensureCalendar, exchangeCode, freeBusy, GoogleError, revoke, SCOPES, type GoogleClient } from "./google";
import { Busy, DAY, type Interval } from "./time";

/** Null unless the person who deployed Slotkit set both values. Without them there is no Google feature. */
export const googleClient = (env: Env): GoogleClient | null =>
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET } : null;

export const redirectUri = (request: Request) => `${new URL(request.url).origin}/admin/calendars/google`;

export const STATE_COOKIE = "slotkit_google_state";
export const stateCookie = (request: Request, state: string, maxAge: number) =>
  `${STATE_COOKIE}=${state}; Path=/admin/calendars; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${request.url.startsWith("https:") ? "; Secure" : ""}`;

export type GoogleAccount = {
  refreshToken: string | null;
  calendarId: string;
  readIds: string[];
  busy: Interval[];
  fetchedAt: number;
  readError: string | null;
  writeError: string | null;
};
export type Connected = GoogleAccount & { refreshToken: string };

export async function googleAccount(db: D1Database, hostId: string): Promise<GoogleAccount | null> {
  const row = await db
    .prepare(
      `SELECT refresh_token AS refreshToken, calendar_id AS calendarId, read_ids AS readIds, busy, fetched_at AS fetchedAt,
         read_error AS readError, write_error AS writeError FROM google_accounts WHERE host_id = ?`,
    )
    .bind(hostId)
    .first<Omit<GoogleAccount, "readIds" | "busy"> & { readIds: string; busy: string }>();
  return row && { ...row, readIds: z.array(z.string()).parse(JSON.parse(row.readIds)), busy: Busy.parse(JSON.parse(row.busy)) };
}

export const isConnected = (account: GoogleAccount | null): account is Connected => Boolean(account?.refreshToken);

/** The same window as an iCal read. */
async function readBusy(token: string, ids: string[], now: number): Promise<Interval[]> {
  return ids.length ? freeBusy(token, ids, { start: now - DAY, end: now + 70 * DAY }) : [];
}

export type ConnectError = "scope" | "failed";

/** Saves nothing unless every step worked, so a failed attempt leaves a working connection as it was. */
export async function connect(db: D1Database, client: GoogleClient, hostId: string, code: string, redirect: string): Promise<ConnectError | null> {
  try {
    const grant = await exchangeCode(client, code, redirect);
    // People can untick scopes on Google's consent screen.
    if (!SCOPES.every((scope) => grant.scopes.includes(scope))) return "scope";
    const old = await googleAccount(db, hostId);
    const now = Date.now();
    // A disconnected account has no choice of calendars to keep. A kept choice may belong to another account.
    let readIds = isConnected(old) ? old.readIds : ["primary"];
    const busy = await readBusy(grant.accessToken, readIds, now).catch(() => readBusy(grant.accessToken, (readIds = ["primary"]), now));
    const calendarId = await ensureCalendar(grant.accessToken, old?.calendarId ?? null);
    const save = db
      .prepare(
        `INSERT INTO google_accounts (host_id, refresh_token, calendar_id, read_ids, busy, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (host_id) DO UPDATE SET refresh_token = excluded.refresh_token, calendar_id = excluded.calendar_id,
           read_ids = excluded.read_ids, busy = excluded.busy, fetched_at = excluded.fetched_at, read_error = NULL, write_error = NULL`,
      )
      .bind(hostId, grant.refreshToken, calendarId, JSON.stringify(readIds), JSON.stringify(busy), now);
    // A new calendar is empty: every live booking has to be written to it, and no cancelled one has to be removed.
    const rewrite = db.prepare("UPDATE bookings SET google_synced = (cancelled_at IS NOT NULL) WHERE host_id = ?").bind(hostId);
    await db.batch(calendarId === old?.calendarId ? [save] : [save, rewrite]);
    return null;
  } catch (error) {
    // A failure of our own must reach the error log. One from Google is told to the host.
    if (!(error instanceof GoogleError)) throw error;
    return "failed";
  }
}

export async function disconnect(db: D1Database, hostId: string): Promise<void> {
  const account = await googleAccount(db, hostId);
  if (!isConnected(account)) return;
  await db
    .prepare("UPDATE google_accounts SET refresh_token = NULL, read_ids = '[]', busy = '[]', read_error = NULL, write_error = NULL WHERE host_id = ?")
    .bind(hostId)
    .run();
  // Best effort: the token is already forgotten here.
  await revoke(account.refreshToken).catch(() => {});
}
