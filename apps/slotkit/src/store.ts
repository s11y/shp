import { z } from "zod";
import { googleBusy } from "./google-sync";
import { parseBusy } from "./ics";
import { busyWindow, Rules } from "./slots";
import { Busy, DAY, isoDate, MINUTE, type BusyTime, type Interval } from "./time";

export type Host = { id: string; name: string; feedToken: string };

/** Creates the host on their first visit and follows a name change made in the gateway. */
export async function ensureHost(db: D1Database, id: string, name: string): Promise<Host> {
  await db
    .prepare("INSERT INTO hosts (id, name, feed_token) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name WHERE name <> excluded.name")
    .bind(id, name, crypto.randomUUID())
    .run();
  return (await db.prepare("SELECT id, name, feed_token AS feedToken FROM hosts WHERE id = ?").bind(id).first<Host>())!;
}

export const hostByFeedToken = (db: D1Database, token: string) =>
  db.prepare("SELECT id, name, feed_token AS feedToken FROM hosts WHERE feed_token = ?").bind(token).first<Host>();

// --- External calendars -------------------------------------------------------------------------

export type Calendar = { id: string; name: string; fetchedAt: number; error: string | null };
type CalendarRow = Calendar & { url: string; busy: string };

const MAX_ICS_BYTES = 10_000_000;

async function fetchBusy(url: string, now: number): Promise<BusyTime[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: "text/calendar" } });
  if (!res.ok) throw new Error(`カレンダーを読み込めませんでした(HTTP ${res.status})`);
  const text = await res.text();
  if (text.length > MAX_ICS_BYTES) throw new Error("カレンダーが大きすぎます");
  try {
    return parseBusy(text, busyWindow(now));
  } catch {
    throw new Error("iCal 形式のカレンダーではありません");
  }
}

const messageOf = (error: unknown) =>
  error instanceof Error && error.name !== "TimeoutError" ? error.message : "カレンダーの応答がありませんでした";

export type AddCalendarResult = { ok: true } | { ok: false; error: string };

/** Reads the calendar once before saving it, so a saved calendar always has busy times. */
export async function addCalendar(db: D1Database, hostId: string, input: { name: string; url: string }): Promise<AddCalendarResult> {
  const now = Date.now();
  let busy: BusyTime[];
  try {
    busy = await fetchBusy(input.url, now);
  } catch (error) {
    return { ok: false, error: messageOf(error) };
  }
  await db
    .prepare("INSERT INTO calendars (id, host_id, name, url, busy, fetched_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), hostId, input.name, input.url, JSON.stringify(busy), now)
    .run();
  return { ok: true };
}

export const removeCalendar = (db: D1Database, hostId: string, id: string) =>
  db.prepare("DELETE FROM calendars WHERE id = ? AND host_id = ?").bind(id, hostId).run();

export async function listCalendars(db: D1Database, hostId: string): Promise<Calendar[]> {
  const sql = "SELECT id, name, fetched_at AS fetchedAt, error FROM calendars WHERE host_id = ? ORDER BY name";
  return (await db.prepare(sql).bind(hostId).all<Calendar>()).results;
}

/** A failed read keeps the last good busy times and records the error for the host to see. */
async function calendarBusy(db: D1Database, row: CalendarRow, now: number, maxAge: number): Promise<BusyTime[]> {
  if (now - row.fetchedAt <= maxAge) return Busy.parse(JSON.parse(row.busy));
  try {
    const busy = await fetchBusy(row.url, now);
    await db.prepare("UPDATE calendars SET busy = ?, fetched_at = ?, error = NULL WHERE id = ?").bind(JSON.stringify(busy), now, row.id).run();
    return busy;
  } catch (error) {
    await db.prepare("UPDATE calendars SET error = ? WHERE id = ?").bind(messageOf(error), row.id).run();
    return Busy.parse(JSON.parse(row.busy));
  }
}

/** Confirmed bookings plus every external calendar. `maxAge` is how old a calendar read may be. */
export async function loadBusy(env: Env, hostId: string, now: number, maxAge = 5 * MINUTE): Promise<BusyTime[]> {
  const db = env.DB;
  const [bookings, calendars, google] = await Promise.all([
    db.prepare("SELECT start_at AS start, end_at AS end FROM bookings WHERE host_id = ? AND cancelled_at IS NULL AND end_at > ?").bind(hostId, now - DAY).all<Interval>(),
    db.prepare("SELECT id, name, url, busy, fetched_at AS fetchedAt, error FROM calendars WHERE host_id = ?").bind(hostId).all<CalendarRow>(),
    googleBusy(env, hostId, now, maxAge),
  ]);
  const external = await Promise.all(calendars.results.map((row) => calendarBusy(db, row, now, maxAge)));
  return [...bookings.results, ...external.flat(), ...google];
}

// --- Lists shown a page at a time ---------------------------------------------------------------

export type Paged<T> = { items: T[]; page: number; pages: number };

const PAGE_SIZE = 20;

/** One page of what `sql` finds, whose ORDER BY must leave no ties. A page past the end is the last one, as after cancelling its only booking. */
async function paged<T>(db: D1Database, sql: string, binds: (string | number)[], wanted: number): Promise<Paged<T>> {
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM (${sql})`).bind(...binds).first<number>("n");
  const pages = Math.max(1, Math.ceil(total! / PAGE_SIZE));
  const page = Math.min(wanted, pages);
  const { results } = await db.prepare(`${sql} LIMIT ? OFFSET ?`).bind(...binds, PAGE_SIZE, (page - 1) * PAGE_SIZE).all<T>();
  return { items: results, page, pages };
}

// --- Booking pages ------------------------------------------------------------------------------

export type BookingPage = {
  id: string;
  hostId: string;
  hostName: string;
  slug: string;
  title: string;
  description: string;
  location: string;
  rules: Rules;
  isOpen: boolean;
};
export type BookingPageInput = Omit<BookingPage, "id" | "hostId" | "hostName">;

const PAGE = `SELECT p.id, p.host_id AS hostId, h.name AS hostName, p.slug, p.title, p.description, p.location, p.rules, p.is_open AS isOpen
  FROM booking_pages p JOIN hosts h ON h.id = p.host_id`;
type PageRow = Omit<BookingPage, "rules" | "isOpen"> & { rules: string; isOpen: number };
function toPage(row: PageRow): BookingPage {
  const rules = JSON.parse(row.rules);
  // Pages saved before they had dates have a number of days from today, which goes on moving until they are saved again.
  if (rules.horizonDays) rules.lastDay = isoDate(Date.now() + rules.horizonDays * DAY);
  return { ...row, rules: Rules.parse(rules), isOpen: row.isOpen === 1 };
}

export async function listPages(db: D1Database, hostId: string, wanted: number): Promise<Paged<BookingPage>> {
  const found = await paged<PageRow>(db, `${PAGE} WHERE p.host_id = ? ORDER BY p.title, p.id`, [hostId], wanted);
  return { ...found, items: found.items.map(toPage) };
}

export async function listAllPages(db: D1Database, wanted: number): Promise<Paged<BookingPage>> {
  const found = await paged<PageRow>(db, `${PAGE} ORDER BY h.name, h.id, p.title, p.id`, [], wanted);
  return { ...found, items: found.items.map(toPage) };
}

export async function pageBySlug(db: D1Database, slug: string): Promise<BookingPage | null> {
  const row = await db.prepare(`${PAGE} WHERE p.slug = ?`).bind(slug).first<PageRow>();
  return row && toPage(row);
}

export async function pageById(db: D1Database, hostId: string, id: string): Promise<BookingPage | null> {
  const row = await db.prepare(`${PAGE} WHERE p.host_id = ? AND p.id = ?`).bind(hostId, id).first<PageRow>();
  return row && toPage(row);
}

/** Creates the page, or updates it when `id` is already this host's. False when the slug belongs to another page. */
export async function savePage(db: D1Database, hostId: string, id: string, p: BookingPageInput): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT INTO booking_pages (id, host_id, slug, title, description, location, rules, is_open) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET slug = excluded.slug, title = excluded.title, description = excluded.description,
           location = excluded.location, rules = excluded.rules, is_open = excluded.is_open
         WHERE host_id = excluded.host_id`,
      )
      .bind(id, hostId, p.slug, p.title, p.description, p.location, JSON.stringify(p.rules), p.isOpen ? 1 : 0)
      .run();
    return true;
  } catch (error) {
    if (String(error).includes("UNIQUE constraint failed: booking_pages.slug")) return false;
    throw error;
  }
}

export const deletePage = (db: D1Database, hostId: string, id: string) =>
  db.prepare("DELETE FROM booking_pages WHERE id = ? AND host_id = ?").bind(id, hostId).run();

export const closePage = (db: D1Database, id: string) => db.prepare("UPDATE booking_pages SET is_open = 0 WHERE id = ?").bind(id).run();

// --- Bookings -----------------------------------------------------------------------------------

export type Booking = Interval & {
  id: string;
  hostId: string;
  hostName: string;
  pageId: string | null;
  pollId: string | null;
  title: string;
  location: string;
  guestName: string;
  guestEmail: string;
  note: string;
  cancelledAt: number | null;
};

const BOOKING = `SELECT b.id, b.host_id AS hostId, h.name AS hostName, b.page_id AS pageId, b.poll_id AS pollId, b.title, b.location,
  b.start_at AS start, b.end_at AS end, b.guest_name AS guestName, b.guest_email AS guestEmail, b.note, b.cancelled_at AS cancelledAt
  FROM bookings b JOIN hosts h ON h.id = b.host_id`;

export const bookingById = (db: D1Database, id: string) => db.prepare(`${BOOKING} WHERE b.id = ?`).bind(id).first<Booking>();

export const bookingOfPoll = (db: D1Database, pollId: string) =>
  db.prepare(`${BOOKING} WHERE b.poll_id = ? AND b.cancelled_at IS NULL`).bind(pollId).first<Booking>();

const BOOKINGS_OF_HOST = `${BOOKING} WHERE b.host_id = ? AND b.cancelled_at IS NULL AND b.end_at > ? ORDER BY b.start_at, b.id`;

/** Every one of them, for the calendar feed. */
export const bookingsSince = async (db: D1Database, hostId: string, since: number): Promise<Booking[]> =>
  (await db.prepare(BOOKINGS_OF_HOST).bind(hostId, since).all<Booking>()).results;

export const upcomingBookings = (db: D1Database, hostId: string, now: number, wanted: number) =>
  paged<Booking>(db, BOOKINGS_OF_HOST, [hostId, now], wanted);

export const allUpcomingBookings = (db: D1Database, now: number, wanted: number) =>
  paged<Booking>(db, `${BOOKING} WHERE b.cancelled_at IS NULL AND b.end_at > ? ORDER BY b.start_at, b.id`, [now], wanted);

/**
 * Takes the time if no live booking of the host is within `bufferMin` of it. The check and the insert are
 * one statement, so two guests who submit at once cannot both get it.
 */
export async function book(db: D1Database, b: Omit<Booking, "hostName" | "cancelledAt">, bufferMin = 0): Promise<boolean> {
  const buffer = bufferMin * MINUTE;
  const { meta } = await db
    .prepare(
      `INSERT INTO bookings (id, host_id, page_id, poll_id, title, location, start_at, end_at, guest_name, guest_email, note)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE host_id = ? AND cancelled_at IS NULL AND start_at < ? AND end_at > ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(b.id, b.hostId, b.pageId, b.pollId, b.title, b.location, b.start, b.end, b.guestName, b.guestEmail, b.note, b.hostId, b.end + buffer, b.start - buffer)
    .run();
  return meta.changes > 0;
}

export const cancelBooking = (db: D1Database, id: string, now: number) =>
  db.prepare("UPDATE bookings SET cancelled_at = ?, google_synced = 0 WHERE id = ? AND cancelled_at IS NULL").bind(now, id).run();

export const cancelBookingAsHost = (db: D1Database, hostId: string, id: string, now: number) =>
  db.prepare("UPDATE bookings SET cancelled_at = ?, google_synced = 0 WHERE id = ? AND host_id = ? AND cancelled_at IS NULL").bind(now, id, hostId).run();

// --- Polls --------------------------------------------------------------------------------------

export const Vote = z.enum(["yes", "maybe", "no"]);
export type Vote = z.infer<typeof Vote>;
const Votes = z.record(z.string(), Vote);
const Options = z.array(z.number());

export type Poll = {
  id: string;
  hostId: string;
  hostName: string;
  title: string;
  description: string;
  location: string;
  durationMin: number;
  options: number[];
};
export type Answer = { id: string; name: string; comment: string; votes: Record<string, Vote> };

const POLL = `SELECT p.id, p.host_id AS hostId, h.name AS hostName, p.title, p.description, p.location, p.duration_min AS durationMin, p.options
  FROM polls p JOIN hosts h ON h.id = p.host_id`;

export async function pollById(db: D1Database, id: string): Promise<Poll | null> {
  const row = await db.prepare(`${POLL} WHERE p.id = ?`).bind(id).first<Omit<Poll, "options"> & { options: string }>();
  return row && { ...row, options: Options.parse(JSON.parse(row.options)) };
}

export type PollSummary = { id: string; title: string; answers: number; decidedStart: number | null };

export function listPolls(db: D1Database, hostId: string, wanted: number): Promise<Paged<PollSummary>> {
  const sql = `SELECT p.id, p.title, (SELECT COUNT(*) FROM poll_answers a WHERE a.poll_id = p.id) AS answers,
      (SELECT b.start_at FROM bookings b WHERE b.poll_id = p.id AND b.cancelled_at IS NULL) AS decidedStart
    FROM polls p WHERE p.host_id = ? ORDER BY p.created_at DESC, p.id`;
  return paged(db, sql, [hostId], wanted);
}

export async function createPoll(db: D1Database, poll: Omit<Poll, "hostName">): Promise<void> {
  await db
    .prepare("INSERT INTO polls (id, host_id, title, description, location, duration_min, options, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(poll.id, poll.hostId, poll.title, poll.description, poll.location, poll.durationMin, JSON.stringify(poll.options), Date.now())
    .run();
}

export const deletePoll = (db: D1Database, hostId: string, id: string) =>
  db.prepare("DELETE FROM polls WHERE id = ? AND host_id = ?").bind(id, hostId).run();

export async function listAnswers(db: D1Database, pollId: string): Promise<Answer[]> {
  const sql = "SELECT id, name, comment, votes FROM poll_answers WHERE poll_id = ? ORDER BY created_at";
  const { results } = await db.prepare(sql).bind(pollId).all<Omit<Answer, "votes"> & { votes: string }>();
  return results.map((row) => ({ ...row, votes: Votes.parse(JSON.parse(row.votes)) }));
}

export async function saveAnswer(db: D1Database, pollId: string, answer: Answer): Promise<void> {
  await db
    .prepare(
      `INSERT INTO poll_answers (id, poll_id, name, comment, votes, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, comment = excluded.comment, votes = excluded.votes
       WHERE poll_id = excluded.poll_id`,
    )
    .bind(answer.id, pollId, answer.name, answer.comment, JSON.stringify(answer.votes), Date.now())
    .run();
}
