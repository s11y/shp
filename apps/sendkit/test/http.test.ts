import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { FakeResend } from "../dev/fake-resend";
import {
  act, base, campaignPage, clearDatabase, confirmPath, createCampaign, event, get, operator, post, receivers, settingsForm, setUp, signUp, statuses, stubResend, subscribe, textOf, tick, visitor,
} from "./helpers";

let resend: FakeResend;
beforeEach(async () => {
  await clearDatabase();
  resend = stubResend();
});

const importCsv = async (csv: string, agreed = true) => {
  const body = new FormData();
  body.set("file", new File([csv], "list.csv", { type: "text/csv" }));
  if (agreed) body.set("agreed", "on");
  return exports.default.fetch(`${base}/admin/import`, { method: "POST", headers: await operator(), body });
};
const removeSubscriber = async (email: string) =>
  post("/admin/subscribers", { id: (await env.DB.prepare("SELECT id FROM subscribers WHERE email = ?").bind(email).first<string>("id"))! }, await operator());

describe("the admin", () => {
  it.each(["/admin", "/admin/new", "/admin/subscribers", "/admin/subscribers.csv", "/admin/import", "/admin/settings"])("%s is closed without the gateway's identity", async (path) => {
    expect((await get(path)).status).toBe(401);
    expect((await get(path, await operator("shortkit"))).status).toBe(401);
    expect((await get(path, await operator())).status).toBe(200);
  });

  it("refuses actions without the gateway's identity", async () => {
    await setUp();
    const campaign = await createCampaign();
    for (const path of [campaign, "/admin/new", "/admin/subscribers", "/admin/import", "/admin/settings"]) expect((await post(path, { intent: "send" })).status).toBe(401);
    expect(await campaignPage(campaign)).toContain("下書き");
  });
});

describe("settings", () => {
  it("makes one segment and one webhook, however often they are saved", async () => {
    await setUp();
    await setUp();
    expect(resend.calls.filter((c) => c === "POST /segments")).toHaveLength(1);
    expect(resend.webhooks.map((w) => w.endpoint)).toEqual([`${base}/webhooks/resend`]);
  });

  it("never shows the webhook's secret", async () => {
    await setUp();
    expect(await textOf(await get("/admin/settings", await operator()))).not.toContain("whsec_");
  });

  it.each([
    ["other.example", "登録されていません"],
    ["new.example", "まだ終わっていません"],
  ])("refuses to send from %s", async (domain, why) => {
    const res = await post("/admin/settings", { ...settingsForm, fromEmail: `a@${domain}` }, await operator());
    expect(res.status).toBe(400);
    expect(await textOf(res)).toContain(why);
    expect(await textOf(await get("/"))).toContain("準備中");
  });

  it("refuses a name that would break out of the From header", async () => {
    expect((await post("/admin/settings", { ...settingsForm, senderName: 'a" <x@evil.example>' }, await operator())).status).toBe(400);
  });
});

describe("signing up", () => {
  beforeEach(setUp);

  it("subscribes only once the link in the email is confirmed", async () => {
    await signUp("Tanaka@Example.com");
    expect(await statuses()).toEqual({ "tanaka@example.com": "pending" });
    const path = confirmPath(resend, "tanaka@example.com");
    // A mail filter that opens the link subscribes nobody.
    expect(await textOf(await get(path))).toContain("登録を完了する");
    expect(await statuses()).toEqual({ "tanaka@example.com": "pending" });
    expect(await textOf(await post(path, {}))).toContain("登録が完了しました");
    expect(await statuses()).toEqual({ "tanaka@example.com": "active" });
    expect(await textOf(await post(path, {}))).toContain("登録が完了しました");
  });

  it("does not tell whether an address is subscribed, and mails it nothing more", async () => {
    await subscribe(resend, "a@example.com");
    const mails = resend.sent.length;
    const again = await textOf(await signUp("a@example.com"));
    expect(resend.sent).toHaveLength(mails);
    const fresh = await textOf(await signUp("b@example.com"));
    expect(again.replaceAll("a@example.com", "X")).toBe(fresh.replaceAll("b@example.com", "X"));
  });

  it("mails the same address once, however often it is typed", async () => {
    await signUp("a@example.com");
    await signUp("a@example.com");
    expect(resend.sent).toHaveLength(1);
  });

  it("lets a person try again at once when the email could not be sent", async () => {
    resend.refuse = (call) => (call === "POST /emails" ? { status: 500, message: "down" } : undefined);
    expect((await signUp("a@example.com")).status).toBe(502);
    resend.refuse = () => undefined;
    await subscribe(resend, "a@example.com");
    expect(await statuses()).toEqual({ "a@example.com": "active" });
  });

  it("limits sign-ups from one visitor", async () => {
    const from = visitor();
    const answers = [];
    for (let i = 0; i < 7; i++) answers.push((await signUp(`p${i}@example.com`, from)).status);
    expect(answers).toContain(429);
    expect(resend.sent.length).toBeLessThan(7);
  });

  it("ignores a bot that fills in the hidden field", async () => {
    await post("/?index", { email: "a@example.com", website: "https://spam.example" }, visitor());
    expect(resend.sent).toHaveLength(0);
    expect(await statuses()).toEqual({});
  });

  it("refuses an old link, and forgets who never confirmed", async () => {
    await signUp("a@example.com");
    const path = confirmPath(resend, "a@example.com");
    await env.DB.prepare("UPDATE subscribers SET asked_at = asked_at - ?1, created_at = created_at - ?1").bind(8 * 86_400_000).run();
    expect(await textOf(await post(path, {}))).toContain("このリンクは使えません");
    await tick();
    expect(await statuses()).toEqual({});
  });
});

describe("importing", () => {
  beforeEach(setUp);

  it("adds people, but never brings back someone who left", async () => {
    await subscribe(resend, "left@example.com");
    await event("contact.updated", { email: "left@example.com", unsubscribed: true });
    expect(await textOf(await importCsv("email\nnew@example.com\nleft@example.com\n"))).toContain("1人を追加しました");
    expect(await statuses()).toEqual({ "left@example.com": "unsubscribed", "new@example.com": "active" });
  });

  it("keeps out someone who opted out in Resend itself", async () => {
    resend.contacts.set("out@example.com", { email: "out@example.com", unsubscribed: true, segments: new Set() });
    await importCsv("out@example.com");
    await tick();
    expect(await statuses()).toEqual({ "out@example.com": "unsubscribed" });
    expect(resend.contacts.get("out@example.com")!.unsubscribed).toBe(true);
  });

  it("needs the operator to say that everyone agreed", async () => {
    expect((await importCsv("a@example.com", false)).status).toBe(400);
    expect(await statuses()).toEqual({});
  });
});

describe("sending", () => {
  beforeEach(async () => {
    await setUp();
    await subscribe(resend, "a@example.com");
    await importCsv("b@example.com");
  });

  it("reaches every subscriber once, and nobody else", async () => {
    await signUp("pending@example.com");
    const campaign = await createCampaign();
    await tick();
    expect(receivers(resend)).toEqual([]);
    await act(campaign, "send");
    await tick();
    await tick();
    expect(receivers(resend)).toEqual(["a@example.com", "b@example.com"]);
    expect(await campaignPage(campaign)).toContain("2人へ送信しました");
  });

  // Each of these is cut off after Resend has done its part.
  it.each(["POST /broadcasts", "POST /broadcasts/broadcast-", "GET /broadcasts/", "POST /contacts"])("sends once when the answer to %s is lost", async (lost) => {
    const campaign = await createCampaign();
    await act(campaign, "send");
    let left = 1;
    resend.lose = (call) => call.startsWith(lost) && left-- > 0;
    for (let i = 0; i < 4; i++) await tick();
    expect(receivers(resend)).toEqual(["a@example.com", "b@example.com"]);
    expect(await campaignPage(campaign)).toContain("2人へ送信しました");
  });

  it("can be cancelled until the cron takes it", async () => {
    const campaign = await createCampaign();
    await act(campaign, "send");
    expect((await act(campaign, "cancel")).status).toBe(200);
    await tick();
    expect(receivers(resend)).toEqual([]);
    await act(campaign, "send");
    await tick();
    expect((await act(campaign, "cancel")).status).toBe(409);
  });

  it("cannot be cancelled once it may have left", async () => {
    const campaign = await createCampaign();
    await act(campaign, "send");
    resend.refuse = (call) => (call.endsWith("/send") ? { status: 500, message: "down" } : undefined);
    await tick();
    expect((await act(campaign, "cancel")).status).toBe(409);
    resend.refuse = () => undefined;
    await tick();
    expect(receivers(resend)).toEqual(["a@example.com", "b@example.com"]);
  });

  it("goes back to a draft that says why Resend refused it", async () => {
    resend.refuse = (call) => (call.endsWith("/send") ? { status: 403, message: "Your plan is over its limit" } : undefined);
    const campaign = await createCampaign();
    await act(campaign, "send");
    await tick();
    expect(await campaignPage(campaign)).toContain("Your plan is over its limit");
    resend.refuse = () => undefined;
    await act(campaign, "send");
    await tick();
    expect(receivers(resend)).toEqual(["a@example.com", "b@example.com"]);
  });

  it("does not send while someone is missing in Resend, and names who", async () => {
    await importCsv("bad@example.com");
    resend.refuse = (call) => (call === "GET /contacts/bad@example.com" ? { status: 422, message: "Invalid email" } : undefined);
    const campaign = await createCampaign();
    await act(campaign, "send");
    await tick();
    expect(receivers(resend)).toEqual([]);
    expect(await campaignPage(campaign)).toContain("1人を Resend に登録できませんでした");
    expect(await textOf(await get("/admin/subscribers?q=bad", await operator()))).toContain("Invalid email");
  });

  it("does not change what was sent, and mails a test only to the operator", async () => {
    const campaign = await createCampaign();
    await act(campaign, "test");
    expect(receivers(resend, "[テスト] 7月のお知らせ")).toEqual(["alice@example.com"]);
    await act(campaign, "send");
    expect((await post(campaign, { subject: "別", body: "別" }, await operator())).status).toBe(409);
    expect((await act(campaign, "delete")).status).toBe(409);
  });

  it("stops for someone who left, bounced or complained", async () => {
    await importCsv("c@example.com\nd@example.com\ne@example.com");
    await tick();
    await event("contact.updated", { email: "b@example.com", unsubscribed: true });
    await event("email.bounced", { to: ["c@example.com"], bounce: { type: "Permanent" } });
    await event("email.complained", { to: ["d@example.com"] });
    await event("email.bounced", { to: ["e@example.com"], bounce: { type: "Temporary" } });
    expect(await statuses()).toEqual({ "a@example.com": "active", "b@example.com": "unsubscribed", "c@example.com": "bounced", "d@example.com": "complained", "e@example.com": "active" });
    resend.contacts.get("b@example.com")!.unsubscribed = true;
    await act(await createCampaign(), "send");
    await tick();
    expect(receivers(resend)).toEqual(["a@example.com", "e@example.com"]);
  });

  it("forgets a deleted subscriber in Resend too", async () => {
    await tick();
    expect(resend.contacts.has("b@example.com")).toBe(true);
    await removeSubscriber("b@example.com");
    expect(await statuses()).toEqual({ "a@example.com": "active" });
    await tick();
    expect(resend.contacts.has("b@example.com")).toBe(false);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM subscribers").first("n")).toBe(1);
  });
});

describe("events from Resend", () => {
  beforeEach(async () => {
    await setUp();
    await subscribe(resend, "a@example.com");
  });

  it("are refused without the right signature", async () => {
    expect((await event("contact.updated", { email: "a@example.com", unsubscribed: true }, { secret: "wrong" })).status).toBe(401);
    expect((await post("/webhooks/resend", {})).status).toBe(401);
    expect(await statuses()).toEqual({ "a@example.com": "active" });
  });

  it("do not undo a later sign-up when they arrive late", async () => {
    await event("contact.updated", { email: "a@example.com", unsubscribed: true });
    await env.DB.prepare("UPDATE subscribers SET asked_at = 0").run();
    await subscribe(resend, "a@example.com");
    await event("contact.updated", { email: "a@example.com", unsubscribed: true }, { at: Date.now() - 60_000 });
    expect(await statuses()).toEqual({ "a@example.com": "active" });
  });

  it("bring nobody back with the old link", async () => {
    const path = confirmPath(resend, "a@example.com");
    await event("contact.updated", { email: "a@example.com", unsubscribed: true });
    expect(await textOf(await post(path, {}))).toContain("このリンクは使えません");
    expect(await statuses()).toEqual({ "a@example.com": "unsubscribed" });
  });
});
