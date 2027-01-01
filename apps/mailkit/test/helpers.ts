import { IDENTITY_HEADER, signIdentity } from "@shp/app-sdk";
import { env, exports } from "cloudflare:workers";
import { expect, vi } from "vitest";
import { fakeResend, type FakeResend } from "../dev/fake-resend";

export const base = "https://mail.example.com";

export async function operator(aud = "mailkit") {
  const claims = { sub: "alice", email: "alice@example.com", name: "alice", role: "admin", aud } as Parameters<typeof signIdentity>[1];
  return { [IDENTITY_HEADER]: await signIdentity(JSON.parse(env.TEST_IDENTITY_PRIVATE_KEY), claims) };
}
export const get = (path: string, headers: HeadersInit = {}) => exports.default.fetch(base + path, { redirect: "manual", headers });
export const post = (path: string, fields: Record<string, string>, headers: HeadersInit = {}) =>
  exports.default.fetch(base + path, { method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields) });
/** What a page says, without the comments React puts between its parts. */
export const textOf = async (res: Response) => (await res.text()).replaceAll("<!-- -->", "");

export function stubResend(): FakeResend {
  const resend = fakeResend();
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => resend.handle(new Request(input, init))));
  return resend;
}

/** One run of the cron. */
export const tick = () => (exports.default as unknown as { scheduled(event: { cron: string }): Promise<unknown> }).scheduled({ cron: "* * * * *" });

export const settingsForm = { senderName: "山田商店", fromEmail: "news@example.com", replyTo: "", postalAddress: "東京都千代田区1-1", intro: "月に1回、新商品を知らせます。" };
export async function setUp() {
  const res = await post("/admin/settings", settingsForm, await operator());
  expect(res.status).toBe(200);
}

let visitors = 0;
/** Each visitor has an address of their own, so that the limit on sign-ups does not join up the tests. */
export const visitor = () => ({ "cf-connecting-ip": `test-${++visitors}-${crypto.randomUUID()}` });
export const signUp = (email: string, from = visitor()) => post("/?index", { email, website: "" }, from);

/** Where the last confirmation email to `email` leads. */
export function confirmPath(resend: FakeResend, email: string) {
  const mail = resend.sent.filter((m) => m.to === email && m.html.includes("/confirm/")).at(-1)!;
  return new URL(/href="([^"]+)"/.exec(mail.html)![1]!).pathname;
}
export async function subscribe(resend: FakeResend, email: string) {
  expect((await signUp(email)).status).toBe(200);
  expect((await post(confirmPath(resend, email), {})).status).toBe(200);
}

export async function createCampaign(subject = "7月のお知らせ", body = "こんにちは。") {
  const res = await post("/admin/new", { subject, body }, await operator());
  expect(res.status).toBe(302);
  return res.headers.get("location")!;
}
export const act = async (campaign: string, intent: string) => post(campaign, { intent }, await operator());
export const campaignPage = async (campaign: string) => textOf(await get(campaign, await operator()));
/** Who got a campaign with this subject, in order. */
export const receivers = (resend: FakeResend, subject = "7月のお知らせ") => resend.sent.filter((m) => m.subject === subject).map((m) => m.to).sort();

/** "email,status" of every subscriber, as the CSV has them. */
export async function statuses() {
  const csv = await (await get("/admin/subscribers.csv", await operator())).text();
  return Object.fromEntries(csv.trim().split("\r\n").slice(1).map((line) => line.split(",").slice(0, 2)));
}

/** An event as Resend would send it. */
export async function event(type: string, data: object, { at = Date.now(), secret = "secret of the webhook" } = {}) {
  const body = JSON.stringify({ type, created_at: new Date(at).toISOString(), data });
  const timestamp = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`msg_1.${timestamp}.${body}`));
  return exports.default.fetch(`${base}/webhooks/resend`, {
    method: "POST",
    headers: { "svix-id": "msg_1", "svix-timestamp": String(timestamp), "svix-signature": `v1,${btoa(String.fromCharCode(...new Uint8Array(signature)))}` },
    body,
  });
}

export const clearDatabase = () => env.DB.batch(["settings", "subscribers", "campaigns"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
