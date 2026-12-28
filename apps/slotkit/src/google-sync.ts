// What Slotkit keeps about a host's Google account, and when it talks to Google.
import { z } from "zod";
import { bookingEvent } from "./calendar-event";
import { accessToken, deleteEvent, exchangeCode, freeBusy, GoogleError, insertEvent, listCalendars, revoke, SCOPES, timedBusy, type GoogleClient } from "./google";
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
  /** Where new bookings are written. A real id, never "primary": that would mean another calendar after changing accounts. */
  calendarId: string;
  readIds: string[];
  /** Whether all-day events leave their days open. */
  skipAllDay: boolean;
  busy: Interval[];
  fetchedAt: number;
  readError: string | null;
  writeError: string | null;
};
export type Connected = GoogleAccount & { refreshToken: string };

export async function googleAccount(db: D1Database, hostId: string): Promise<GoogleAccount | null> {
  const row = await db
    .prepare(
      `SELECT refresh_token AS refreshToken, calendar_id AS calendarId, read_ids AS readIds, skip_all_day AS skipAllDay, busy, fetched_at AS fetchedAt,
         read_error AS readError, write_error AS writeError FROM google_accounts WHERE host_id = ?`,
    )
    .bind(hostId)
    .first<Omit<GoogleAccount, "readIds" | "busy"> & { readIds: string; busy: string }>();
  return row && { ...row, skipAllDay: Boolean(row.skipAllDay), readIds: z.array(z.string()).parse(JSON.parse(row.readIds)), busy: Busy.parse(JSON.parse(row.busy)) };
}

export const isConnected = (account: GoogleAccount | null): account is Connected => Boolean(account?.refreshToken);

/** The same window as an iCal read. */
async function readBusy(token: string, ids: string[], skipAllDay: boolean, now: number): Promise<Interval[]> {
  const window = { start: now - DAY, end: now + 70 * DAY };
  const timed = new Set(skipAllDay ? ["primary"] : []);
  // Slotkit may not list the events of a calendar that someone else owns, so there all-day events still count.
  if (skipAllDay && ids.some((id) => id !== "primary")) for (const c of await listCalendars(token)) if (c.owned) timed.add(c.id);
  const rest = ids.filter((id) => !timed.has(id));
  const busy = await Promise.all([rest.length ? freeBusy(token, rest, window) : [], ...ids.filter((id) => timed.has(id)).map((id) => timedBusy(token, id, window))]);
  return busy.flat();
}

/** What the host is told. Nothing that Google answered is part of it. */
function messageOf(error: unknown, failed: string): string {
  // A failure of our own must reach the error log.
  if (!(error instanceof GoogleError)) throw error;
  if (error.dead) return "Google との接続が切れています。つなぎ直してください";
  return error.status === null ? "Google の応答がありませんでした" : `${failed}(HTTP ${error.status})`;
}
const UNREADABLE = "Google カレンダーを読み込めませんでした";

/** Busy times of the chosen calendars, with the same rules as an iCal calendar. See `calendarBusy` in store.ts. */
export async function googleBusy(env: Env, hostId: string, now: number, maxAge: number): Promise<Interval[]> {
  const client = googleClient(env);
  if (!client) return [];
  const account = await googleAccount(env.DB, hostId);
  if (!isConnected(account)) return [];
  if (now - account.fetchedAt <= maxAge) return account.busy;
  // A read that ends after the host reconnected or chose other calendars must not overwrite what that saved.
  const save = (set: string, ...values: (string | number)[]) =>
    env.DB.prepare(`UPDATE google_accounts SET ${set} WHERE host_id = ? AND refresh_token = ? AND read_ids = ? AND skip_all_day = ?`)
      .bind(...values, hostId, account.refreshToken, JSON.stringify(account.readIds), Number(account.skipAllDay))
      .run();
  try {
    const busy = account.readIds.length ? await readBusy(await accessToken(client, account.refreshToken), account.readIds, account.skipAllDay, now) : [];
    await save("busy = ?, fetched_at = ?, read_error = NULL", JSON.stringify(busy), now);
    return busy;
  } catch (error) {
    await save("read_error = ?", messageOf(error, UNREADABLE));
    return account.busy;
  }
}

/** The calendars the host can count as busy and those they can write to, or why they cannot be listed. */
export async function calendarChoices(client: GoogleClient, account: Connected) {
  try {
    const all = await listCalendars(await accessToken(client, account.refreshToken));
    // "primary" means the same calendar to Google, and still does after connecting another account.
    const readable = all.map((c) => ({ id: c.primary ? "primary" : c.id, name: c.name }));
    const writable = all.filter((c) => c.owned).map((c) => ({ id: c.id, name: c.name }));
    return { choices: { readable, writable }, listError: null };
  } catch (error) {
    return { choices: null, listError: messageOf(error, "Google カレンダーの一覧を読み込めませんでした") };
  }
}

/** Reads the chosen calendars before saving them, so that a saved choice always has its busy times. Written bookings stay where they are. */
export async function chooseCalendars(db: D1Database, client: GoogleClient, hostId: string, choice: Pick<GoogleAccount, "readIds" | "calendarId" | "skipAllDay">): Promise<string | null> {
  const { readIds, calendarId, skipAllDay } = choice;
  const account = await googleAccount(db, hostId);
  if (!isConnected(account)) return "Google カレンダーにつないでいません";
  const now = Date.now();
  try {
    const token = await accessToken(client, account.refreshToken);
    if (!(await listCalendars(token)).some((c) => c.owned && c.id === calendarId)) return "予約を書き込むカレンダーを選び直してください";
    const busy = readIds.length ? await readBusy(token, readIds, skipAllDay, now) : [];
    await db
      .prepare("UPDATE google_accounts SET calendar_id = ?, read_ids = ?, skip_all_day = ?, busy = ?, fetched_at = ?, read_error = NULL, write_error = NULL WHERE host_id = ? AND refresh_token = ?")
      .bind(calendarId, JSON.stringify(readIds), Number(skipAllDay), JSON.stringify(busy), now, hostId, account.refreshToken)
      .run();
    return null;
  } catch (error) {
    return messageOf(error, UNREADABLE);
  }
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
    const read = async () => (readIds.length ? readBusy(grant.accessToken, readIds, old?.skipAllDay ?? false, now) : []);
    const busy = await read().catch(() => ((readIds = ["primary"]), read()));
    const owned = (await listCalendars(grant.accessToken)).filter((c) => c.owned);
    const calendar = owned.find((c) => c.id === old?.calendarId) ?? owned.find((c) => c.primary);
    if (!calendar) return "failed";
    const save = db
      .prepare(
        `INSERT INTO google_accounts (host_id, refresh_token, calendar_id, read_ids, busy, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (host_id) DO UPDATE SET refresh_token = excluded.refresh_token, calendar_id = excluded.calendar_id,
           read_ids = excluded.read_ids, busy = excluded.busy, fetched_at = excluded.fetched_at, read_error = NULL, write_error = NULL`,
      )
      .bind(hostId, grant.refreshToken, calendar.id, JSON.stringify(readIds), JSON.stringify(busy), now);
    // What this account's calendars do not hold has to be written if it is live, and needs no removing if it is cancelled.
    const rewrite = db
      .prepare(
        `UPDATE bookings SET google_calendar_id = NULL, google_synced = (cancelled_at IS NOT NULL)
         WHERE host_id = ? AND (google_calendar_id IS NULL OR google_calendar_id NOT IN (SELECT value FROM json_each(?)))`,
      )
      .bind(hostId, JSON.stringify(owned.map((c) => c.id)));
    await db.batch([save, rewrite]);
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

// --- Writing bookings ---------------------------------------------------------------------------

type Unsynced = Interval & { id: string; title: string; location: string; guestName: string; guestEmail: string; note: string; cancelledAt: number | null; calendarId: string | null };

/** Makes Google match the host's bookings that have changed. Safe to run at any time, and twice. */
export async function syncBookings(env: Env, hostId: string): Promise<void> {
  const client = googleClient(env);
  if (!client) return;
  const account = await googleAccount(env.DB, hostId);
  if (!isConnected(account)) return;
  const { results } = await env.DB.prepare(
    `SELECT id, title, location, start_at AS start, end_at AS end, guest_name AS guestName, guest_email AS guestEmail, note, cancelled_at AS cancelledAt,
       google_calendar_id AS calendarId
     FROM bookings WHERE host_id = ? AND google_synced = 0 AND end_at > ? ORDER BY rowid LIMIT 20`,
  )
    .bind(hostId, Date.now())
    .all<Unsynced>();

  let token: string | undefined;
  let failure: string | null = null;
  let removed = false;
  for (const booking of results) {
    try {
      token ??= await accessToken(client, account.refreshToken);
      const calendarId = booking.calendarId ?? account.calendarId;
      if (booking.cancelledAt === null) await insertEvent(token, calendarId, bookingEvent(booking));
      else {
        await deleteEvent(token, calendarId, booking.id);
        removed = true;
      }
      // Still dirty if the booking was cancelled while this was on its way.
      await env.DB.prepare("UPDATE bookings SET google_synced = (cancelled_at IS ?), google_calendar_id = ? WHERE id = ?").bind(booking.cancelledAt, calendarId, booking.id).run();
    } catch (error) {
      // Only a write of a live booking can end in a 404: the host deleted the calendar in Google.
      failure = error instanceof GoogleError && error.status === 404
        ? "予約を書き込むカレンダーが Google に見つかりません。選び直してください"
        : messageOf(error, "Google カレンダーに書き込めませんでした");
      // Google refusing one booking must not hold back the rest. Any other failure would repeat for each of them.
      if (!(error instanceof GoogleError && error.status === 400 && !error.dead)) break;
    }
  }
  await env.DB.prepare("UPDATE google_accounts SET write_error = ? WHERE host_id = ? AND refresh_token = ?").bind(failure, hostId, account.refreshToken).run();
  // The last read may still count the removed event as busy.
  if (removed) await googleBusy(env, hostId, Date.now(), -1);
}

/** The scheduled run: delivers what an earlier run could not. */
export async function syncEveryone(env: Env): Promise<void> {
  if (!googleClient(env)) return;
  // An error with nothing left to write is visited too, so that it gets cleared.
  const { results } = await env.DB.prepare(
    `SELECT host_id AS hostId FROM google_accounts a WHERE refresh_token IS NOT NULL AND (write_error IS NOT NULL
       OR EXISTS (SELECT 1 FROM bookings b WHERE b.host_id = a.host_id AND b.google_synced = 0 AND b.end_at > ?))`,
  )
    .bind(Date.now())
    .all<{ hostId: string }>();
  for (const { hostId } of results) {
    await syncBookings(env, hostId).catch((error) => console.error("Google sync failed", error));
  }
}
