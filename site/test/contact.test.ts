import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index.ts";

const filled = { name: "山田 花子", email: "hanako@example.com", message: "こんにちは。\r\n質問があります。", website: "" };

function setup({ allowed = true, send = vi.fn(async (_message: unknown) => ({ messageId: "1" })) } = {}) {
  const env = {
    CONTACT_TO: "owner@example.com",
    EMAIL: { send },
    CONTACT_LIMIT: { limit: async () => ({ success: allowed }) },
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) },
  } as unknown as Env;
  const request = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(`https://shp-app.com${path}`, init) as Parameters<typeof worker.fetch>[0], env);
  const post = (fields: Record<string, string>) => {
    const body = new FormData();
    for (const [name, value] of Object.entries(fields)) body.set(name, value);
    return request("/api/contact", { method: "POST", body });
  };
  return { send, request, post };
}

afterEach(() => vi.restoreAllMocks());

describe("問い合わせフォーム", () => {
  it("設定した宛先に送り、返信先を問い合わせた人にする", async () => {
    const { post, send } = setup();
    expect((await post(filled)).status).toBe(200);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: "owner@example.com",
        replyTo: "hanako@example.com",
        text: "お名前: 山田 花子\nメールアドレス: hanako@example.com\n\nこんにちは。\n質問があります。\n",
      }),
    );
  });

  it.each([
    ["名前が空", { name: " " }],
    ["名前が長い", { name: "あ".repeat(81) }],
    ["メールアドレスの形が違う", { email: "hanako" }],
    ["メールアドレスに改行がある", { email: "a@example.com\nBcc: b@example.com" }],
    ["内容が空", { message: "" }],
    ["内容が長い", { message: "あ".repeat(5001) }],
  ])("%sなら送らない", async (_, change) => {
    const { post, send } = setup();
    expect((await post({ ...filled, ...change })).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("隠した欄が埋まっていれば、受け付けたように見せて送らない", async () => {
    const { post, send } = setup();
    expect((await post({ ...filled, website: "https://spam.example" })).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it("続けて送られたら断る", async () => {
    const { post, send } = setup({ allowed: false });
    expect((await post(filled)).status).toBe(429);
    expect(send).not.toHaveBeenCalled();
  });

  it("メールを送れなかったら、送信できたと言わない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post } = setup({ send: vi.fn(async () => Promise.reject(new Error("not verified"))) });
    expect((await post(filled)).status).toBe(502);
  });

  it("フォーム以外の中身と POST 以外を断る", async () => {
    const { request } = setup();
    expect((await request("/api/contact", { method: "POST", body: "x" })).status).toBe(400);
    expect((await request("/api/contact")).status).toBe(405);
  });
});
