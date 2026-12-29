import { IDENTITY_HEADER, signIdentity } from "@shp/app-sdk";
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { DAY, HOUR, startOfDay } from "../src/time";

export const base = "http://example.com";
const everyDay = JSON.stringify(Array(7).fill([{ from: 600, to: 720 }]));
/** 10:00 the day after tomorrow, which the page below always offers. */
export const TEN = startOfDay(Date.now()) + 2 * DAY + 10 * HOUR;

export async function as(user: string, aud = "slotkit", role = "member") {
  const claims = { sub: user, email: `${user}@example.com`, name: user, role, aud } as Parameters<typeof signIdentity>[1];
  return { [IDENTITY_HEADER]: await signIdentity(JSON.parse(env.TEST_IDENTITY_PRIVATE_KEY), claims) };
}
export const get = (path: string, headers: HeadersInit = {}) => exports.default.fetch(base + path, { redirect: "manual", headers });
export const post = (path: string, fields: Record<string, string> | URLSearchParams, headers: HeadersInit = {}) =>
  exports.default.fetch(base + path, { method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields) });

export const pageForm = {
  title: "相談", slug: "soudan", description: "", location: "https://meet.example/secret", hours: everyDay,
  durationMin: "60", bufferMin: "0", noticeHours: "1", firstDay: "", lastDay: "", skipAllDay: "off", isOpen: "on",
};
export const guest = (start: number, bookingId = crypto.randomUUID()) => ({ bookingId, start: String(start), name: "田中", email: "tanaka@example.com", note: "" });
export const liveBookings = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE cancelled_at IS NULL").first<{ n: number }>())!.n;

/** Creates a booking page and returns the address of its edit screen. */
export async function createPage(fields: Record<string, string> = {}, user = "alice") {
  const form: Record<string, string> = { ...pageForm, ...fields };
  const res = await post("/admin/pages/new", form, await as(user));
  expect(res.status).toBe(302);
  const { id } = (await env.DB.prepare("SELECT id FROM booking_pages WHERE slug = ?").bind(form.slug!).first<{ id: string }>())!;
  return `/admin/pages/${id}`;
}
export async function createPoll(options = [TEN, TEN + DAY]) {
  const res = await post("/admin/polls/new", { title: "会食", description: "", location: "", durationMin: "60", options: JSON.stringify(options) }, await as("alice"));
  expect(res.status).toBe(302);
  return res.headers.get("location")!.split("/").at(-1)!;
}

export const clearDatabase = () =>
  env.DB.batch(["poll_answers", "polls", "bookings", "booking_pages", "calendars", "google_accounts", "hosts"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
